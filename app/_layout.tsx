import {
  Stack,
  useRootNavigationState,
  useRouter,
  useSegments,
} from "expo-router";
import { ThemeProvider } from "expo-router/react-navigation";
import * as SplashScreen from "expo-splash-screen";
import * as React from "react";
import { Appearance, Platform, StatusBar } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { HapticsConfigurator } from "../src/components/HapticsConfigurator";
import { AccessibilityProvider } from "../src/context/AccessibilityContext";
import { ChatProvider } from "../src/context/ChatContext";
import {
  OnboardingProvider,
  useOnboarding,
} from "../src/context/OnboardingContext";
import { SettingsProvider, useSettings } from "../src/context/SettingsContext";
import { I18nProvider } from "../src/i18n";
import { DNSLogService } from "../src/services/dnsLogService";
import { useImessagePalette } from "../src/ui/theme/imessagePalette";
import { createNavigationTheme } from "../src/ui/theme/navigationTheme";
import { useResolvedColorScheme } from "../src/ui/theme/resolvedColorScheme";
import { AndroidStartupDiagnostics } from "../src/utils/androidStartupDiagnostics";

// Anchors the root stack so a cold deep link (dnschat://chat/<id>) still builds
// a back stack behind the target screen instead of stranding the user there.
export const unstable_settings = { anchor: "(tabs)" };

SplashScreen.preventAutoHideAsync().catch(() => {});

function RootLayoutContent() {
  const { hasCompletedOnboarding, loading } = useOnboarding();
  const { themePreference } = useSettings();
  const { dismissTo, replace } = useRouter();
  const segments = useSegments();
  const rootNavigationState = useRootNavigationState();

  // Apply user theme preference globally via Appearance.setColorScheme so
  // native system controls observe the override. RN uses 'unspecified' to
  // defer to the OS; app visuals resolve the preference through the theme hook.
  React.useEffect(() => {
    if (typeof Appearance.setColorScheme !== "function") {
      return;
    }

    Appearance.setColorScheme(
      themePreference === "system" ? "unspecified" : themePreference,
    );
  }, [themePreference]);

  const colorScheme = useResolvedColorScheme();
  const isDark = colorScheme === "dark";
  const insets = useSafeAreaInsets();
  const palette = useImessagePalette();
  const navigationTheme = createNavigationTheme(palette, isDark);
  const [hasSettledInitialRoute, setHasSettledInitialRoute] =
    React.useState(false);
  const routeMatchesExpectation =
    (!hasCompletedOnboarding && segments[0] === "onboarding") ||
    (hasCompletedOnboarding && segments[0] !== "onboarding");

  // Effect: keep the splash screen visible until the initial onboarding route is settled.
  // DNS log initialization deliberately does NOT gate the splash: it decrypts the
  // entire log store (AES-GCM in JS) and nothing on the first screen depends on it.
  React.useEffect(() => {
    if (
      !hasSettledInitialRoute &&
      !loading &&
      rootNavigationState?.key &&
      routeMatchesExpectation
    ) {
      setHasSettledInitialRoute(true);
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [
    hasSettledInitialRoute,
    loading,
    rootNavigationState?.key,
    routeMatchesExpectation,
  ]);

  // Effect: enforce onboarding flow based on completion state.
  React.useEffect(() => {
    if (!rootNavigationState?.key || loading) {
      return;
    }

    const inOnboarding = segments[0] === "onboarding";

    if (!hasCompletedOnboarding && !inOnboarding) {
      replace("/onboarding");
      return;
    }

    // Returns to the tabs already in the stack, if any, instead of adding a copy.
    if (hasCompletedOnboarding && inOnboarding) {
      dismissTo("/(tabs)");
    }
  }, [
    hasCompletedOnboarding,
    loading,
    rootNavigationState?.key,
    dismissTo,
    replace,
    segments,
  ]);

  // Effect: initialize DNS log storage once on mount (off the splash critical path).
  React.useEffect(() => {
    DNSLogService.initialize().catch(() => {
      // Non-fatal: logs viewer will still function in-memory
    });
  }, []);

  // Effect: run Android startup diagnostics in dev mode on mount.
  React.useEffect(() => {
    if (__DEV__ && Platform.OS === "android") {
      AndroidStartupDiagnostics.runDiagnostics()
        .then(() => {
          AndroidStartupDiagnostics.printSummary();
        })
        .catch((error) => {
          AndroidStartupDiagnostics.error(
            "Failed to run diagnostics",
            String(error),
          );
        });
    }
  }, []);

  const stack = (
    <Stack
      screenOptions={{
        headerBackButtonDisplayMode: "minimal",
        headerBackTitle: "",
        headerStyle: { backgroundColor: palette.backgroundSecondary },
        headerTintColor: palette.textPrimary,
        headerTitleStyle: { color: palette.textPrimary },
        headerShadowVisible: false,
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      {/* Android draws edge to edge and the tabs have no header, so their content
          starts below the status bar here. iOS insets the scroll views itself. */}
      <Stack.Screen
        name="(tabs)"
        options={{
          headerShown: false,
          title: "",
          contentStyle: {
            backgroundColor: palette.background,
            paddingTop: Platform.OS === "android" ? insets.top : 0,
          },
        }}
      />
      <Stack.Screen
        name="onboarding"
        options={{ headerShown: false, title: "" }}
      />
      <Stack.Screen
        name="chat/[threadId]"
        options={{ headerBackTitle: "", title: "" }}
      />
      {/* stackPresentation is a mount-time native prop: setting it from inside
          the route body runs a layout effect after the screen is already
          pushed, so it must be declared here. */}
      <Stack.Screen
        name="(modals)/settings"
        options={{ presentation: "modal" }}
      />
      <Stack.Screen name="dev/logs" />
      <Stack.Screen name="+not-found" />
    </Stack>
  );

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
      {stack}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ErrorBoundary>
          <SettingsProvider>
            <AccessibilityProvider>
              <I18nProvider>
                <OnboardingProvider>
                  <ChatProvider>
                    <HapticsConfigurator />
                    <RootLayoutContent />
                  </ChatProvider>
                </OnboardingProvider>
              </I18nProvider>
            </AccessibilityProvider>
          </SettingsProvider>
        </ErrorBoundary>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
