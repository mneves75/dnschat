import { resolveLocale } from "../i18n/translations";
import type { SupportedLocale } from "../i18n/translations";
// Import from the lightweight validation module, NOT dnsService: dnsService
// require()'s react-native-udp / react-native-tcp-socket at module load, which
// settings storage must not drag in.
import { validateDNSServer } from "../services/dnsServerValidation";
import { getDefaultServer } from "../../modules/dns-native/constants";

export { SUPPORTED_LOCALE_OPTIONS, resolveLocale } from "../i18n/translations";
export type { SupportedLocaleOption } from "../i18n/translations";

export interface AccessibilityConfig {
  fontSize: "small" | "medium" | "large" | "extra-large";
  highContrast: boolean;
  reduceMotion: boolean;
  screenReader: boolean;
}

export type ThemePreference = "system" | "light" | "dark";

export const THEME_PREFERENCE_VALUES: readonly ThemePreference[] = [
  "system",
  "light",
  "dark",
];

export function normalizeThemePreference(value: unknown): ThemePreference {
  if (typeof value !== "string") return "system";
  return (THEME_PREFERENCE_VALUES as readonly string[]).includes(value)
    ? (value as ThemePreference)
    : "system";
}

export interface PersistedSettings {
  version: number;
  dnsServer: string;
  enableMockDNS: boolean;
  enableHaptics: boolean;
  preferredLocale: string | null;
  themePreference: ThemePreference;
  accessibility: AccessibilityConfig;
}

export interface LegacySettingsV1 {
  dnsServer?: string;
  enableMockDNS?: boolean;
}

// Single source of truth for the default server is the DNS server registry in
// modules/dns-native/constants.ts (was previously hardcoded here as well).
export const DEFAULT_DNS_SERVER = getDefaultServer().host;
export const SETTINGS_STORAGE_KEY = "@chat_dns_settings";
export const SETTINGS_VERSION = 5;

/**
 * Migrate DNS server from ch.at (offline) to llm.pieter.com
 * This handles users who had ch.at saved before the server went offline.
 */
function migrateOfflineServer(server: string): string {
  // ch.at is offline - migrate to llm.pieter.com
  if (server.toLowerCase().trim() === "ch.at") {
    return DEFAULT_DNS_SERVER;
  }
  return server;
}

export const DEFAULT_SETTINGS: PersistedSettings = {
  version: SETTINGS_VERSION,
  dnsServer: DEFAULT_DNS_SERVER,
  enableMockDNS: false,
  enableHaptics: true,
  preferredLocale: null,
  themePreference: "system",
  accessibility: {
    fontSize: "medium",
    highContrast: false,
    reduceMotion: false,
    screenReader: false,
  },
};

function normalizePersistedDnsServer(
  candidate: unknown,
  applyOfflineMigration: boolean = false,
): string {
  const cleaned = sanitizeDnsServer(
    typeof candidate === "string" ? candidate : undefined,
  );
  try {
    const validated = validateDNSServer(cleaned);
    // Apply offline server migration if requested (v3 → v4)
    return applyOfflineMigration ? migrateOfflineServer(validated) : validated;
  } catch {
    return DEFAULT_DNS_SERVER;
  }
}

export function sanitizeDnsServer(server: string | undefined): string {
  const cleaned = (server ?? DEFAULT_DNS_SERVER).trim();
  return cleaned.length === 0 ? DEFAULT_DNS_SERVER : cleaned;
}

export function normalizePreferredLocale(
  value: unknown,
): SupportedLocale | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return resolveLocale(trimmed);
}

const FONT_SIZE_VALUES: readonly AccessibilityConfig["fontSize"][] = [
  "small",
  "medium",
  "large",
  "extra-large",
];

function normalizeFontSize(value: unknown): AccessibilityConfig["fontSize"] {
  if (typeof value !== "string") return "medium";
  return (FONT_SIZE_VALUES as readonly string[]).includes(value)
    ? (value as AccessibilityConfig["fontSize"])
    : "medium";
}

// Older payloads may carry allowExperimentalTransports from a removed toggle. It
// is dropped: a stored false pinned the install to native-only DNS with no way
// back, and every send now uses the full native -> UDP -> TCP chain.
export function migrateSettings(raw: unknown): PersistedSettings {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_SETTINGS,
      accessibility: { ...DEFAULT_SETTINGS.accessibility },
    };
  }

  const candidate = raw as Partial<PersistedSettings> &
    LegacySettingsV1 & {
      version?: number;
      preferDnsOverHttps?: boolean;
      dnsMethodPreference?: string;
    };

  const accessibilitySource =
    candidate.accessibility &&
    typeof candidate.accessibility === "object" &&
    !Array.isArray(candidate.accessibility)
      ? candidate.accessibility
      : DEFAULT_SETTINGS.accessibility;
  const resolvedAccessibility: AccessibilityConfig = {
    fontSize: normalizeFontSize(accessibilitySource.fontSize),
    highContrast: Boolean(accessibilitySource.highContrast),
    reduceMotion: Boolean(accessibilitySource.reduceMotion),
    screenReader: Boolean(accessibilitySource.screenReader),
  };

  const resolvedThemePreference = normalizeThemePreference(
    (candidate as { themePreference?: unknown }).themePreference,
  );

  // Version 2 or earlier → Version 5: Remove HTTPS options, enable fallbacks, migrate offline servers
  if (typeof candidate.version === "number" && candidate.version < 3) {
    return {
      version: SETTINGS_VERSION,
      dnsServer: normalizePersistedDnsServer(candidate.dnsServer, true), // Apply offline migration
      enableMockDNS: Boolean(candidate.enableMockDNS),
      enableHaptics:
        typeof candidate.enableHaptics === "boolean"
          ? candidate.enableHaptics
          : true,
      preferredLocale:
        candidate.preferredLocale === undefined
          ? null
          : normalizePreferredLocale(candidate.preferredLocale),
      themePreference: resolvedThemePreference,
      accessibility: resolvedAccessibility,
    };
  }

  // Version 3 → Version 5: Migrate ch.at (offline) to llm.pieter.com
  if (typeof candidate.version === "number" && candidate.version === 3) {
    return {
      version: SETTINGS_VERSION,
      dnsServer: normalizePersistedDnsServer(candidate.dnsServer, true), // Apply offline migration
      enableMockDNS: Boolean(candidate.enableMockDNS),
      enableHaptics:
        typeof candidate.enableHaptics === "boolean"
          ? candidate.enableHaptics
          : true,
      preferredLocale:
        candidate.preferredLocale === undefined
          ? null
          : normalizePreferredLocale(candidate.preferredLocale),
      themePreference: resolvedThemePreference,
      accessibility: resolvedAccessibility,
    };
  }

  // Version 4+: No DNS migration needed; backfill themePreference (default 'system')
  if (typeof candidate.version === "number") {
    return {
      version: SETTINGS_VERSION,
      dnsServer: normalizePersistedDnsServer(candidate.dnsServer, false),
      enableMockDNS: Boolean(candidate.enableMockDNS),
      enableHaptics:
        typeof candidate.enableHaptics === "boolean"
          ? candidate.enableHaptics
          : true,
      preferredLocale:
        candidate.preferredLocale === undefined
          ? null
          : normalizePreferredLocale(candidate.preferredLocale),
      themePreference: resolvedThemePreference,
      accessibility: resolvedAccessibility,
    };
  }

  // Legacy v1 (no version field) → Version 5
  const legacy = candidate as LegacySettingsV1;
  return {
    version: SETTINGS_VERSION,
    dnsServer: normalizePersistedDnsServer(legacy.dnsServer, true), // Apply offline migration
    enableMockDNS: Boolean(legacy.enableMockDNS),
    enableHaptics: true,
    preferredLocale: null,
    themePreference: "system",
    accessibility: { ...DEFAULT_SETTINGS.accessibility },
  };
}

export function areAccessibilityConfigsEqual(
  left: AccessibilityConfig | null | undefined,
  right: AccessibilityConfig | null | undefined,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.fontSize === right.fontSize &&
    left.highContrast === right.highContrast &&
    left.reduceMotion === right.reduceMotion &&
    left.screenReader === right.screenReader
  );
}

export type { SupportedLocale };
