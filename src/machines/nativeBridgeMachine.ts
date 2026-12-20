import { assertNever, emitMachineTrace } from "./types";

export const NATIVE_BRIDGE_SPEC = "NativeBridgeAndOnboarding";

export type NativeBridgeState = {
  capState: "empty" | "cachedValid" | "cachedPermFail" | "probing";
  capGen: number;
  probeGen: number;
  sanitizerState: "unknown" | "ready" | "transientFail" | "permFail";
};

export type NativeBridgeEvent =
  | { type: "StartProbe" }
  | { type: "ProbeSanitizerTransientFail" }
  | { type: "ProbeSanitizerPermFail" }
  | { type: "ProbeSucceed" }
  | { type: "InvalidateCaps" };

export function createInitialNativeBridgeState(): NativeBridgeState {
  return {
    capState: "empty",
    capGen: 0,
    probeGen: 0,
    sanitizerState: "unknown",
  };
}

export function transitionNativeBridge(
  state: NativeBridgeState,
  event: NativeBridgeEvent,
): NativeBridgeState {
  let next: NativeBridgeState = state;

  switch (event.type) {
    case "StartProbe": {
      if (state.capState === "empty") {
        next = {
          ...state,
          capState: "probing",
          probeGen: state.capGen,
        };
      }
      break;
    }
    case "ProbeSanitizerTransientFail": {
      if (state.capState === "probing") {
        next = {
          ...state,
          sanitizerState: "transientFail",
          capState: "empty",
        };
      }
      break;
    }
    case "ProbeSanitizerPermFail": {
      if (state.capState === "probing") {
        next = {
          ...state,
          sanitizerState: "permFail",
          capState:
            state.probeGen === state.capGen ? "cachedPermFail" : "empty",
        };
      }
      break;
    }
    case "ProbeSucceed": {
      if (state.capState === "probing") {
        next = {
          ...state,
          sanitizerState: "ready",
          capState: state.probeGen === state.capGen ? "cachedValid" : "empty",
        };
      }
      break;
    }
    case "InvalidateCaps": {
      next = {
        ...state,
        capGen: state.capGen + 1,
        capState: "empty",
      };
      break;
    }
    default:
      assertNever(event, "NativeBridgeEvent");
  }

  emitMachineTrace(NATIVE_BRIDGE_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}
