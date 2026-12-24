/**
 * GlassSettings - Evan Bacon Glass UI Settings Screen
 *
 * Complete reimplementation of the settings screen using Evan Bacon's
 * glass UI components, showcasing all glass effects and interactions.
 *
 * Features:
 * - Screen entrance animations
 * - Palette-based theming
 * - Glass UI components
 *
 * @author DNSChat Team
 * @since 1.8.0 (iOS 26 Liquid Glass Support + Evan Bacon Glass UI)
 * @see IOS-GUIDELINES.md - iOS 26 Liquid Glass patterns
 */

import React from "react";
import { StyleSheet, Switch, Text, View, Platform, Share } from "react-native";
import Animated from "react-native-reanimated";
import { useChat } from "../../context/ChatContext";
import { useSettings } from "../../context/SettingsContext";
import { useOnboarding } from "../../context/OnboardingContext";
import { useTranslation } from "../../i18n";
import { LOCALE_LABEL_KEYS } from "../../i18n/localeMeta";
import { DEFAULT_DNS_SERVER } from "../../context/settingsStorage";
import { DNSLogService } from "../../services/dnsLogService";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import { useScreenEntrance } from "../../ui/hooks/useScreenEntrance";
import { appAlert } from "../../utils/appAlert";

import { Form } from "../../components/glass/GlassForm";
import { LiquidGlassWrapper } from "../../components/LiquidGlassWrapper";
import {
  GlassBottomSheet,
  GlassActionSheet,
  useGlassBottomSheet,
} from "../../components/glass/GlassBottomSheet";
import { HapticFeedback, persistHapticsPreference } from "../../utils/haptics";
import { devWarn } from "../../utils/devLog";
import { getAppVersionInfo } from "../../utils/appVersion";
import { openExternalLink } from "../../utils/externalLinks";
import { PressableRipple } from "../../components/PressableRipple";
import { CheckmarkIcon } from "../../components/icons/CheckmarkIcon";
import { Toast } from "../../components/ui/Toast";
import { TransportTestSection } from "./TransportTestSection";

const ABOUT_FEATURE_KEYS = [
  "line1",
  "line2",
  "line3",
  "line4",
  "line5",
] as const;

const THEME_PREFERENCES = ["system", "light", "dark"] as const;

function SettingSwitch({
  testID,
  title,
  subtitle,
  value,
  onValueChange,
}: {
  testID: string;
  title: string;
  subtitle: string;
  value: boolean;
  onValueChange: (value: boolean) => Promise<void>;
}) {
  const palette = useImessagePalette();
  const androidThumb = value ? "#FFFFFF" : palette.textTertiary;

  return (
    <Form.Item
      testID={testID}
      title={title}
      subtitle={subtitle}
      rightContent={
        <Switch
          testID={`${testID}-switch`}
          value={value}
          onValueChange={onValueChange}
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          trackColor={{
            false: palette.textTertiary,
            true: palette.userBubble,
          }}
          thumbColor={Platform.OS === "android" ? androidThumb : undefined}
        />
      }
    />
  );
}

function SheetOption({
  testID,
  title,
  description,
  accessibilityHint,
  selected,
  onPress,
}: {
  testID: string;
  title: string;
  description?: string;
  accessibilityHint: string;
  selected: boolean;
  onPress: () => void;
}) {
  const palette = useImessagePalette();

  return (
    <PressableRipple
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ selected }}
      pressedOpacity={0.82}
      style={[
        styles.option,
        {
          backgroundColor: selected
            ? `${palette.userBubble}1A`
            : palette.highlight,
        },
      ]}
    >
      <View style={styles.optionContent}>
        <View style={styles.optionText}>
          <Text style={[styles.optionTitle, { color: palette.textPrimary }]}>
            {title}
          </Text>
          {Boolean(description) && (
            <Text
              style={[styles.optionSubtitle, { color: palette.textSecondary }]}
            >
              {description}
            </Text>
          )}
        </View>
        {selected && <CheckmarkIcon size={18} color={palette.userBubble} />}
      </View>
    </PressableRipple>
  );
}

export function GlassSettings() {
  const {
    dnsServer,
    updateDnsServer,
    enableMockDNS,
    updateEnableMockDNS,
    enableHaptics,
    updateEnableHaptics,
    systemLocale,
    preferredLocale,
    availableLocales,
    updateLocale,
    themePreference,
    updateThemePreference,
    resetSettings,
    loading,
  } = useSettings();
  const { loadChats, clearAllChats } = useChat();
  const { t } = useTranslation();
  const { resetOnboarding } = useOnboarding();
  const palette = useImessagePalette();
  const { animatedStyle } = useScreenEntrance();

  // Bottom sheet states
  const dnsServerSheet = useGlassBottomSheet();
  const aboutSheet = useGlassBottomSheet();
  const supportSheet = useGlassBottomSheet();
  const themeSheet = useGlassBottomSheet();

  const reportSaveError = (setting: string, error: unknown) => {
    devWarn(`[GlassSettings] Failed to update ${setting}`, error);
    appAlert(
      t("screen.settings.alerts.saveErrorTitle"),
      t("screen.settings.alerts.saveErrorMessage"),
    );
  };

  const themeTitle = (preference: (typeof THEME_PREFERENCES)[number]) =>
    t(`screen.settings.sections.appearance.options.${preference}` as const);

  const handleSelectTheme = async (
    preference: (typeof THEME_PREFERENCES)[number],
  ) => {
    try {
      await updateThemePreference(preference);
      themeSheet.hide();
      if (Platform.OS === "ios") {
        HapticFeedback.light();
      }
    } catch (error) {
      reportSaveError("theme preference", error);
    }
  };

  // DNS Service options - llm.pieter.com is now the default (ch.at is offline)
  // NOTE: lists every selectable DNS server rather than only the default LLM chain entry.
  // returns the currently-online automatic-fallback servers (llm.pieter.com),
  // while this picker deliberately keeps ch.at selectable, and each entry maps
  // to a dedicated i18n key. Deriving would change the visible options/order.
  const dnsServerOptions = [
    {
      value: "llm.pieter.com",
      label: t("screen.glassSettings.dnsOptions.llmPieter.label"),
      description: t("screen.glassSettings.dnsOptions.llmPieter.description"),
    },
    {
      value: "ch.at",
      label: t("screen.glassSettings.dnsOptions.chAt.label"),
      description: t("screen.glassSettings.dnsOptions.chAt.description"),
    },
  ];

  const fallbackDnsOption = dnsServerOptions[0] ?? {
    value: DEFAULT_DNS_SERVER,
    label: t("screen.glassSettings.dnsOptions.llmPieter.label"),
    description: t("screen.glassSettings.dnsOptions.llmPieter.description"),
  };
  const currentDnsOption =
    dnsServerOptions.find((option) => option.value === dnsServer) ??
    fallbackDnsOption;
  const activeLocaleSelection = preferredLocale ?? null;
  const localeOptions = [
    {
      key: "system",
      title: t("screen.settings.sections.language.systemOption"),
      subtitle: t("screen.settings.sections.language.systemDescription", {
        language: t(LOCALE_LABEL_KEYS[systemLocale]),
      }),
      value: null as string | null,
    },
    ...availableLocales.map((option) => {
      const label = t(LOCALE_LABEL_KEYS[option.locale]);
      return {
        key: option.locale,
        title: label,
        subtitle: t("screen.settings.sections.language.optionDescription", {
          language: label,
        }),
        value: option.locale,
      };
    }),
  ];
  const appVersion: string = getAppVersionInfo().displayVersion;

  // Action handlers
  const handleDnsServerSelect = async (server: string) => {
    try {
      await updateDnsServer(server);
      dnsServerSheet.hide();

      // Haptic feedback
      if (Platform.OS === "ios") {
        HapticFeedback.medium();
      }
    } catch (error) {
      reportSaveError("DNS server", error);
    }
  };

  const handleShareApp = async () => {
    try {
      await Share.share({
        message: t("screen.glassSettings.sections.about.shareMessage"),
        url: "https://github.com/mneves75/dnschat",
      });
    } catch (error) {
      devWarn("[GlassSettings] Share failed", error);
    }
  };

  const handleResetSettings = () => {
    appAlert(
      t("screen.glassSettings.alerts.resetTitle"),
      t("screen.glassSettings.alerts.resetMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("screen.glassSettings.alerts.resetConfirm"),
          style: "destructive",
          onPress: async () => {
            // Reset every persisted setting: the confirmation promises "all
            // settings", and leaving transports/locale/theme/accessibility
            // untouched made the success toast a lie.
            try {
              await resetSettings();
            } catch (error) {
              devWarn("[GlassSettings] Failed to reset settings", error);
              appAlert(
                t("common.errorTitle"),
                t("screen.glassSettings.alerts.clearCacheErrorMessage"),
              );
              return;
            }
            showSuccess(
              t("screen.glassSettings.alerts.resetTitle"),
              t("screen.settings.alerts.saveSuccessMessage"),
            );
          },
        },
      ],
    );
  };

  const handleResetOnboarding = () => {
    appAlert(
      t("screen.settings.alerts.onboardingTitle"),
      t("screen.settings.alerts.onboardingMessage"),
      [
        { text: t("screen.settings.alerts.onboardingCancel"), style: "cancel" },
        {
          text: t("screen.settings.alerts.onboardingConfirm"),
          style: "destructive",
          onPress: async () => {
            try {
              await resetOnboarding();
              showSuccess(
                t("screen.settings.alerts.onboardingResetTitle"),
                t("screen.settings.alerts.onboardingResetMessage"),
              );
            } catch (error) {
              reportSaveError("onboarding", error);
            }
          },
        },
      ],
    );
  };

  const [clearingData, setClearingData] = React.useState(false);
  // Success feedback surfaces as a non-blocking toast (HIG: Alerts are for
  // critical decisions, not success confirmations). The confirmation prompts
  // below stay as Alerts because they are destructive decisions.
  const [successToast, setSuccessToast] = React.useState<{
    title: string;
    message: string;
  } | null>(null);
  const showSuccess = (title: string, message: string) => {
    setSuccessToast({ title, message });
  };

  const handleToggleMockDNS = async (value: boolean) => {
    try {
      await updateEnableMockDNS(value);
    } catch (error) {
      reportSaveError("mock DNS", error);
    }
  };

  const handleSelectLocale = async (nextLocale: string | null) => {
    try {
      await updateLocale(nextLocale);
    } catch (error) {
      reportSaveError("locale", error);
    }
  };

  const handleToggleHaptics = async (value: boolean) => {
    await persistHapticsPreference(value, {
      loading,
      updateEnableHaptics,
      logLabel: "Glass enable haptics",
    });
  };

  const handleClearData = () => {
    appAlert(
      t("screen.glassSettings.alerts.clearCacheTitle"),
      t("screen.glassSettings.alerts.clearCacheMessage"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.clear"),
          style: "destructive",
          onPress: async () => {
            if (clearingData) return;
            setClearingData(true);
            try {
              await clearAllChats();
              await DNSLogService.clearLogs();
              showSuccess(
                t("screen.glassSettings.alerts.clearCacheSuccessTitle"),
                t("screen.glassSettings.alerts.clearCacheSuccessMessage"),
              );
            } catch (error) {
              devWarn("[GlassSettings] Failed to clear local data", error);
              appAlert(
                t("common.errorTitle"),
                t("screen.glassSettings.alerts.clearCacheErrorMessage"),
              );
            }
            // Always resync: chats may already be deleted even when a later
            // step threw, and a stale list lets the user open a chat that no
            // longer exists.
            await loadChats();
            setClearingData(false);
          },
        },
      ],
    );
  };

  return (
    <>
      <Form.List
        testID="settings-screen"
        navigationTitle={t("screen.settings.navigationTitle")}
      >
        <Animated.View style={animatedStyle}>
          {/* DNS Configuration Section */}
          <Form.Section
            title={t("screen.settings.sections.dnsConfig.title")}
            footer={t("screen.settings.sections.dnsConfig.description")}
          >
            <Form.Item
              testID="settings-dns-server"
              title={t("screen.settings.sections.dnsConfig.dnsServerLabel")}
              subtitle={currentDnsOption.label}
              rightContent={
                <Text
                  style={[styles.valueText, { color: palette.textSecondary }]}
                >
                  {dnsServer}
                </Text>
              }
              onPress={dnsServerSheet.show}
              showChevron
            />

            <SettingSwitch
              testID="settings-mock-dns"
              title={t("screen.glassSettings.sections.dnsConfig.mockTitle")}
              subtitle={t(
                "screen.glassSettings.sections.dnsConfig.mockSubtitle",
              )}
              value={enableMockDNS}
              onValueChange={handleToggleMockDNS}
            />
            <SettingSwitch
              testID="settings-haptics"
              title={t(
                "screen.settings.sections.appBehavior.enableHaptics.label",
              )}
              subtitle={t(
                "screen.settings.sections.appBehavior.enableHaptics.description",
              )}
              value={enableHaptics}
              onValueChange={handleToggleHaptics}
            />
          </Form.Section>

          <Form.Section
            title={t("screen.settings.sections.appearance.title")}
            footer={t("screen.settings.sections.appearance.description")}
          >
            <Form.Item
              testID="settings-theme"
              title={t("screen.settings.sections.appearance.themeLabel")}
              subtitle={themeTitle(themePreference)}
              onPress={themeSheet.show}
              accessibilityHint={t(
                "screen.settings.sections.appearance.themeHint",
              )}
              showChevron
            />
          </Form.Section>

          <Form.Section
            title={t("screen.settings.sections.language.title")}
            footer={t("screen.settings.sections.language.description")}
          >
            {localeOptions.map((option) => (
              <Form.Item
                key={option.key}
                testID={`language-option-${option.key}`}
                title={option.title}
                subtitle={option.subtitle}
                rightContent={
                  activeLocaleSelection === option.value && (
                    <CheckmarkIcon size={18} color={palette.userBubble} />
                  )
                }
                onPress={() => handleSelectLocale(option.value)}
                accessibilityState={{
                  selected: activeLocaleSelection === option.value,
                }}
                showChevron
              />
            ))}
          </Form.Section>

          <TransportTestSection />

          {/* App Information Section */}
          <Form.Section title={t("screen.glassSettings.sections.about.title")}>
            <Form.Item
              testID="settings-about-version"
              title={t("screen.glassSettings.sections.about.appVersionTitle")}
              subtitle={t(
                "screen.glassSettings.sections.about.appVersionSubtitle",
                { version: appVersion },
              )}
              rightContent={
                <LiquidGlassWrapper
                  variant="interactive"
                  shape="capsule"
                  style={[
                    styles.versionBadge,
                    { backgroundColor: palette.accentSurface },
                  ]}
                >
                  <Text
                    style={[styles.versionText, { color: palette.userBubble }]}
                  >
                    {t("screen.glassSettings.sections.about.latestBadge")}
                  </Text>
                </LiquidGlassWrapper>
              }
              onPress={aboutSheet.show}
            />

            <Form.Link
              testID="settings-github-link"
              title={t("screen.glassSettings.sections.about.githubTitle")}
              subtitle={t("screen.glassSettings.sections.about.githubSubtitle")}
              onPress={() =>
                openExternalLink("https://github.com/mneves75/dnschat")
              }
            />

            <Form.Item
              testID="settings-share-app"
              title={t("screen.glassSettings.sections.about.shareTitle")}
              subtitle={t("screen.glassSettings.sections.about.shareSubtitle")}
              onPress={handleShareApp}
              showChevron
            />
          </Form.Section>

          {/* Advanced Section */}
          <Form.Section
            title={t("screen.glassSettings.sections.advanced.title")}
            footer={t("screen.glassSettings.sections.advanced.footer")}
          >
            <Form.Item
              testID="settings-clear-data"
              title={t(
                "screen.glassSettings.sections.advanced.clearCacheTitle",
              )}
              subtitle={t(
                "screen.glassSettings.sections.advanced.clearCacheSubtitle",
              )}
              onPress={handleClearData}
              showChevron
            />

            <Form.Item
              testID="settings-reset-defaults"
              title={t("screen.glassSettings.sections.advanced.resetTitle")}
              subtitle={t(
                "screen.glassSettings.sections.advanced.resetSubtitle",
              )}
              onPress={handleResetSettings}
              showChevron
            />
          </Form.Section>

          {/* Support Section */}
          <Form.Section
            title={t("screen.glassSettings.sections.support.title")}
          >
            <Form.Item
              testID="settings-help"
              title={t("screen.glassSettings.sections.support.helpTitle")}
              subtitle={t("screen.glassSettings.sections.support.helpSubtitle")}
              onPress={supportSheet.show}
              showChevron
            />

            <Form.Item
              testID="settings-report-bug"
              title={t("screen.glassSettings.sections.support.bugTitle")}
              subtitle={t("screen.glassSettings.sections.support.bugSubtitle")}
              onPress={() => {
                openExternalLink("https://github.com/mneves75/dnschat/issues");
              }}
              showChevron
            />
          </Form.Section>

          {/* App tour reset */}
          <Form.Section
            title={t("screen.settings.sections.development.title")}
            footer={t(
              "screen.settings.sections.development.resetOnboardingSubtitle",
            )}
          >
            <Form.Item
              testID="settings-reset-onboarding"
              title={t(
                "screen.settings.sections.development.resetOnboardingTitle",
              )}
              subtitle={t(
                "screen.settings.sections.development.resetOnboardingSubtitle",
              )}
              onPress={handleResetOnboarding}
              showChevron
            />
          </Form.Section>
        </Animated.View>
      </Form.List>

      {/* DNS Service Selection Bottom Sheet */}
      <GlassBottomSheet
        visible={dnsServerSheet.visible}
        onClose={dnsServerSheet.hide}
        title={t("screen.glassSettings.dnsServerSheet.title")}
        subtitle={t("screen.glassSettings.dnsServerSheet.subtitle")}
        height={0.7}
      >
        <View style={styles.optionsContainer}>
          {dnsServerOptions.map((option) => (
            <SheetOption
              key={option.value}
              testID={`settings-dns-option-${option.value.replaceAll(".", "-")}`}
              title={option.label}
              description={option.description}
              accessibilityHint={option.description}
              selected={dnsServer === option.value}
              onPress={() => handleDnsServerSelect(option.value)}
            />
          ))}
        </View>
      </GlassBottomSheet>

      {/* Theme Selection Bottom Sheet */}
      <GlassBottomSheet
        visible={themeSheet.visible}
        onClose={themeSheet.hide}
        title={t("screen.settings.sections.appearance.sheetTitle")}
        subtitle={t("screen.settings.sections.appearance.sheetSubtitle")}
        height={0.55}
      >
        <View style={styles.optionsContainer}>
          {THEME_PREFERENCES.map((preference) => (
            <SheetOption
              key={preference}
              testID={`settings-theme-option-${preference}`}
              title={themeTitle(preference)}
              accessibilityHint={t(
                "screen.settings.sections.appearance.optionHint",
                { theme: themeTitle(preference) },
              )}
              selected={themePreference === preference}
              onPress={() => handleSelectTheme(preference)}
            />
          ))}
        </View>
      </GlassBottomSheet>

      {/* About Bottom Sheet */}
      <GlassBottomSheet
        visible={aboutSheet.visible}
        onClose={aboutSheet.hide}
        title={t("screen.glassSettings.aboutSheet.title")}
        subtitle={t("screen.glassSettings.aboutSheet.subtitle")}
        height={0.6}
      >
        <View style={styles.aboutContent}>
          <LiquidGlassWrapper
            variant="regular"
            shape="roundedRect"
            cornerRadius={12}
            style={[styles.aboutCard, { backgroundColor: palette.highlight }]}
          >
            <Text style={[styles.aboutText, { color: palette.textPrimary }]}>
              {t("screen.glassSettings.aboutSheet.overview")}
            </Text>
          </LiquidGlassWrapper>

          <View style={styles.aboutFeatures}>
            <Text style={[styles.featureTitle, { color: palette.textPrimary }]}>
              {t("screen.glassSettings.aboutSheet.featuresTitle")}
            </Text>
            {ABOUT_FEATURE_KEYS.map((featureKey) => (
              <Text
                key={featureKey}
                style={[styles.featureItem, { color: palette.textSecondary }]}
              >
                {`• ${t(
                  `screen.glassSettings.aboutSheet.features.${featureKey}` as const,
                )}`}
              </Text>
            ))}
          </View>
        </View>
      </GlassBottomSheet>

      {/* Support Action Sheet */}
      <GlassActionSheet
        visible={supportSheet.visible}
        onClose={supportSheet.hide}
        title={t("screen.glassSettings.supportSheet.title")}
        message={t("screen.glassSettings.supportSheet.message")}
        actions={[
          {
            title: t("screen.glassSettings.supportSheet.docs"),
            onPress: () => {
              openExternalLink(
                "https://github.com/mneves75/dnschat/blob/main/README.md",
              );
            },
          },
          {
            title: t("screen.glassSettings.supportSheet.community"),
            onPress: () => {
              openExternalLink(
                "https://github.com/mneves75/dnschat/discussions",
              );
            },
          },
          {
            title: t("screen.glassSettings.supportSheet.email"),
            onPress: () => {
              openExternalLink(
                "mailto:support@dnschat.app?subject=DNSChat%20Support",
              );
            },
          },
          {
            title: t("screen.glassSettings.supportSheet.cancel"),
            onPress: () => {},
            style: "cancel",
          },
        ]}
      />

      <Toast
        visible={Boolean(successToast)}
        variant="success"
        title={successToast?.title ?? ""}
        message={successToast?.message ?? ""}
        duration={3000}
        onDismiss={() => setSuccessToast(null)}
        testID="settings-success-toast"
      />
    </>
  );
}

// ==================================================================================
// STYLES
// ==================================================================================

const styles = StyleSheet.create({
  valueText: {
    fontSize: 15,
    fontWeight: "400",
  },
  versionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  versionText: {
    fontSize: 12,
    fontWeight: "600",
    // color applied inline via palette.userBubble (single accent lock)
  },
  optionsContainer: {
    paddingTop: 8,
  },
  option: {
    marginBottom: 8,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  optionContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  optionText: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: "500",
    letterSpacing: 0,
  },
  optionSubtitle: {
    fontSize: 13,
    fontWeight: "400",
    letterSpacing: 0,
    marginTop: 2,
  },
  aboutContent: {
    paddingTop: 16,
  },
  aboutCard: {
    padding: 16,
    marginBottom: 20,
  },
  aboutText: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "400",
  },
  aboutFeatures: {
    paddingHorizontal: 4,
  },
  featureTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 12,
  },
  featureItem: {
    fontSize: 15,
    marginBottom: 6,
    lineHeight: 20,
  },
});
