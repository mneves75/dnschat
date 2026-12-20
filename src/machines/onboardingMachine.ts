import { assertNever, emitMachineTrace } from "./types";

export const ONBOARDING_SPEC = "NativeBridgeAndOnboarding";
export const ONBOARDING_LAST_STEP = 4;

export type OnboardingMachineState = {
  onbLoaded: boolean;
  onbStep: number;
  onbCompleted: boolean;
};

export type OnboardingMachineEvent =
  | { type: "OnbLoad" }
  | { type: "OnbNext" }
  | { type: "OnbPrev" }
  | { type: "OnbComplete" }
  | { type: "OnbReset" };

export function createInitialOnboardingState(): OnboardingMachineState {
  return {
    onbLoaded: false,
    onbStep: 0,
    onbCompleted: false,
  };
}

export function transitionOnboarding(
  state: OnboardingMachineState,
  event: OnboardingMachineEvent,
  lastStep = ONBOARDING_LAST_STEP,
): OnboardingMachineState {
  let next: OnboardingMachineState = state;

  switch (event.type) {
    case "OnbLoad": {
      if (!state.onbLoaded) {
        next = { ...state, onbLoaded: true };
      }
      break;
    }
    case "OnbNext": {
      if (state.onbLoaded && !state.onbCompleted && state.onbStep < lastStep) {
        next = { ...state, onbStep: state.onbStep + 1 };
      }
      break;
    }
    case "OnbPrev": {
      if (state.onbLoaded && !state.onbCompleted && state.onbStep > 0) {
        next = { ...state, onbStep: state.onbStep - 1 };
      }
      break;
    }
    case "OnbComplete": {
      if (state.onbLoaded && !state.onbCompleted) {
        next = { ...state, onbCompleted: true, onbStep: lastStep };
      }
      break;
    }
    case "OnbReset": {
      if (state.onbLoaded) {
        next = { ...state, onbCompleted: false, onbStep: 0 };
      }
      break;
    }
    default:
      assertNever(event, "OnboardingMachineEvent");
  }

  emitMachineTrace(ONBOARDING_SPEC, {
    action: event.type,
    state: next as unknown as Record<string, unknown>,
  });
  return next;
}
