import React from "react";
import { act } from "react-test-renderer";
import type { ReactTestRenderer } from "react-test-renderer";
import { createWithSuppressedWarnings } from "./utils/reactTestRenderer";

type TimingConfig = {
  duration: number;
};

const mockAnimation = {
  setCalls: [] as number[],
  timingCalls: [] as Array<{ toValue: number; config: TimingConfig }>,
};

jest.mock("react-native-reanimated", () => {
  const ReactActual = require("react");
  const { View } = require("react-native");
  return {
    __esModule: true,
    default: {
      View: (props: Record<string, unknown>) =>
        ReactActual.createElement(View, props),
    },
    useSharedValue: (initial: number) => {
      let current = initial;
      return {
        get: () => current,
        set: (next: number | { __timing: number; config: TimingConfig }) => {
          if (typeof next === "object" && next !== null && "__timing" in next) {
            current = next.__timing;
            mockAnimation.timingCalls.push({
              toValue: next.__timing,
              config: next.config,
            });
          } else {
            current = next;
            mockAnimation.setCalls.push(next);
          }
        },
      };
    },
    useAnimatedStyle: (fn: () => unknown) => fn(),
    withTiming: (toValue: number, config: TimingConfig) => ({
      __timing: toValue,
      config,
    }),
  };
});

let mockReduceMotion = false;
let mockOnboarding = { currentStep: 0, steps: [{}, {}, {}, {}] };

jest.mock("../src/context/AccessibilityContext", () => ({
  useMotionReduction: () => ({ shouldReduceMotion: mockReduceMotion }),
}));
jest.mock("../src/context/OnboardingContext", () => ({
  useOnboarding: () => mockOnboarding,
}));
jest.mock("../src/i18n", () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));
jest.mock("../src/ui/theme/imessagePalette", () => ({
  useImessagePalette: () => ({
    textSecondary: "#444444",
    separator: "#c6c6c8",
    userBubble: "#007aff",
  }),
}));
jest.mock("../src/ui/hooks/useTypography", () => ({
  useTypography: () => ({ footnote: { fontSize: 13 } }),
}));

const { OnboardingProgress } =
  require("../src/components/onboarding/OnboardingProgress") as typeof import("../src/components/onboarding/OnboardingProgress");

describe("OnboardingProgress reduce motion behavior", () => {
  let tree: ReactTestRenderer | undefined;

  const render = () => {
    act(() => {
      tree = createWithSuppressedWarnings(
        React.createElement(OnboardingProgress),
      );
    });
    return tree!;
  };

  const resetAnimation = () => {
    mockAnimation.setCalls.length = 0;
    mockAnimation.timingCalls.length = 0;
  };

  beforeEach(() => {
    mockReduceMotion = false;
    mockOnboarding = { currentStep: 0, steps: [{}, {}, {}, {}] };
    resetAnimation();
  });

  afterEach(() => {
    act(() => tree?.unmount());
    tree = undefined;
  });

  it("snaps scaleX to the new progress without a timing animation when Reduce Motion is on", () => {
    mockReduceMotion = true;
    const rendered = render();

    expect(mockAnimation.setCalls).toEqual([0.25]);
    expect(mockAnimation.timingCalls).toHaveLength(0);

    resetAnimation();
    mockOnboarding = { ...mockOnboarding, currentStep: 1 };
    act(() => rendered.update(React.createElement(OnboardingProgress)));

    expect(mockAnimation.setCalls).toEqual([0.5]);
    expect(mockAnimation.timingCalls).toHaveLength(0);
  });

  it("animates progress scaleX over 300ms when Reduce Motion is off", () => {
    const rendered = render();

    expect(mockAnimation.setCalls).toHaveLength(0);
    expect(mockAnimation.timingCalls).toEqual([
      { toValue: 0.25, config: { duration: 300 } },
    ]);

    resetAnimation();
    mockOnboarding = { ...mockOnboarding, currentStep: 2 };
    act(() => rendered.update(React.createElement(OnboardingProgress)));

    expect(mockAnimation.timingCalls).toEqual([
      { toValue: 0.75, config: { duration: 300 } },
    ]);
  });

  it("announces the current step out of the total", () => {
    mockOnboarding = { ...mockOnboarding, currentStep: 2 };
    const rendered = render();

    expect(JSON.stringify(rendered.toJSON())).toContain(
      'screen.onboarding.navigation.stepCounter:{\\"current\\":3,\\"total\\":4}',
    );
  });
});
