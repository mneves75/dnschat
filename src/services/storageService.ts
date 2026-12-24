import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Chat, Message } from "../types/chat";
import * as Crypto from "expo-crypto";
import { devLog, devLogLazy, devWarn, devWarnLazy } from "../utils/devLog";
import {
  EncryptionKeyCorruptionError,
  EncryptionKeyUnavailableError,
  decryptIfEncrypted,
  encryptString,
  isEncryptedPayload,
} from "./encryptionService";
import { STORAGE_CONSTANTS } from "../constants/appConstants";
import { UNTITLED_CHAT_TITLE } from "../utils/chatTitle";
import { shouldCommitQuarantineBackup } from "../machines/storageQueueMachine";

const CHATS_KEY = STORAGE_CONSTANTS.CHATS_KEY;
const CHAT_BACKUP_KEY = STORAGE_CONSTANTS.CHAT_BACKUP_KEY;
const normalizeChatTitle = (
  title: string | undefined,
  fallback: string,
): string => title?.trim() || fallback;

/**
 * Error thrown when storage data is corrupted and cannot be recovered.
 * This distinguishes recoverable "no data" from unrecoverable "bad data".
 */
export class StorageCorruptionError extends Error {
  constructor(
    message: string,
    public override readonly cause?: Error,
  ) {
    super(message);
    this.name = "StorageCorruptionError";
  }
}

export class StorageService {
  /**
   * Operation queue ensures serialized access to AsyncStorage.
   * All read-modify-write operations MUST go through queueOperation()
   * to prevent race conditions from concurrent calls.
   *
   * Without this queue, the following race condition occurs:
   *   Call A: loadChats() → [chat1]
   *   Call B: loadChats() → [chat1] (stale!)
   *   Call A: push(msg1), saveChats([chat1 with msg1])
   *   Call B: push(msg2), saveChats([chat1 with msg2]) → msg1 LOST!
   */
  private static operationQueue: Promise<void> = Promise.resolve();

  /**
   * PERFORMANCE: In-memory cache of the last known-good chats array.
   *
   * Every mutation used to do loadChats() → full AsyncStorage read → AES-GCM
   * decrypt → JSON.parse → full validation, so one sendMessage (3 mutations)
   * cost 6 full-history crypto passes. The cache lives strictly inside the
   * operation queue (which already serializes all read-modify-write access,
   * so the cache cannot race): the first mutation loads + caches, subsequent
   * mutations reuse the cache, and each successful save re-points the cache
   * at the persisted array.
   *
   * Invariants:
   * - Only assigned after a successful saveChats() inside a queued mutation
   *   (never from a failed/partial load, so decrypt errors can't poison it).
   * - Invalidated whenever storage may have diverged: mutation failure
   *   (in-place edits may have dirtied the cached array), clearAllChats(),
   *   and corruption recovery inside loadChats().
   * - Public loadChats() never reads or writes the cache — it runs outside
   *   the queue, and populating the cache there could race a queued mutation.
   */
  private static cachedChats: Chat[] | null = null;

  /**
   * Drops the in-memory chats cache so the next mutation re-reads
   * AsyncStorage. Call after any external write/clear/import of the chats
   * key that bypasses the mutation helpers (also used by tests to isolate
   * static state between cases).
   */
  static invalidateChatCache(): void {
    this.cachedChats = null;
  }

  /**
   * Returns the chats array for a queued mutation: the warm cache when
   * available, otherwise a fresh validated load. MUST only be called from
   * inside queueOperation() — the queue is what makes cache access safe.
   */
  private static async getChatsForMutation(): Promise<Chat[]> {
    if (this.cachedChats) {
      return this.cachedChats;
    }
    // Note: if this load throws (decrypt/parse failure), nothing is cached.
    // scheduleRewrite:false is REQUIRED here: this load runs inside a queued
    // mutation, and the mutation's own saveChats() already re-encrypts, so a
    // queued plaintext-migration rewrite would both be redundant and DEADLOCK
    // (it would await the queue tail that includes the current operation).
    return this.loadChats({
      scheduleRewrite: false,
      alreadyInsideOperationQueue: true,
    });
  }

  /**
   * Single choke point for every read-modify-write on the chats array.
   * Applies the cache contract in one place: warm load, caller mutation,
   * save, cache commit on success, cache invalidation on any failure
   * (in-place edits may have dirtied the cached array before a failed save).
   */
  private static mutateChats<T>(
    label: string,
    mutate: (chats: Chat[]) => { chats: Chat[]; result: T },
  ): Promise<T> {
    return this.queueOperation(async () => {
      const startTime = Date.now();
      try {
        const loaded = await this.getChatsForMutation();
        const { chats, result } = mutate(loaded);
        await this.saveChats(chats);
        this.cachedChats = chats;
        devLogLazy(`[StorageService] ${label} completed`, () => ({
          duration: `${Date.now() - startTime}ms`,
        }));
        return result;
      } catch (error) {
        this.invalidateChatCache();
        devWarn(`[StorageService] ${label} failed`, error);
        throw error;
      }
    });
  }

  /**
   * Queues an operation to run after all previous operations complete.
   * The queue continues even if individual operations fail - errors
   * are propagated to the caller but don't break the chain.
   *
   * SECURITY FIX: Uses Promise.resolve().then() pattern to catch synchronous
   * throws from operation(). Previous async/try-catch pattern could miss sync
   * throws that occurred before any await, breaking the queue chain permanently.
   */
  private static queueOperation<T>(operation: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.operationQueue = this.operationQueue.then(() =>
        Promise.resolve()
          .then(() => operation())
          .then(resolve, reject),
      );
    });
  }

  private static async createCorruptionBackupPayload(
    error: StorageCorruptionError,
    storedPayload: string,
  ): Promise<string> {
    const timestamp = new Date().toISOString();
    const payloadWasEncrypted = isEncryptedPayload(storedPayload);
    const protectedPayload = payloadWasEncrypted
      ? storedPayload
      : await encryptString(storedPayload);

    return JSON.stringify({
      timestamp,
      // Parser errors can quote payload text; keep only the length.
      error: `redacted len:${error.message.length}`,
      payload: protectedPayload,
      payloadWasEncrypted,
    });
  }

  static async saveChats(chats: Chat[]): Promise<void> {
    const startTime = Date.now();
    devLogLazy("[StorageService] saveChats called", () => ({
      chatCount: chats.length,
      chatIds: chats.map((c) => c.id),
    }));

    try {
      const serializedChats = JSON.stringify(chats);

      devLog("[StorageService] Serialized chats", {
        dataSize: serializedChats.length,
      });

      const encryptedPayload = await encryptString(serializedChats);
      await AsyncStorage.setItem(CHATS_KEY, encryptedPayload);

      const duration = Date.now() - startTime;
      devLog("[StorageService] saveChats completed", {
        duration: `${duration}ms`,
      });
    } catch (error) {
      // Persisting chat state failures are important during development, but
      // noisy (and sometimes privacy-sensitive) in production logs.
      devWarn("[StorageService] Error saving chats", error);
      throw error;
    }
  }

  static async loadChats(options?: {
    recoverOnCorruption?: boolean;
    /**
     * When the stored payload is legacy plaintext, rewrite it to an encrypted
     * payload through the serialized mutation queue (default true). MUST be
     * false for any load that already runs inside queueOperation() — otherwise
     * the awaited queued rewrite deadlocks on the in-flight operation.
     */
    scheduleRewrite?: boolean;
    /**
     * Internal marker for mutation loads that already own operationQueue.
     * Prevents corruption recovery from recursively enqueueing itself.
     */
    alreadyInsideOperationQueue?: boolean;
  }): Promise<Chat[]> {
    const startTime = Date.now();
    devLog("[StorageService] loadChats called");
    const recoverOnCorruption = options?.recoverOnCorruption !== false;
    let serializedChats: string | null = null;

    try {
      serializedChats = await AsyncStorage.getItem(CHATS_KEY);

      // No data is valid (new user or cleared storage)
      if (!serializedChats) {
        devLog("[StorageService] No chats found in storage");
        return [];
      }

      devLog("[StorageService] Retrieved chats from storage", {
        dataSize: serializedChats.length,
      });

      // Legacy plaintext payload (pre-encryption-at-rest). Captured here so the
      // migration below can rewrite it to an encrypted payload through the
      // mutation queue without a non-queued write.
      const payloadWasPlaintext = !isEncryptedPayload(serializedChats);

      let parsed: unknown;
      let decrypted = "";
      try {
        decrypted = await decryptIfEncrypted(serializedChats);
        parsed = JSON.parse(decrypted, (key, value) => {
          if (
            key === "createdAt" ||
            key === "updatedAt" ||
            key === "timestamp"
          ) {
            // Convert valid ISO strings/epochs to Date. For an invalid but
            // *present* value, DO NOT throw here: a global throw during
            // JSON.parse would bypass the per-record quarantine loop below and
            // wipe the entire chat history for one bad date. Return the raw
            // value instead so the per-record validation can reject that single
            // record. Crucially, never coerce here (new Date(null) => 1970
            // epoch, a valid Date that would silently reorder chats) — the raw
            // value fails the `instanceof Date` check downstream and is dropped.
            if (typeof value !== "string" && typeof value !== "number") {
              return value;
            }
            const date = new Date(value);
            if (isNaN(date.getTime())) {
              return value;
            }
            return date;
          }
          return value;
        });
      } catch (parseError) {
        if (
          parseError instanceof EncryptionKeyCorruptionError ||
          parseError instanceof EncryptionKeyUnavailableError
        ) {
          throw parseError;
        }
        // JSON parse failure = data corruption
        const cause =
          parseError instanceof Error
            ? parseError
            : new Error(String(parseError));
        if (parseError instanceof StorageCorruptionError) {
          throw parseError;
        }
        let hint = "";
        const causeMessage = cause.message.toLowerCase();
        if (
          causeMessage.includes("ghash") ||
          causeMessage.includes("auth tag") ||
          causeMessage.includes("invalid tag") ||
          causeMessage.includes("decrypt")
        ) {
          hint = " (likely encryption key mismatch)";
        }
        const payloadInfo = decrypted
          ? ` (decrypted length ${decrypted.length})`
          : "";
        throw new StorageCorruptionError(
          `Failed to parse chats JSON - storage may be corrupted${hint}${payloadInfo}`,
          cause,
        );
      }

      // Validate structure
      if (!Array.isArray(parsed)) {
        throw new StorageCorruptionError(
          `Chats data is not an array (got ${typeof parsed})`,
        );
      }

      // SECURITY FIX: Validate each chat object structure to prevent runtime crashes
      // from corrupted or malicious data. Unsafe type casts like `parsed as Chat[]`
      // skip runtime validation and can cause crashes when accessing expected properties.
      const chats: Chat[] = [];
      const quarantinedErrors: StorageCorruptionError[] = [];
      for (let i = 0; i < parsed.length; i++) {
        try {
          const candidate = parsed[i];
          if (!candidate || typeof candidate !== "object") {
            throw new StorageCorruptionError(
              `Chat at index ${i} is not an object`,
            );
          }
          const chat = candidate as Record<string, unknown>;
          const chatId = chat["id"];
          if (typeof chatId !== "string" || !chatId) {
            throw new StorageCorruptionError(
              `Chat at index ${i} has invalid id: ${String(chatId).slice(0, 50)}`,
            );
          }
          const title = chat["title"];
          if (typeof title !== "string") {
            throw new StorageCorruptionError(
              `Chat "${chatId}" has invalid title`,
            );
          }
          chat["title"] = normalizeChatTitle(title, UNTITLED_CHAT_TITLE);
          if (
            !(chat["createdAt"] instanceof Date) ||
            !(chat["updatedAt"] instanceof Date)
          ) {
            throw new StorageCorruptionError(
              `Chat "${chatId}" has missing or invalid timestamps`,
            );
          }
          const messages = chat["messages"];
          if (!Array.isArray(messages)) {
            throw new StorageCorruptionError(
              `Chat "${chatId}" has invalid messages array`,
            );
          }
          const validMessages: Message[] = [];
          // Validate messages structure
          for (let j = 0; j < messages.length; j++) {
            try {
              const candidateMessage = messages[j];
              if (!candidateMessage || typeof candidateMessage !== "object") {
                throw new StorageCorruptionError(
                  `Message at index ${j} in chat "${chatId}" is not an object`,
                );
              }
              const msg = candidateMessage as Record<string, unknown>;
              const messageId = msg["id"];
              if (typeof messageId !== "string" || !messageId) {
                throw new StorageCorruptionError(
                  `Message at index ${j} in chat "${chatId}" has invalid id`,
                );
              }
              const role = msg["role"];
              if (
                typeof role !== "string" ||
                !["user", "assistant"].includes(role)
              ) {
                throw new StorageCorruptionError(
                  `Message "${messageId}" has invalid role: ${String(role)}`,
                );
              }
              const content = msg["content"];
              if (typeof content !== "string") {
                throw new StorageCorruptionError(
                  `Message "${messageId}" has invalid content type: ${typeof content}`,
                );
              }
              if (!(msg["timestamp"] instanceof Date)) {
                throw new StorageCorruptionError(
                  `Message "${messageId}" has missing or invalid timestamp`,
                );
              }
              const status = msg["status"];
              if (status === undefined) {
                msg["status"] = "sent";
              } else if (status === "sending") {
                msg["status"] = "error";
              } else if (status !== "sent" && status !== "error") {
                throw new StorageCorruptionError(
                  `Message "${messageId}" has invalid status: ${String(status)}`,
                );
              }
              validMessages.push(msg as unknown as Message);
            } catch (error) {
              if (
                !(error instanceof StorageCorruptionError) ||
                !recoverOnCorruption
              ) {
                throw error;
              }
              quarantinedErrors.push(error);
              devWarn("[StorageService] Quarantined corrupted message", error);
            }
          }
          chat["messages"] = validMessages;
          chats.push(chat as unknown as Chat);
        } catch (error) {
          if (
            !(error instanceof StorageCorruptionError) ||
            !recoverOnCorruption
          ) {
            throw error;
          }
          quarantinedErrors.push(error);
          devWarn("[StorageService] Quarantined corrupted chat", error);
        }
      }

      if (quarantinedErrors.length > 0) {
        // Storage is about to diverge from any previously cached snapshot.
        this.invalidateChatCache();
        const firstError = quarantinedErrors[0];
        const snapshotPayload = serializedChats;
        if (firstError && snapshotPayload !== null) {
          const persistBackup = async () => {
            const latest = await AsyncStorage.getItem(CHATS_KEY);
            if (!shouldCommitQuarantineBackup(snapshotPayload, latest)) {
              return;
            }
            const backupPayload = await this.createCorruptionBackupPayload(
              firstError,
              snapshotPayload,
            );
            await AsyncStorage.setItem(CHAT_BACKUP_KEY, backupPayload);
            devWarn("[StorageService] Pre-quarantine storage backed up", {
              key: CHAT_BACKUP_KEY,
              quarantinedCount: quarantinedErrors.length,
            });
          };
          try {
            if (options?.alreadyInsideOperationQueue) {
              await persistBackup();
            } else {
              await this.queueOperation(persistBackup);
            }
          } catch (backupError) {
            devWarn(
              "[StorageService] Failed to backup pre-quarantine storage",
              backupError,
            );
            throw backupError;
          }
        }
      }

      // loadChats itself never writes CHATS_KEY directly. A direct write here
      // would run outside the mutation queue (public display loads, and the
      // warm-up load inside getChatsForMutation) and could clobber a concurrent
      // queued saveChats (CACHE-01). But encryption-at-rest still requires
      // migrating a legacy plaintext payload — and a read-only upgrade (open the
      // app, never mutate) must not leave history plaintext forever. So we
      // rewrite it THROUGH the serialized mutation queue: the encrypting write
      // is saveChats() inside queueOperation(), serialized with every other
      // mutation, so the race stays closed. Awaited so the migration completes
      // before the read returns, matching the pre-quarantine guarantee.
      if (payloadWasPlaintext && options?.scheduleRewrite !== false) {
        try {
          await this.queueOperation(async () => {
            const latest = await AsyncStorage.getItem(CHATS_KEY);
            // A concurrent mutation may have already encrypted it, or storage
            // may have been cleared; only rewrite a still-plaintext payload.
            if (!latest || isEncryptedPayload(latest)) {
              return;
            }
            // scheduleRewrite:false: this inner load runs inside the queue, so
            // it must not recursively enqueue another rewrite (deadlock).
            const fresh = await this.loadChats({
              scheduleRewrite: false,
              alreadyInsideOperationQueue: true,
            });
            await this.saveChats(fresh);
            this.cachedChats = fresh;
          });
        } catch (rewriteError) {
          // Migration is best-effort: a failure must neither fail the read nor
          // be mistaken for payload corruption (which would wipe CHATS_KEY in
          // the outer catch). The next load retries. Swallow locally.
          devWarn(
            "[StorageService] Deferred plaintext->encrypted rewrite failed",
            rewriteError,
          );
        }
      }
      // Quarantine-cleanup for an already-encrypted payload is not persisted
      // here (it would need a non-queued write); corrupt records are
      // re-quarantined idempotently on each load and the backup above preserves
      // the original. The whole-payload corruption recovery in the catch below
      // is a separate, deliberate recovery path for genuinely unparseable data.

      const duration = Date.now() - startTime;
      devLog("[StorageService] loadChats completed", {
        chatCount: chats.length,
        duration: `${duration}ms`,
      });

      return chats;
    } catch (error) {
      if (
        error instanceof EncryptionKeyCorruptionError ||
        error instanceof EncryptionKeyUnavailableError
      ) {
        devWarn(
          "[StorageService] Encryption key cannot be used; preserving encrypted chats",
          error,
        );
        throw error;
      }
      // Re-throw StorageCorruptionError - caller needs to handle it
      if (error instanceof StorageCorruptionError) {
        devWarn("[StorageService] Storage corruption detected", error);
        if (recoverOnCorruption) {
          const recoverCorruptedPayload = async (): Promise<void> => {
            if (serializedChats === null) {
              throw error;
            }

            const snapshotPayload = serializedChats;
            const latestStoredPayload = await AsyncStorage.getItem(CHATS_KEY);
            if (
              !shouldCommitQuarantineBackup(
                snapshotPayload,
                latestStoredPayload,
              )
            ) {
              return;
            }

            const backupPayload = await this.createCorruptionBackupPayload(
              error,
              snapshotPayload,
            );
            await AsyncStorage.setItem(CHAT_BACKUP_KEY, backupPayload);
            devWarn("[StorageService] Corrupted storage backed up", {
              key: CHAT_BACKUP_KEY,
            });

            try {
              const postBackupPayload = await AsyncStorage.getItem(CHATS_KEY);
              if (postBackupPayload === snapshotPayload) {
                await AsyncStorage.removeItem(CHATS_KEY);
                devWarn("[StorageService] Corrupted storage cleared", {
                  key: CHATS_KEY,
                });
              }
            } catch (clearError) {
              devWarn(
                "[StorageService] Failed to clear corrupted storage",
                clearError,
              );
            }
          };

          if (options?.alreadyInsideOperationQueue) {
            await recoverCorruptedPayload();
          } else {
            await this.queueOperation(recoverCorruptedPayload);
          }
          // Storage content just changed underneath any warm mutation cache.
          this.invalidateChatCache();
          return [];
        }
        throw error;
      }
      // Other errors (network, permission) are also thrown - not swallowed
      devWarn("[StorageService] Error loading chats", error);
      throw error;
    }
  }

  static async createChat(title?: string): Promise<Chat> {
    return this.mutateChats("createChat", (chats) => {
      const newChat: Chat = {
        id: Crypto.randomUUID(),
        title: normalizeChatTitle(title, UNTITLED_CHAT_TITLE),
        createdAt: new Date(),
        updatedAt: new Date(),
        messages: [],
      };
      chats.unshift(newChat);
      return { chats, result: newChat };
    });
  }

  static async updateChat(
    chatId: string,
    updates: Partial<Chat>,
  ): Promise<void> {
    return this.mutateChats("updateChat", (chats) => {
      const chatIndex = chats.findIndex((chat) => chat.id === chatId);
      const existingChat = chatIndex === -1 ? undefined : chats[chatIndex];
      if (!existingChat) {
        throw new Error("Chat not found");
      }

      const updatedChat: Chat = {
        ...existingChat,
        ...updates,
        id: existingChat.id,
        createdAt: existingChat.createdAt,
        messages: updates.messages ?? existingChat.messages,
        title: normalizeChatTitle(updates.title, existingChat.title),
        updatedAt: new Date(),
      };

      chats[chatIndex] = updatedChat;
      return { chats, result: undefined };
    });
  }

  static async deleteChat(chatId: string): Promise<void> {
    await this.mutateChats("deleteChat", (chats) => ({
      chats: chats.filter((chat) => chat.id !== chatId),
      result: undefined,
    }));
    // A corruption backup is an opaque copy of every chat at quarantine time and
    // cannot be filtered, so keeping it would keep the deleted chat's content.
    // The chat itself is already deleted; a failed removal must not report the
    // deletion as failed.
    await this.queueOperation(() =>
      AsyncStorage.removeItem(CHAT_BACKUP_KEY),
    ).catch((error: unknown) => {
      devWarn(
        "[StorageService] Failed to remove chat corruption backup",
        error,
      );
    });
  }

  static async addMessage(chatId: string, message: Message): Promise<void> {
    devLog("[StorageService] addMessage called", {
      chatId,
      messageId: message.id,
      messageRole: message.role,
      contentLength: message.content.length,
      status: message.status,
    });

    return this.mutateChats("addMessage", (chats) => {
      const chat = chats.find((candidate) => candidate.id === chatId);
      if (!chat) {
        devWarn("[StorageService] Chat not found", { chatId });
        throw new Error("Chat not found");
      }

      chat.messages.push(message);
      chat.updatedAt = new Date();

      // Generate title from first message if it's still "New Chat"
      if (chat.title === "New Chat" && chat.messages.length === 1) {
        const firstMessage = chat.messages[0];
        if (firstMessage && firstMessage.role === "user") {
          chat.title =
            firstMessage.content.slice(0, 50) +
            (firstMessage.content.length > 50 ? "..." : "");
        }
      }

      return { chats, result: undefined };
    });
  }

  static async appendAndUpdateMessages(
    chatId: string,
    ops: (chat: Chat) => void,
  ): Promise<Chat> {
    return this.mutateChats("appendAndUpdateMessages", (chats) => {
      const chat = chats.find((candidate) => candidate.id === chatId);
      if (!chat) {
        devWarn("[StorageService] Chat not found", { chatId });
        throw new Error("Chat not found");
      }

      ops(chat);
      chat.updatedAt = new Date();
      return {
        chats,
        result: {
          ...chat,
          messages: [...chat.messages],
        },
      };
    });
  }

  static async updateMessage(
    chatId: string,
    messageId: string,
    updates: Partial<Message>,
  ): Promise<void> {
    devLog("[StorageService] updateMessage called", {
      chatId,
      messageId,
      updates: {
        hasContent: !!updates.content,
        contentLength: updates.content?.length || 0,
        status: updates.status,
      },
    });

    return this.mutateChats("updateMessage", (chats) => {
      const chat = chats.find((candidate) => candidate.id === chatId);
      if (!chat) {
        devWarn("[StorageService] Chat not found", { chatId });
        throw new Error("Chat not found");
      }

      const messageIndex = chat.messages.findIndex(
        (msg) => msg.id === messageId,
      );
      const existingMessage =
        messageIndex === -1 ? undefined : chat.messages[messageIndex];

      if (!existingMessage) {
        devWarnLazy("[StorageService] Message not found", () => ({
          chatId,
          messageId,
          availableMessageIds: chat.messages.map((m) => m.id),
        }));
        throw new Error("Message not found");
      }

      const updatedMessage: Message = {
        ...existingMessage,
        ...updates,
        id: existingMessage.id,
        role: existingMessage.role,
        content: updates.content ?? existingMessage.content,
        timestamp: existingMessage.timestamp,
        status: updates.status ?? existingMessage.status,
      };

      chat.messages[messageIndex] = updatedMessage;
      chat.updatedAt = new Date();

      return { chats, result: undefined };
    });
  }

  static async clearAllChats(): Promise<void> {
    // Queue this even though it's write-only to ensure consistency
    // if clear happens while another operation is in progress
    return this.queueOperation(async () => {
      // Invalidate up front: even a partially failed clear means the cache
      // can no longer be trusted to mirror storage.
      this.invalidateChatCache();
      try {
        await Promise.all([
          AsyncStorage.removeItem(CHATS_KEY),
          AsyncStorage.removeItem(CHAT_BACKUP_KEY),
        ]);
      } catch (error) {
        devWarn("[StorageService] Error clearing chats", error);
        throw error;
      }
    });
  }
}
