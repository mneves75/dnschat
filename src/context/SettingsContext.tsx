import React, { createContext, use, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Localization from "expo-localization";

import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  SETTINGS_VERSION,
  SUPPORTED_LOCALE_OPTIONS,
  migrateSettings,
  sanitizeDnsServer,
  resolveLocale,
  normalizePreferredLocale,
  normalizeThemePreference,
  areAccessibilityConfigsEqual,
} from "./settingsStorage";
import type {
  PersistedSettings,
  SupportedLocale,
  SupportedLocaleOption,
  ThemePreference,
} from "./settingsStorage";
import type { AccessibilityConfig } from "./AccessibilityContext";
import { validateDNSServer } from "../services/dnsServerValidation";
import { devWarn } from "../utils/devLog";

interface SettingsContextValue {
  dnsServer: string;
  updateDnsServer: (server: string) => Promise<void>;
  enableMockDNS: boolean;
  updateEnableMockDNS: (enable: boolean) => Promise<void>;
  applyRecommendedNetworkSettings: () => Promise<void>;
  enableHaptics: boolean;
  updateEnableHaptics: (enable: boolean) => Promise<void>;
  locale: SupportedLocale;
  systemLocale: SupportedLocale;
  preferredLocale: string | null;
  availableLocales: SupportedLocaleOption[];
  updateLocale: (locale: string | null) => Promise<void>;
  themePreference: ThemePreference;
  updateThemePreference: (preference: ThemePreference) => Promise<void>;
  accessibility: AccessibilityConfig;
  updateAccessibility: (config: AccessibilityConfig) => Promise<void>;
  resetSettings: () => Promise<void>;
  loading: boolean;
}

export const SettingsContext = createContext<SettingsContextValue | undefined>(
  undefined,
);
const LocaleContext = createContext<SupportedLocale | undefined>(undefined);
const INITIAL_PERSIST_QUEUE = Promise.resolve();

export function SettingsProvider({ children }: { children: ReactNode }) {
  const contextValue = useSettingsContextValue();
  return (
    <LocaleContext value={contextValue.locale}>
      <SettingsContext value={contextValue}>{children}</SettingsContext>
    </LocaleContext>
  );
}

function useSettingsContextValue(): SettingsContextValue {
  // Localization.getLocales() is a synchronous native call — keep it inside the
  // useState initializer so it runs once, not on every provider render.
  const [systemLocale] = useState<SupportedLocale>(() => {
    const localizationLocales = Localization.getLocales();
    return resolveLocale(
      localizationLocales[0]?.languageTag ??
        localizationLocales[0]?.languageCode,
    );
  });
  const [settings, setSettings] = useState<PersistedSettings>(
    () => DEFAULT_SETTINGS,
  );
  const [loading, setLoading] = useState(true);
  const settingsRef = useRef<PersistedSettings>(DEFAULT_SETTINGS);
  const persistQueueRef = useRef<Promise<void>>(INITIAL_PERSIST_QUEUE);

  // Effect: load persisted settings on mount and migrate if needed.
  useEffect(() => {
    let isMounted = true;

    const loadSettings = () => {
      persistQueueRef.current = persistQueueRef.current.then(async () => {
        try {
          const settingsJson = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
          if (!settingsJson) {
            const next = { ...DEFAULT_SETTINGS };
            settingsRef.current = next;
            if (isMounted) {
              setSettings(next);
              setLoading(false);
            }
            return;
          }

          const parsed = JSON.parse(settingsJson) as unknown;
          const migrated = migrateSettings(parsed);

          // Migration occurred - persist cleaned settings to remove legacy fields.
          const originalVersion = (parsed as { version?: number })?.version;
          if (originalVersion !== SETTINGS_VERSION) {
            await AsyncStorage.setItem(
              SETTINGS_STORAGE_KEY,
              JSON.stringify(migrated),
            );
          }

          settingsRef.current = migrated;
          if (isMounted) {
            setSettings(migrated);
          }
        } catch (error) {
          devWarn("[SettingsContext] Error loading settings", error);
          const next = { ...DEFAULT_SETTINGS };
          settingsRef.current = next;
          if (isMounted) {
            setSettings(next);
          }
        }
        // Replaces `finally`; the catch handles errors without rethrowing.
        if (isMounted) {
          setLoading(false);
        }
      });
    };

    loadSettings();

    return () => {
      isMounted = false;
    };
  }, []);

  // Writes run one at a time; an updater that returns its input writes nothing.
  const persistSettings = async (
    updater: (previous: PersistedSettings) => PersistedSettings,
  ): Promise<void> => {
    const run = persistQueueRef.current.then(async () => {
      const next = updater(settingsRef.current);
      if (next === settingsRef.current) {
        return;
      }

      await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      settingsRef.current = next;
      setSettings(next);
    });

    persistQueueRef.current = run.catch(() => {});

    try {
      await run;
    } catch (error) {
      devWarn("[SettingsContext] Error saving settings", error);
      throw error;
    }
  };

  const updateDnsServer = async (server: string) => {
    const dnsServer = validateDNSServer(sanitizeDnsServer(server));
    await persistSettings((current) =>
      current.dnsServer === dnsServer ? current : { ...current, dnsServer },
    );
  };

  const updateEnableMockDNS = (enableMockDNS: boolean) =>
    persistSettings((current) =>
      current.enableMockDNS === enableMockDNS
        ? current
        : { ...current, enableMockDNS },
    );

  const applyRecommendedNetworkSettings = () =>
    persistSettings((current) =>
      current.dnsServer === DEFAULT_SETTINGS.dnsServer && !current.enableMockDNS
        ? current
        : {
            ...current,
            dnsServer: DEFAULT_SETTINGS.dnsServer,
            enableMockDNS: false,
          },
    );

  const updateEnableHaptics = (enableHaptics: boolean) =>
    persistSettings((current) =>
      current.enableHaptics === enableHaptics
        ? current
        : { ...current, enableHaptics },
    );

  const updateLocale = (locale: string | null) => {
    const preferredLocale = normalizePreferredLocale(locale);
    return persistSettings((current) =>
      current.preferredLocale === preferredLocale
        ? current
        : { ...current, preferredLocale },
    );
  };

  const updateThemePreference = (preference: ThemePreference) => {
    const themePreference = normalizeThemePreference(preference);
    return persistSettings((current) =>
      current.themePreference === themePreference
        ? current
        : { ...current, themePreference },
    );
  };

  const updateAccessibility = (accessibility: AccessibilityConfig) =>
    persistSettings((current) =>
      areAccessibilityConfigsEqual(current.accessibility, accessibility)
        ? current
        : { ...current, accessibility },
    );

  const resetSettings = () =>
    persistSettings(() => ({
      ...DEFAULT_SETTINGS,
      accessibility: { ...DEFAULT_SETTINGS.accessibility },
    }));

  const activeLocale = resolveLocale(settings.preferredLocale ?? systemLocale);

  const contextValue: SettingsContextValue = {
    dnsServer: settings.dnsServer,
    updateDnsServer,
    enableMockDNS: settings.enableMockDNS,
    updateEnableMockDNS,
    applyRecommendedNetworkSettings,
    enableHaptics: settings.enableHaptics,
    updateEnableHaptics,
    locale: activeLocale,
    systemLocale,
    preferredLocale: settings.preferredLocale,
    availableLocales: SUPPORTED_LOCALE_OPTIONS,
    updateLocale,
    themePreference: settings.themePreference,
    updateThemePreference,
    accessibility: settings.accessibility,
    updateAccessibility,
    resetSettings,
    loading,
  };

  return contextValue;
}

export function useSettings() {
  const context = use(SettingsContext);
  if (context === undefined) {
    throw new Error("useSettings must be used within a SettingsProvider");
  }
  return context;
}

export function useLocale() {
  const context = use(LocaleContext);
  if (context === undefined) {
    throw new Error("useLocale must be used within a SettingsProvider");
  }
  return context;
}

export type {
  PersistedSettings as SettingsStorageSnapshot,
  SupportedLocale,
  SupportedLocaleOption,
  ThemePreference,
} from "./settingsStorage";
