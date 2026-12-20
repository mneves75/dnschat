import { assertNever, emitMachineTrace } from "./types";

export const CHAT_SESSION_SPEC = "ChatSessionLifecycle";

export type ChatSessionState = {
  diskChats: string[];
  chats: string[];
  selectedChat: string | "none";
  loadGen: number;
  inFlightLoadGen: number;
  loadSnapshot: string[];
  sendState: "idle" | "sending";
  sendChat: string | "none";
  deletedDuringSend: boolean;
  errorKind: "none" | "dns" | "storage";
};

export type ChatSessionEvent =
  | { type: "BeginLoad" }
  | { type: "FinishLoad" }
  | { type: "CreateChat"; chatId: string }
  | { type: "DeleteChat"; chatId: string }
  | { type: "SelectChat"; chatId: string }
  | { type: "StartSend" }
  | { type: "SendSucceed" }
  | { type: "SendFailDns" };

export function createInitialChatSessionState(
  initialChats: readonly string[],
): ChatSessionState {
  const chats = [...initialChats].sort();
  return {
    diskChats: chats,
    chats,
    selectedChat: chats[0] ?? "none",
    loadGen: 0,
    inFlightLoadGen: 0,
    loadSnapshot: [],
    sendState: "idle",
    sendChat: "none",
    deletedDuringSend: false,
    errorKind: "none",
  };
}

/**
 * Resolves which chat remains selected when a load completes: preserve the
 * caller's explicit preference only if it exists, otherwise keep the currently
 * selected chat if it still exists, else fall back to the first loaded chat.
 */
export function selectChatAfterLoad<T extends { id: string }>(
  loadedChats: readonly T[],
  currentChatId: string | null,
  preferredChatId?: string | null,
): T | null {
  if (preferredChatId) {
    const preferred = loadedChats.find((chat) => chat.id === preferredChatId);
    if (preferred) {
      return preferred;
    }
  }
  if (currentChatId) {
    const current = loadedChats.find((chat) => chat.id === currentChatId);
    if (current) {
      return current;
    }
  }
  return loadedChats[0] ?? null;
}

export function transitionChatSession(
  state: ChatSessionState,
  event: ChatSessionEvent,
): ChatSessionState {
  let next: ChatSessionState = state;

  switch (event.type) {
    case "BeginLoad": {
      if (state.inFlightLoadGen === 0) {
        const nextGen = state.loadGen + 1;
        next = {
          ...state,
          loadGen: nextGen,
          inFlightLoadGen: nextGen,
          loadSnapshot: [...state.diskChats],
        };
      }
      break;
    }
    case "FinishLoad": {
      if (state.inFlightLoadGen > 0) {
        if (state.inFlightLoadGen === state.loadGen) {
          const snapshot = state.loadSnapshot;
          const selectedChat =
            state.selectedChat !== "none" &&
            snapshot.includes(state.selectedChat)
              ? state.selectedChat
              : (snapshot[0] ?? "none");
          next = {
            ...state,
            chats: [...snapshot],
            selectedChat,
            inFlightLoadGen: 0,
            loadSnapshot: [],
          };
        } else {
          next = {
            ...state,
            inFlightLoadGen: 0,
            loadSnapshot: [],
          };
        }
      }
      break;
    }
    case "CreateChat": {
      if (
        !state.chats.includes(event.chatId) &&
        !(state.sendState === "sending" && state.sendChat === event.chatId)
      ) {
        const nextChats = [...state.chats, event.chatId].sort();
        next = {
          ...state,
          diskChats: [...state.diskChats, event.chatId].sort(),
          chats: nextChats,
          selectedChat: event.chatId,
          loadGen: state.loadGen + 1,
          errorKind: "none",
        };
      }
      break;
    }
    case "DeleteChat": {
      if (state.chats.includes(event.chatId)) {
        next = {
          ...state,
          diskChats: state.diskChats.filter((id) => id !== event.chatId),
          chats: state.chats.filter((id) => id !== event.chatId),
          selectedChat:
            state.selectedChat === event.chatId ? "none" : state.selectedChat,
          loadGen: state.loadGen + 1,
          deletedDuringSend:
            state.sendState === "sending" && state.sendChat === event.chatId
              ? true
              : state.deletedDuringSend,
        };
      }
      break;
    }
    case "SelectChat": {
      if (state.chats.includes(event.chatId)) {
        next = { ...state, selectedChat: event.chatId };
      }
      break;
    }
    case "StartSend": {
      if (
        state.sendState === "idle" &&
        state.selectedChat !== "none" &&
        state.chats.includes(state.selectedChat)
      ) {
        next = {
          ...state,
          sendState: "sending",
          sendChat: state.selectedChat,
          deletedDuringSend: false,
          errorKind: "none",
        };
      }
      break;
    }
    case "SendSucceed": {
      if (state.sendState === "sending") {
        const stillExists =
          !state.deletedDuringSend &&
          state.sendChat !== "none" &&
          state.chats.includes(state.sendChat);
        next = {
          ...state,
          errorKind: stillExists ? "none" : state.errorKind,
          sendState: "idle",
          sendChat: "none",
          deletedDuringSend: false,
        };
      }
      break;
    }
    case "SendFailDns": {
      if (state.sendState === "sending") {
        const stillExists =
          !state.deletedDuringSend &&
          state.sendChat !== "none" &&
          state.chats.includes(state.sendChat);
        next = {
          ...state,
          errorKind: stillExists ? "dns" : state.errorKind,
          sendState: "idle",
          sendChat: "none",
          deletedDuringSend: false,
        };
      }
      break;
    }
    default:
      assertNever(event, "ChatSessionEvent");
  }

  const params =
    event.type === "CreateChat" ||
    event.type === "DeleteChat" ||
    event.type === "SelectChat"
      ? [event.chatId]
      : undefined;
  emitMachineTrace(
    CHAT_SESSION_SPEC,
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
