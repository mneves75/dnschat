import { createCipheriv, createDecipheriv } from "node:crypto";
import type * as SecureStore from "expo-secure-store";
import { gcm } from "@noble/ciphers/aes.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: "whenUnlockedThisDeviceOnly",
}));

const KEY_NAME = "dnschat.encryption_key";
const STAGED_KEY_NAME = "dnschat.encryption_key.v2";
const MARKER_NAME = "dnschat.encryption_key.protection";
const KEY_HEX = "ab".repeat(32);
const OTHER_KEY_HEX = "cd".repeat(32);

function createMockExpoAes() {
  const importKey = jest.fn(async (raw: Uint8Array) => ({
    rawKey: new Uint8Array(raw),
  }));

  const fromParts = jest.fn(
    (iv: Uint8Array, ciphertextWithTag: Uint8Array, tagLength = 16) => ({
      iv: new Uint8Array(iv),
      ciphertextWithTag: new Uint8Array(ciphertextWithTag),
      tagLength,
    }),
  );

  const aesEncryptAsync = jest.fn(
    async (
      plaintext: Uint8Array,
      key: { rawKey: Uint8Array },
      options?: { nonce?: { bytes: Uint8Array } },
    ) => {
      const iv = options?.nonce?.bytes ?? new Uint8Array(12);
      const cipher = createCipheriv("aes-256-gcm", key.rawKey, iv);
      const encryptedOnly = Uint8Array.from(
        Buffer.concat([cipher.update(plaintext), cipher.final()]),
      );
      const authTag = Uint8Array.from(cipher.getAuthTag());
      const withTag = Uint8Array.from(Buffer.concat([encryptedOnly, authTag]));
      const ciphertext = jest.fn(async (opts?: { includeTag?: boolean }) =>
        // Match real expo-crypto default: includeTag defaults to false.
        opts?.includeTag === true ? withTag : encryptedOnly,
      );
      return {
        ciphertext,
      };
    },
  );

  const aesDecryptAsync = jest.fn(
    async (
      sealed: {
        iv: Uint8Array;
        ciphertextWithTag: Uint8Array;
        tagLength: number;
      },
      key: { rawKey: Uint8Array },
      options?: { output?: "bytes" | "base64" },
    ) => {
      if (options?.output !== "bytes") {
        throw new Error(`Unexpected decrypt output option: ${options?.output}`);
      }
      const tagLen = sealed.tagLength;
      const decipher = createDecipheriv("aes-256-gcm", key.rawKey, sealed.iv, {
        authTagLength: tagLen,
      });
      decipher.setAuthTag(sealed.ciphertextWithTag.subarray(-tagLen));
      return Uint8Array.from(
        Buffer.concat([
          decipher.update(sealed.ciphertextWithTag.subarray(0, -tagLen)),
          decipher.final(),
        ]),
      );
    },
  );

  return {
    AESEncryptionKey: { import: importKey },
    AESSealedData: { fromParts },
    aesEncryptAsync,
    aesDecryptAsync,
    getRandomBytesAsync: jest.fn(async (size: number) =>
      new Uint8Array(size).fill(7),
    ),
    getRandomValues: jest.fn((arr: Uint8Array) => arr.fill(9)),
  };
}

const defaultExpoCrypto = require("expo-crypto");
const defaultNobleAes = require("@noble/ciphers/aes.js");
const defaultAsyncStorage = require("@react-native-async-storage/async-storage");

describe("encryptionService hardware AES-256-GCM backends", () => {
  afterEach(() => {
    jest.doMock("expo-crypto", () => defaultExpoCrypto);
    jest.doMock("@noble/ciphers/aes.js", () => defaultNobleAes);
    jest.doMock(
      "@react-native-async-storage/async-storage",
      () => defaultAsyncStorage,
    );
    jest.dontMock("react-native");
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it("uses native expo-crypto AES-GCM on native runtimes, caches imported keys, and interoperates with @noble/ciphers", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("expo-crypto", () => expoAes);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === MARKER_NAME) return "this-device-only";
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    // Exercise empty plaintext, UTF-8, and multi-chunk (>6 KB) hex encoding.
    const samples = [
      "",
      "Olá DNSChat! \u{1F680}",
      "A".repeat(6500) + "çãõ-end",
    ];

    for (const sample of samples) {
      const envelope = await service.encryptString(sample);
      expect(envelope.startsWith("enc:v1:")).toBe(true);

      // Decrypt with the native backend.
      await expect(service.decryptString(envelope)).resolves.toBe(sample);

      // Verify bit-for-bit interoperability with @noble/ciphers (downgrade safety).
      const [, , nonceHex, cipherHex] = envelope.split(":");
      const decryptedByNoble = Buffer.from(
        gcm(hexToBytes(KEY_HEX), hexToBytes(nonceHex!)).decrypt(
          hexToBytes(cipherHex!),
        ),
      ).toString("utf8");
      expect(decryptedByNoble).toBe(sample);
    }

    // Encrypt with legacy @noble/ciphers and decrypt with native expo-crypto.
    const legacyNonce = Uint8Array.from({ length: 12 }, (_, i) => i + 1);
    const legacyCipher = gcm(hexToBytes(KEY_HEX), legacyNonce).encrypt(
      utf8ToBytes("legacy history payload"),
    );
    const legacyEnvelope = `enc:v1:${bytesToHex(legacyNonce)}:${bytesToHex(legacyCipher)}`;
    await expect(service.decryptString(legacyEnvelope)).resolves.toBe(
      "legacy history payload",
    );

    // Key import is cached across all operations; @noble was never invoked by the service.
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(1);
    expect(expoAes.aesEncryptAsync).toHaveBeenCalledTimes(samples.length);
    expect(expoAes.aesDecryptAsync).toHaveBeenCalledTimes(samples.length + 1);
    expect(nobleGcmSpy).not.toHaveBeenCalled();

    // Tampered ciphertext fails authentication cleanly without falling back to @noble.
    const parts = legacyEnvelope.split(":");
    const tampered = Buffer.from(parts[3]!, "hex");
    tampered[0] = tampered[0]! ^ 0xff;
    await expect(
      service.decryptString(`enc:v1:${parts[2]}:${tampered.toString("hex")}`),
    ).rejects.toBeInstanceOf(service.EncryptionPayloadCorruptionError);
    expect(nobleGcmSpy).not.toHaveBeenCalled();

    // Tampering ONLY the 16-byte authentication tag must also fail without @noble fallback.
    const tagTampered = Buffer.from(parts[3]!, "hex");
    tagTampered[tagTampered.length - 1] =
      tagTampered[tagTampered.length - 1]! ^ 0x01;
    await expect(
      service.decryptString(
        `enc:v1:${parts[2]}:${tagTampered.toString("hex")}`,
      ),
    ).rejects.toBeInstanceOf(service.EncryptionPayloadCorruptionError);
    expect(nobleGcmSpy).not.toHaveBeenCalled();
    expect(expoAes.AESSealedData.fromParts).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      expect.any(Uint8Array),
      16,
    );
  });

  it("retries native key import after a transient import failure instead of pinning @noble for the session", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    const nobleGcmSpy = jest.fn(gcm);
    expoAes.AESEncryptionKey.import.mockRejectedValueOnce(
      new Error("transient native bridge unavailable"),
    );
    jest.doMock("expo-crypto", () => expoAes);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === MARKER_NAME) return "this-device-only";
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    // 1st op: native import transiently fails -> uses @noble once, does NOT pin @noble.
    const first = await service.encryptString("first call");
    expect(nobleGcmSpy).toHaveBeenCalledTimes(1);
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(1);

    // 2nd op: retries native import -> succeeds and caches hardware backend.
    await expect(service.decryptString(first)).resolves.toBe("first call");
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(2);
    expect(expoAes.aesDecryptAsync).toHaveBeenCalledTimes(1);

    // 3rd op: reuses cached hardware backend without re-importing or calling @noble.
    const second = await service.encryptString("third call");
    await expect(service.decryptString(second)).resolves.toBe("third call");
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(2);
    expect(nobleGcmSpy).toHaveBeenCalledTimes(1);
  });

  it("preserves active chats, logs, and existing backups when the AES backend has an operational failure", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("expo-crypto", () => expoAes);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));

    const store = new Map<string, string>();
    const setItem = jest.fn(async (k: string, v: string) => {
      store.set(k, v);
    });
    const removeItem = jest.fn(async (k: string) => {
      store.delete(k);
    });
    jest.doMock("@react-native-async-storage/async-storage", () => ({
      __esModule: true,
      default: {
        getItem: jest.fn(async (k: string) => store.get(k) ?? null),
        setItem,
        removeItem,
      },
    }));

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === STAGED_KEY_NAME) return OTHER_KEY_HEX;
      return null;
    });

    const encryption =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");
    const { StorageService } =
      require("../src/services/storageService") as typeof import("../src/services/storageService");
    const { DNSLogService } =
      require("../src/services/dnsLogService") as typeof import("../src/services/dnsLogService");
    const { STORAGE_CONSTANTS } =
      require("../src/constants/appConstants") as typeof import("../src/constants/appConstants");

    const nowIso = "2027-01-01T00:00:00.000Z";
    const encryptedChats = await encryption.encryptString(
      JSON.stringify([
        {
          id: "chat-1",
          title: "Saved",
          createdAt: nowIso,
          updatedAt: nowIso,
          messages: [],
        },
      ]),
    );
    const encryptedLogs = await encryption.encryptString(
      JSON.stringify([
        {
          id: "log-1",
          query: "hello",
          startTime: nowIso,
          finalStatus: "success",
          entries: [],
        },
      ]),
    );
    store.set(STORAGE_CONSTANTS.CHATS_KEY, encryptedChats);
    store.set(STORAGE_CONSTANTS.CHAT_BACKUP_KEY, "existing-chat-backup");
    store.set(STORAGE_CONSTANTS.LOGS_KEY, encryptedLogs);
    store.set(STORAGE_CONSTANTS.LOGS_BACKUP_KEY, "existing-log-backup");
    setItem.mockClear();
    removeItem.mockClear();

    // Simulate transient operational failure inside native aesDecryptAsync.
    const operationalError = new Error("Native ExpoCryptoAES bridge unloaded");
    expoAes.aesDecryptAsync.mockRejectedValueOnce(operationalError);
    expoAes.aesDecryptAsync.mockRejectedValueOnce(operationalError);

    try {
      await expect(StorageService.loadChats()).rejects.toBeInstanceOf(
        encryption.EncryptionBackendUnavailableError,
      );
      await expect(DNSLogService.initialize()).rejects.toBeInstanceOf(
        encryption.EncryptionBackendUnavailableError,
      );

      // Neither active ciphertext nor pre-existing backups were touched or overwritten.
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
      expect(store.get(STORAGE_CONSTANTS.CHATS_KEY)).toBe(encryptedChats);
      expect(store.get(STORAGE_CONSTANTS.CHAT_BACKUP_KEY)).toBe(
        "existing-chat-backup",
      );
      expect(store.get(STORAGE_CONSTANTS.LOGS_KEY)).toBe(encryptedLogs);
      expect(store.get(STORAGE_CONSTANTS.LOGS_BACKUP_KEY)).toBe(
        "existing-log-backup",
      );
      // Simulate operational errors mentioning "authentication tag" inside
      // fromParts() (before authentication) and inside aesDecryptAsync().
      expoAes.AESSealedData.fromParts.mockImplementationOnce(() => {
        throw new Error("Unsupported authentication tag length");
      });
      expoAes.AESSealedData.fromParts.mockImplementationOnce(() => {
        throw new Error("Unsupported authentication tag length");
      });
      await expect(StorageService.loadChats()).rejects.toBeInstanceOf(
        encryption.EncryptionBackendUnavailableError,
      );
      await expect(DNSLogService.initialize()).rejects.toBeInstanceOf(
        encryption.EncryptionBackendUnavailableError,
      );

      for (const message of [
        "authentication tag verification unavailable",
        "AES decryption failed: Invalid authentication tag length",
        "AES decryption failed: Invalid tag size: 128 bits",
        "AES decryption failed: Tag mismatch detection unavailable",
        "GHASH initialization failed",
      ]) {
        expoAes.aesDecryptAsync.mockRejectedValueOnce(new Error(message));
        expoAes.aesDecryptAsync.mockRejectedValueOnce(new Error(message));
        await expect(StorageService.loadChats()).rejects.toBeInstanceOf(
          encryption.EncryptionBackendUnavailableError,
        );
        await expect(DNSLogService.initialize()).rejects.toBeInstanceOf(
          encryption.EncryptionBackendUnavailableError,
        );
      }

      // Even after all operational error shapes, neither active ciphertext
      // nor pre-existing backups were touched or overwritten.
      expect(setItem).not.toHaveBeenCalled();
      expect(removeItem).not.toHaveBeenCalled();
      expect(store.get(STORAGE_CONSTANTS.CHATS_KEY)).toBe(encryptedChats);
      expect(store.get(STORAGE_CONSTANTS.CHAT_BACKUP_KEY)).toBe(
        "existing-chat-backup",
      );
      expect(store.get(STORAGE_CONSTANTS.LOGS_KEY)).toBe(encryptedLogs);
      expect(store.get(STORAGE_CONSTANTS.LOGS_BACKUP_KEY)).toBe(
        "existing-log-backup",
      );
      // Operational errors must NOT retry secondary key or fall back to @noble.
      expect(expoAes.aesDecryptAsync).toHaveBeenCalledTimes(12);
      expect(nobleGcmSpy).not.toHaveBeenCalled();

      // Once transient error clears, subsequent loads recover full history cleanly.
      const recoveredChats = await StorageService.loadChats();
      expect(recoveredChats).toHaveLength(1);
      expect(recoveredChats[0]?.id).toBe("chat-1");
      await DNSLogService.initialize();
      expect(DNSLogService.getLogs()).toHaveLength(1);
      expect(DNSLogService.getLogs()[0]?.id).toBe("log-1");
    } finally {
      DNSLogService.stopCleanupScheduler();
    }
  });

  it("classifies localized iOS CryptoKit and Android Conscrypt tag failures as confirmed auth failures and tries the staged key", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    jest.doMock("expo-crypto", () => expoAes);

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === STAGED_KEY_NAME) return OTHER_KEY_HEX;
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    const nonce = Uint8Array.from({ length: 12 }, (_, i) => i + 5);
    const cipherUnderOther = gcm(hexToBytes(OTHER_KEY_HEX), nonce).encrypt(
      utf8ToBytes("staged ok"),
    );
    const envelope = `enc:v1:${bytesToHex(nonce)}:${bytesToHex(cipherUnderOther)}`;

    // Localized pt-BR iOS CryptoKit authenticationFailure (error 3) on primary key.
    expoAes.aesDecryptAsync.mockRejectedValueOnce(
      new Error(
        "A operação não pôde ser concluída. (CryptoKit.CryptoKitError erro 3.)",
      ),
    );
    await expect(service.decryptString(envelope)).resolves.toBe("staged ok");

    // Android Conscrypt BAD_DECRYPT on primary key.
    expoAes.aesDecryptAsync.mockRejectedValueOnce(
      new Error(
        "AES decryption failed: error:1e000065:Cipher functions:OPENSSL_internal:BAD_DECRYPT",
      ),
    );
    await expect(service.decryptString(envelope)).resolves.toBe("staged ok");
  });

  it("decrypts history encrypted under the secondary staged key via hardware AES", async () => {
    jest.resetModules();
    const expoAes = createMockExpoAes();
    jest.doMock("expo-crypto", () => expoAes);

    const secureStore = require("expo-secure-store") as jest.Mocked<
      typeof SecureStore
    >;
    secureStore.getItemAsync.mockImplementation(async (name: string) => {
      if (name === KEY_NAME) return KEY_HEX;
      if (name === STAGED_KEY_NAME) return OTHER_KEY_HEX;
      return null;
    });

    const service =
      require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

    const nonce = Uint8Array.from({ length: 12 }, (_, i) => i + 3);
    const cipherUnderOther = gcm(hexToBytes(OTHER_KEY_HEX), nonce).encrypt(
      utf8ToBytes("written under staged key"),
    );
    const envelope = `enc:v1:${bytesToHex(nonce)}:${bytesToHex(cipherUnderOther)}`;

    await expect(service.decryptString(envelope)).resolves.toBe(
      "written under staged key",
    );
    // Repeated decrypt reuses the cached secondary native key (2 total imports: primary + staged).
    await expect(service.decryptString(envelope)).resolves.toBe(
      "written under staged key",
    );
    expect(expoAes.AESEncryptionKey.import).toHaveBeenCalledTimes(2);
  });

  it("uses WebCrypto SubtleCrypto hardware AES-GCM on web runtimes and interoperates with @noble/ciphers", async () => {
    jest.resetModules();
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));
    jest.doMock("react-native", () => ({ Platform: { OS: "web" } }));
    const webStore = new Map<string, string>([[KEY_NAME, KEY_HEX]]);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => webStore.get(k) ?? null,
        setItem: (k: string, v: string) => webStore.set(k, v),
      },
    });

    try {
      const service =
        require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

      const encrypted = await service.encryptString("web subtle payload");
      await expect(service.decryptString(encrypted)).resolves.toBe(
        "web subtle payload",
      );
      const [, , nonceHex, cipherHex] = encrypted.split(":");
      expect(
        Buffer.from(
          gcm(hexToBytes(KEY_HEX), hexToBytes(nonceHex!)).decrypt(
            hexToBytes(cipherHex!),
          ),
        ).toString("utf8"),
      ).toBe("web subtle payload");
      expect(nobleGcmSpy).not.toHaveBeenCalled();
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });

  it("falls back to @noble/ciphers when neither expo-crypto AES nor WebCrypto subtle is available", async () => {
    jest.resetModules();
    const originalCrypto = globalThis.crypto;
    const nobleGcmSpy = jest.fn(gcm);
    jest.doMock("@noble/ciphers/aes.js", () => ({ gcm: nobleGcmSpy }));
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: {
        getRandomValues: (arr: Uint8Array) => {
          for (let i = 0; i < arr.length; i++) arr[i] = (i * 13 + 5) & 0xff;
          return arr;
        },
      },
    });

    try {
      const secureStore = require("expo-secure-store") as jest.Mocked<
        typeof SecureStore
      >;
      secureStore.getItemAsync.mockImplementation(async (name: string) => {
        if (name === KEY_NAME) return KEY_HEX;
        if (name === MARKER_NAME) return "this-device-only";
        return null;
      });

      const service =
        require("../src/services/encryptionService") as typeof import("../src/services/encryptionService");

      const encrypted = await service.encryptString("fallback payload");
      await expect(service.decryptString(encrypted)).resolves.toBe(
        "fallback payload",
      );
      expect(nobleGcmSpy).toHaveBeenCalledTimes(2);

      // Exact @noble/ciphers tag failure string ("aes-gcm: invalid tag") is
      // classified as confirmed payload corruption, whereas configuration errors
      // are preserved as operational backend failures.
      nobleGcmSpy.mockImplementationOnce(() => ({
        encrypt: () => new Uint8Array(),
        decrypt: () => {
          throw new Error("aes-gcm: invalid tag");
        },
      }));
      await expect(service.decryptString(encrypted)).rejects.toBeInstanceOf(
        service.EncryptionPayloadCorruptionError,
      );
      for (const operationalMessage of [
        "Invalid tag size: 128 bits",
        "GHASH initialization failed",
      ]) {
        nobleGcmSpy.mockImplementationOnce(() => ({
          encrypt: () => new Uint8Array(),
          decrypt: () => {
            throw new Error(operationalMessage);
          },
        }));
        await expect(service.decryptString(encrypted)).rejects.toBeInstanceOf(
          service.EncryptionBackendUnavailableError,
        );
      }
    } finally {
      Object.defineProperty(globalThis, "crypto", {
        configurable: true,
        value: originalCrypto,
      });
    }
  });
});
