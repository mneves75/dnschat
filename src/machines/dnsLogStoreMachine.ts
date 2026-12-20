import { assertNever, emitMachineTrace } from "./types";

export const DNS_LOG_STORE_SPEC = "DnsLogLifecycle";

export type DnsLogStoreState = {
  storeLoaded: boolean;
  diskLogs: string[];
  memLogs: string[];
  activeQueries: string[];
  sensitiveKeys: string[];
  pendingPurged: string[];
  hasRetainFilter: boolean;
  retainedSet: string[];
  clearState: "idle" | "pending" | "failed";
};

export type DnsLogStoreEvent =
  | { type: "LoadStore" }
  | { type: "StartQuery"; chatId: string }
  | { type: "EndQuery"; chatId: string }
  | { type: "PurgeChat"; chatId: string }
  | { type: "RetainChats"; keep: string[] }
  | { type: "BeginClear" }
  | { type: "ClearSucceed" }
  | { type: "ClearFail" }
  | { type: "ResetClearFlag" };

const addUnique = (items: readonly string[], item: string): string[] =>
  items.includes(item) ? [...items] : [...items, item].sort();

const removeItem = (items: readonly string[], item: string): string[] =>
  items.filter((entry) => entry !== item);

const intersectSorted = (
  left: readonly string[],
  right: readonly string[],
): string[] => {
  const rightSet = new Set(right);
  return left.filter((entry) => rightSet.has(entry)).sort();
};

const unionSorted = (
  left: readonly string[],
  right: readonly string[],
): string[] => Array.from(new Set([...left, ...right])).sort();

/**
 * Pure filter-state helpers consumed directly by `DNSLogService` so pre-load
 * `purgeChat` / `retainChats` filters always intersect cleanly and are cleared
 * atomically by `loadPersistentLogs` and `clearLogs`.
 */
export type PendingLogFilters = {
  purgedChatIds: Set<string>;
  retainedChatIds: Set<string> | null;
};

export function createPendingLogFilters(): PendingLogFilters {
  return {
    purgedChatIds: new Set(),
    retainedChatIds: null,
  };
}

export function clearPendingLogFilters(filters: PendingLogFilters): void {
  filters.purgedChatIds.clear();
  filters.retainedChatIds = null;
}

export function applyPendingRetainFilter(
  filters: PendingLogFilters,
  keep: ReadonlySet<string>,
): void {
  if (filters.retainedChatIds === null) {
    filters.retainedChatIds = new Set(keep);
    return;
  }
  const narrowed = new Set<string>();
  for (const id of filters.retainedChatIds) {
    if (keep.has(id)) {
      narrowed.add(id);
    }
  }
  filters.retainedChatIds = narrowed;
}

export function allowsChatThroughPendingFilters(
  filters: PendingLogFilters,
  chatId: string | undefined,
): boolean {
  if (!chatId) {
    return true;
  }
  if (filters.purgedChatIds.has(chatId)) {
    return false;
  }
  if (
    filters.retainedChatIds !== null &&
    !filters.retainedChatIds.has(chatId)
  ) {
    return false;
  }
  return true;
}

export function createInitialDnsLogStoreState(
  diskLogs: readonly string[],
): DnsLogStoreState {
  return {
    storeLoaded: false,
    diskLogs: [...diskLogs].sort(),
    memLogs: [],
    activeQueries: [],
    sensitiveKeys: [],
    pendingPurged: [],
    hasRetainFilter: false,
    retainedSet: [],
    clearState: "idle",
  };
}

export function transitionDnsLogStore(
  state: DnsLogStoreState,
  event: DnsLogStoreEvent,
): DnsLogStoreState {
  let next: DnsLogStoreState = state;

  switch (event.type) {
    case "LoadStore": {
      if (!state.storeLoaded) {
        const purged = new Set(state.pendingPurged);
        const retained = state.hasRetainFilter
          ? new Set(state.retainedSet)
          : null;
        const surviving = state.diskLogs.filter(
          (id) => !purged.has(id) && (retained === null || retained.has(id)),
        );
        next = {
          ...state,
          storeLoaded: true,
          memLogs: unionSorted(state.memLogs, surviving),
          pendingPurged: [],
          hasRetainFilter: false,
          retainedSet: [],
        };
      }
      break;
    }
    case "StartQuery": {
      if (!state.activeQueries.includes(event.chatId)) {
        next = {
          ...state,
          activeQueries: addUnique(state.activeQueries, event.chatId),
          sensitiveKeys: addUnique(state.sensitiveKeys, event.chatId),
        };
      }
      break;
    }
    case "EndQuery": {
      if (state.activeQueries.includes(event.chatId)) {
        const memLogs = addUnique(state.memLogs, event.chatId);
        next = {
          ...state,
          activeQueries: removeItem(state.activeQueries, event.chatId),
          sensitiveKeys: removeItem(state.sensitiveKeys, event.chatId),
          memLogs,
          diskLogs: state.storeLoaded ? memLogs : state.diskLogs,
        };
      }
      break;
    }
    case "PurgeChat": {
      const memLogs = removeItem(state.memLogs, event.chatId);
      next = {
        ...state,
        activeQueries: removeItem(state.activeQueries, event.chatId),
        sensitiveKeys: removeItem(state.sensitiveKeys, event.chatId),
        memLogs,
        diskLogs: state.storeLoaded ? memLogs : state.diskLogs,
        pendingPurged: state.storeLoaded
          ? state.pendingPurged
          : addUnique(state.pendingPurged, event.chatId),
      };
      break;
    }
    case "RetainChats": {
      const keep = Array.from(new Set(event.keep)).sort();
      const memLogs = intersectSorted(state.memLogs, keep);
      next = {
        ...state,
        activeQueries: intersectSorted(state.activeQueries, keep),
        sensitiveKeys: intersectSorted(state.sensitiveKeys, keep),
        memLogs,
        diskLogs: state.storeLoaded ? memLogs : state.diskLogs,
        hasRetainFilter: state.storeLoaded ? state.hasRetainFilter : true,
        retainedSet: state.storeLoaded
          ? state.retainedSet
          : state.hasRetainFilter
            ? intersectSorted(state.retainedSet, keep)
            : keep,
      };
      break;
    }
    case "BeginClear": {
      if (state.clearState === "idle") {
        next = { ...state, clearState: "pending" };
      }
      break;
    }
    case "ClearSucceed": {
      if (state.clearState === "pending") {
        next = {
          storeLoaded: true,
          diskLogs: [],
          memLogs: [],
          activeQueries: [],
          sensitiveKeys: [],
          pendingPurged: [],
          hasRetainFilter: false,
          retainedSet: [],
          clearState: "idle",
        };
      }
      break;
    }
    case "ClearFail": {
      if (state.clearState === "pending") {
        next = { ...state, clearState: "failed" };
      }
      break;
    }
    case "ResetClearFlag": {
      if (state.clearState === "failed") {
        next = { ...state, clearState: "idle" };
      }
      break;
    }
    default:
      assertNever(event, "DnsLogStoreEvent");
  }

  const params =
    event.type === "StartQuery" ||
    event.type === "EndQuery" ||
    event.type === "PurgeChat"
      ? [event.chatId]
      : event.type === "RetainChats"
        ? [event.keep]
        : undefined;
  emitMachineTrace(
    DNS_LOG_STORE_SPEC,
    params !== undefined
      ? {
          action: event.type,
          params,
          state: next as unknown as Record<string, unknown>,
        }
      : {
          action: event.type,
          state: next as unknown as Record<string, unknown>,
        },
  );
  return next;
}
