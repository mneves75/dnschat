/**
 * Regressions for the redesign follow-up corrections.
 *
 * Covers the defects introduced (or left behind) when Liquid Glass was removed
 * from routine content: a square-clipped form panel, an onboarding preview that
 * disagreed with the real chat bubble, a stray separator under the last log row,
 * inert accessibility props, and a hardcoded last-item index.
 */
import React from "react";
import type { ReactTestRenderer } from "react-test-renderer";
import { act } from "react-test-renderer";
import { createWithSuppressedWarnings } from "./utils/reactTestRenderer";

// ==================================================================================
// LOGS RENDER REGRESSION (LAST-ROW SEPARATOR)
// ==================================================================================

jest.mock("../src/i18n", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock("../src/context/AccessibilityContext", () => ({
  useAccessibility: () => ({
    isReduceMotionEnabled: false,
    isReduceTransparencyEnabled: false,
    highContrastEnabled: false,
  }),
  useHighContrast: () => ({ isHighContrast: false }),
  useMotionReduction: () => ({
    shouldReduceMotion: true,
    animationDuration: undefined,
  }),
  useScreenReader: () => ({ isEnabled: false, announce: () => undefined }),
  useFontSize: () => ({ scale: 1.0 }),
}));

jest.mock("../src/ui/hooks/useScreenEntrance", () => ({
  useScreenEntrance: () => ({ animatedStyle: {} }),
}));

jest.mock("../src/ui/hooks/useStaggeredList", () => {
  const ReactModule = require("react");
  return {
    useStaggeredListValues: () => ({ opacities: [], translates: [] }),
    AnimatedListItem: ({ children }: { children?: React.ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, children),
  };
});

jest.mock("../src/components/glass/GlassForm", () => {
  const ReactModule = require("react");
  type ChildrenOnly = { children?: React.ReactNode };
  const Passthrough = ({ children }: ChildrenOnly) =>
    ReactModule.createElement(ReactModule.Fragment, null, children);
  return {
    Form: {
      List: Passthrough,
      Section: Passthrough,
      Item: Passthrough,
      Link: Passthrough,
    },
  };
});

jest.mock("../src/services/dnsLogService", () => {
  const buildLog = (id: string) => ({
    id,
    query: "secret prompt",
    chatTitle: "secret title",
    response: "secret answer",
    startTime: new Date("2026-01-01T10:00:00Z").getTime(),
    finalStatus: "success",
    finalMethod: "udp",
    totalDuration: 120,
    entries: [],
  });
  const fixtures = [buildLog("log-1"), buildLog("log-2")];

  return {
    DNSLogService: {
      initialize: jest.fn(() => Promise.resolve()),
      getLogs: jest.fn(() => fixtures),
      subscribe: jest.fn(() => () => undefined),
      clearLogs: jest.fn(() => Promise.resolve()),
      formatDuration: (value: number) => `${value}ms`,
      getStatusIcon: () => "OK",
      getMethodColor: () => "#2196F3",
    },
  };
});

describe("Logs list separators", () => {
  it("renders a recoverable error state when encrypted logs cannot be loaded", async () => {
    const { DNSLogService } = require("../src/services/dnsLogService") as {
      DNSLogService: {
        initialize: jest.Mock<Promise<void>, []>;
      };
    };
    DNSLogService.initialize.mockRejectedValueOnce(
      new Error("secure storage unavailable"),
    );

    const { Logs } = require("../src/navigation/screens/Logs") as {
      Logs: React.ComponentType;
    };
    let renderer: ReactTestRenderer | undefined;
    await act(async () => {
      renderer = createWithSuppressedWarnings(<Logs />);
      await Promise.resolve();
    });

    if (!renderer) throw new Error("renderer was not created");
    expect(
      renderer.root.findByProps({ testID: "logs-load-error" }),
    ).toBeDefined();

    await act(async () => {
      renderer?.unmount();
    });
  });

  it("clears the spinner and reports the failure when a refresh fails", async () => {
    const { DNSLogService } = require("../src/services/dnsLogService");
    const { Logs } = require("../src/navigation/screens/Logs");
    let renderer: ReactTestRenderer | undefined;
    await act(async () => {
      renderer = createWithSuppressedWarnings(<Logs />);
    });
    const list = () => renderer!.root.findByProps({ testID: "logs-screen" });

    let fail: (error: Error) => void = () => undefined;
    DNSLogService.initialize.mockReturnValueOnce(
      new Promise((_resolve, reject) => (fail = reject)),
    );
    await act(async () => list().props["onRefresh"]());
    expect(list().props["refreshing"]).toBe(true);
    await act(async () => fail(new Error("secure storage unavailable")));

    expect(list().props["refreshing"]).toBe(false);
    expect(
      renderer!.root.findByProps({ testID: "logs-load-error" }),
    ).toBeDefined();
    await act(async () => renderer?.unmount());
  });

  it("never shows a stored prompt, title or answer, even in an open row", async () => {
    const { Logs } = require("../src/navigation/screens/Logs");
    let renderer: ReactTestRenderer | undefined;
    await act(async () => {
      renderer = createWithSuppressedWarnings(<Logs />);
    });
    await act(async () =>
      renderer!.root
        .findByProps({ testID: "logs-entry-log-1" })
        .props["onPress"](),
    );

    const shown = JSON.stringify(renderer!.toJSON());
    expect(shown).toContain("screen.logs.labels.redactedResponse");
    expect(shown).not.toContain("secret");
    await act(async () => renderer?.unmount());
  });

  it("draws a hairline between rows but not under the last one", async () => {
    const { Logs } = require("../src/navigation/screens/Logs") as {
      Logs: React.ComponentType;
    };
    const { StyleSheet, View } = require("react-native") as {
      StyleSheet: {
        flatten: (
          style: unknown,
        ) => Record<string, number | string | undefined>;
        hairlineWidth: number;
      };
      View: React.ElementType;
    };

    let renderer: ReactTestRenderer | undefined;
    await act(async () => {
      renderer = createWithSuppressedWarnings(<Logs />);
    });

    if (!renderer) throw new Error("renderer was not created");
    const rendered: ReactTestRenderer = renderer;

    const cards = ["log-1", "log-2"].map((id) => {
      const row = rendered.root.findByProps({ testID: `logs-entry-${id}` });
      const card = row.findAllByType(View).find((node) => {
        const style = StyleSheet.flatten(node.props["style"]);
        return style?.["padding"] === 16 && "borderBottomWidth" in style;
      });

      if (!card) throw new Error(`log card ${id} was not rendered`);
      return StyleSheet.flatten(card.props["style"]);
    });

    expect(cards).toHaveLength(2);
    expect(cards[0]?.["borderBottomWidth"]).toBe(StyleSheet.hairlineWidth);
    expect(cards[1]?.["borderBottomWidth"]).toBe(0);

    await act(async () => {
      renderer?.unmount();
    });
  });
});
