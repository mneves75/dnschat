/** Settings section that sends one diagnostic prompt over a chosen transport. */

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Form } from "../../components/glass/GlassForm";
import { LiquidGlassWrapper } from "../../components/LiquidGlassWrapper";
import { PressableRipple } from "../../components/PressableRipple";
import { useSettings } from "../../context/SettingsContext";
import { useTranslation } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { DNSService } from "../../services/dnsService";
import { useTransportTestThrottle } from "../../ui/hooks/useTransportTestThrottle";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import { getMinimumTouchTarget } from "../../ui/theme/liquidGlassSpacing";

const TEST_MESSAGE = "ping";
const TRANSPORTS = ["native", "udp", "tcp"] as const;
type Transport = (typeof TRANSPORTS)[number];

type TestOutcome = { failed: boolean; value: string };
/** The last outcome stays while the next test runs, so nothing below moves. */
type TestState = { running: boolean; outcome: TestOutcome | null };

function useTransportTest() {
  const { dnsServer, enableMockDNS } = useSettings();
  const { t } = useTranslation();
  const [state, setState] = React.useState<TestState>({
    running: false,
    outcome: null,
  });
  const finish = (failed: boolean, value: string) =>
    setState({ running: false, outcome: { failed, value } });
  // Shared throttle keeps diagnostics aligned with docs/SETTINGS.md guidance.
  const throttle = useTransportTestThrottle();

  const run = async (
    blockedBy: MessageKey | null,
    register: () => void,
    send: () => Promise<string>,
  ) => {
    if (state.running) return;
    if (blockedBy) {
      finish(true, t(blockedBy));
      return;
    }
    register();
    setState((previous) => ({ ...previous, running: true }));
    try {
      finish(false, await send());
    } catch (error) {
      finish(true, error instanceof Error ? error.message : String(error));
    }
  };

  return {
    state,
    testChain: () =>
      run(throttle.checkChainAvailability(), throttle.registerChainRun, () =>
        DNSService.queryLLM(TEST_MESSAGE, dnsServer, enableMockDNS),
      ),
    testTransport: (transport: Transport) =>
      run(
        throttle.checkForcedAvailability(transport),
        () => throttle.registerForcedRun(transport),
        () => DNSService.testTransport(TEST_MESSAGE, transport, dnsServer),
      ),
  };
}

/** `stale` is the previous outcome holding its place while a new test runs. */
function TestResult({
  failed,
  value,
  stale,
}: TestOutcome & { stale: boolean }) {
  const { t } = useTranslation();
  const palette = useImessagePalette();

  return (
    <View
      style={[
        styles.result,
        { backgroundColor: palette.highlight },
        stale && styles.stale,
      ]}
      aria-hidden={stale}
      accessibilityRole={failed ? "alert" : undefined}
      accessibilityLiveRegion={failed ? "assertive" : "polite"}
    >
      <Text style={[styles.resultText, { color: palette.textPrimary }]}>
        {t(
          failed
            ? "screen.glassSettings.results.error"
            : "screen.glassSettings.results.label",
          { value },
        )}
      </Text>
    </View>
  );
}

export function TransportTestSection() {
  const { t } = useTranslation();
  const palette = useImessagePalette();
  const { state, testChain, testTransport } = useTransportTest();
  // Honour platform minimum touch targets (44pt iOS / 48dp Android).
  const minimumTouchTarget = getMinimumTouchTarget();
  const targetSize = {
    minHeight: minimumTouchTarget,
    minWidth: minimumTouchTarget,
  };
  const testLabel = t(
    state.running
      ? "screen.settings.sections.transportTest.testingButton"
      : "screen.settings.sections.transportTest.testButton",
  );

  return (
    <Form.Section
      title={t("screen.settings.sections.transportTest.title")}
      footer={t("screen.settings.sections.transportTest.description")}
    >
      <Form.Item
        title={t("screen.settings.sections.transportTest.messageLabel")}
        subtitle={TEST_MESSAGE}
      />
      <LiquidGlassWrapper
        variant="interactive"
        shape="capsule"
        style={styles.testCapsule}
      >
        <PressableRipple
          testID="settings-transport-test"
          onPress={testChain}
          accessibilityRole="button"
          accessibilityLabel={testLabel}
          accessibilityHint={t(
            "screen.settings.sections.transportTest.testHint",
          )}
          accessibilityState={{ busy: state.running }}
          style={[styles.testButton, targetSize]}
        >
          <Text style={[styles.testButtonText, { color: palette.textPrimary }]}>
            {testLabel}
          </Text>
        </PressableRipple>
      </LiquidGlassWrapper>
      <View style={styles.forceRow}>
        {TRANSPORTS.map((transport) => {
          const label = t(
            `screen.settings.sections.transportTest.transports.${transport}` as const,
          );
          return (
            <LiquidGlassWrapper
              key={transport}
              variant="interactive"
              shape="capsule"
              style={styles.forceCapsule}
            >
              <PressableRipple
                testID={`settings-force-${transport}`}
                onPress={() => testTransport(transport)}
                accessibilityRole="button"
                accessibilityLabel={t(
                  "screen.settings.sections.transportTest.forceAccessibilityLabel",
                  { transport: label },
                )}
                accessibilityHint={t(
                  "screen.settings.sections.transportTest.forceHint",
                  { transport: label },
                )}
                style={[styles.forceButton, targetSize]}
              >
                <Text
                  style={[
                    styles.forceButtonText,
                    { color: palette.textPrimary },
                  ]}
                >
                  {label}
                </Text>
              </PressableRipple>
            </LiquidGlassWrapper>
          );
        })}
      </View>
      {state.outcome && <TestResult {...state.outcome} stale={state.running} />}
    </Form.Section>
  );
}

const styles = StyleSheet.create({
  testCapsule: {
    marginVertical: 8,
    marginHorizontal: 20,
    alignItems: "center",
    padding: 10,
  },
  testButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  testButtonText: {
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 0.2,
    textAlign: "center",
  },
  forceRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingVertical: 8,
  },
  forceCapsule: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  forceButton: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  forceButtonText: {
    fontSize: 14,
    fontWeight: "600",
    letterSpacing: 0.2,
    textAlign: "center",
  },
  result: {
    padding: 16,
  },
  stale: {
    opacity: 0.4,
  },
  resultText: {
    fontSize: 16,
    lineHeight: 24,
  },
});
