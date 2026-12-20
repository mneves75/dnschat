import { assertNever, emitMachineTrace } from "./types";

export const COMPOSER_ECHO_SPEC = "NativeBridgeAndOnboarding";

export type ComposerEchoState = {
  echoActive: boolean;
  echoMatches: boolean;
  composerCleared: boolean;
};

export type ComposerEchoEvent =
  | { type: "SendStart" }
  | { type: "SendRejected" }
  | { type: "ChangeTextMatch" }
  | { type: "ChangeTextDistinct" };

export function createInitialComposerEchoState(): ComposerEchoState {
  return {
    echoActive: false,
    echoMatches: false,
    composerCleared: false,
  };
}

export function transitionComposerEcho(
  state: ComposerEchoState,
  event: ComposerEchoEvent,
): ComposerEchoState {
  let next: ComposerEchoState = state;

  switch (event.type) {
    case "SendStart": {
      if (!state.echoActive) {
        next = {
          echoActive: true,
          echoMatches: false,
          composerCleared: false,
        };
      }
      break;
    }
    case "SendRejected": {
      if (state.echoActive) {
        next = {
          echoActive: false,
          echoMatches: false,
          composerCleared: false,
        };
      }
      break;
    }
    case "ChangeTextMatch": {
      if (state.echoActive) {
        next = {
          echoActive: false,
          echoMatches: true,
          composerCleared: true,
        };
      }
      break;
    }
    case "ChangeTextDistinct": {
      if (state.echoActive) {
        next = {
          echoActive: false,
          echoMatches: false,
          composerCleared: false,
        };
      }
      break;
    }
    default:
      assertNever(event, "ComposerEchoEvent");
  }

  emitMachineTrace(COMPOSER_ECHO_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}
