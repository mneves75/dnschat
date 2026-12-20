import { assertNever, emitMachineTrace } from "./types";

export const STORAGE_QUEUE_SPEC = "StorageCacheQueue";

export type StorageQueueState = {
  diskVersion: number;
  cacheState: "cold" | "warm";
  cacheVersion: number;
  diskBackup: "absent" | "present";
  backupDeletedByUser: boolean;
  queueBusy: boolean;
  readerState: "idle" | "reading" | "quarantineQueued";
  readerSnapshot: number;
};

export type StorageQueueEvent =
  | { type: "BeginMutation" }
  | { type: "CommitMutation" }
  | { type: "FailMutation" }
  | { type: "DeleteChatAndBackup" }
  | { type: "BeginLoadRead" }
  | { type: "QueueQuarantineBackup" }
  | { type: "FinishQuarantineBackup" }
  | { type: "FinishLoadRead" };

export function createInitialStorageQueueState(): StorageQueueState {
  return {
    diskVersion: 0,
    cacheState: "cold",
    cacheVersion: 0,
    diskBackup: "absent",
    backupDeletedByUser: false,
    queueBusy: false,
    readerState: "idle",
    readerSnapshot: 0,
  };
}

/**
 * Guard used by `StorageService.loadChats` when committing a pre-quarantine
 * backup inside the serialized operation queue: only write the backup when the
 * raw storage payload has not changed since the reader started.
 */
export function shouldCommitQuarantineBackup(
  snapshotPayload: string | null,
  latestPayload: string | null,
): boolean {
  return snapshotPayload !== null && latestPayload === snapshotPayload;
}

export function transitionStorageQueue(
  state: StorageQueueState,
  event: StorageQueueEvent,
  maxVersion: number,
): StorageQueueState {
  let next: StorageQueueState = state;

  switch (event.type) {
    case "BeginMutation": {
      if (!state.queueBusy && state.diskVersion < maxVersion) {
        next = { ...state, queueBusy: true };
      }
      break;
    }
    case "CommitMutation": {
      if (state.queueBusy && state.diskVersion < maxVersion) {
        const nextVersion = state.diskVersion + 1;
        next = {
          ...state,
          diskVersion: nextVersion,
          cacheState: "warm",
          cacheVersion: nextVersion,
          queueBusy: false,
        };
      }
      break;
    }
    case "FailMutation": {
      if (state.queueBusy) {
        next = {
          ...state,
          cacheState: "cold",
          cacheVersion: 0,
          queueBusy: false,
        };
      }
      break;
    }
    case "DeleteChatAndBackup": {
      if (!state.queueBusy && state.diskVersion < maxVersion) {
        next = {
          ...state,
          diskVersion: state.diskVersion + 1,
          diskBackup: "absent",
          backupDeletedByUser: true,
          cacheState: "cold",
          cacheVersion: 0,
        };
      }
      break;
    }
    case "BeginLoadRead": {
      if (state.readerState === "idle") {
        next = {
          ...state,
          readerState: "reading",
          readerSnapshot: state.diskVersion,
        };
      }
      break;
    }
    case "QueueQuarantineBackup": {
      if (state.readerState === "reading") {
        next = { ...state, readerState: "quarantineQueued" };
      }
      break;
    }
    case "FinishQuarantineBackup": {
      if (state.readerState === "quarantineQueued" && !state.queueBusy) {
        const stale = state.readerSnapshot !== state.diskVersion;
        next = {
          ...state,
          diskBackup: stale ? state.diskBackup : "present",
          backupDeletedByUser: stale ? state.backupDeletedByUser : false,
          readerState: "idle",
          readerSnapshot: 0,
        };
      }
      break;
    }
    case "FinishLoadRead": {
      if (state.readerState === "reading") {
        next = { ...state, readerState: "idle", readerSnapshot: 0 };
      }
      break;
    }
    default:
      assertNever(event, "StorageQueueEvent");
  }

  emitMachineTrace(STORAGE_QUEUE_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}
