import React, { useEffect, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform, View } from "react-native";
import type { ViewProps } from "react-native";
import {
  GlassView,
  GlassContainer,
  isGlassEffectAPIAvailable as expoIsGlassEffectAPIAvailable,
  isLiquidGlassAvailable as expoIsLiquidGlassAvailable,
} from "expo-glass-effect";
import {
  getImessagePalette,
  getAndroidGlassFallback,
} from "../ui/theme/imessagePalette";
import { splitGlassStyles } from "./glass/glassStyleUtils";
import { useResolvedColorScheme } from "../ui/theme/resolvedColorScheme";

type GlassVariant = "regular" | "prominent" | "interactive";

type GlassShape = "capsule" | "circle" | "rect" | "roundedRect";

const MIN_IOS_GLASS_VERSION = 26;

type GlassAvailabilityReason =
  | "expo"
  | "expo-unavailable"
  | "ios-version-too-low"
  | "unsupported-platform";

interface GlassAvailability {
  available: boolean;
  reason: GlassAvailabilityReason;
  iosMajorVersion: number | null;
}

export interface LiquidGlassProps extends ViewProps {
  variant?: GlassVariant;
  shape?: GlassShape;
  cornerRadius?: number;
  tintColor?: string;
  isInteractive?: boolean;
  enableContainer?: boolean;
  containerSpacing?: number;
  children?: React.ReactNode;
}

const shapeRadius = (shape: GlassShape, explicit?: number) => {
  switch (shape) {
    case "capsule":
      return 24;
    case "circle":
      return 9999;
    case "rect":
      return 0;
    case "roundedRect":
      return explicit ?? 16;
    default:
      return explicit ?? 16;
  }
};

const ensureOpaqueColor = (color: string) => {
  const match = color
    .trim()
    .match(
      /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/i,
    );

  if (!match) {
    return color;
  }

  const r = match[1];
  const g = match[2];
  const b = match[3];
  if (!r || !g || !b) {
    return color;
  }

  return `rgb(${r.trim()}, ${g.trim()}, ${b.trim()})`;
};

const parseIosMajorVersion = (): number => {
  if (Platform.OS !== "ios") {
    return 0;
  }

  const version = Platform.Version;

  if (typeof version === "string") {
    const match = version.match(/^(\d+)/);
    const raw = match?.[1];
    if (raw) {
      const parsed = parseInt(raw, 10);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    return 0;
  }

  if (typeof version === "number") {
    return Math.floor(version);
  }

  return 0;
};

let cachedGlassAvailabilityKey: string | null = null;
let cachedGlassAvailability: GlassAvailability | null = null;

const computeGlassAvailability = (): GlassAvailability => {
  if (Platform.OS !== "ios") {
    return {
      available: false,
      reason: "unsupported-platform",
      iosMajorVersion: null,
    };
  }

  const key = `${Platform.OS}:${String(Platform.Version)}`;
  if (cachedGlassAvailability && cachedGlassAvailabilityKey === key) {
    return cachedGlassAvailability;
  }

  const iosMajorVersion = parseIosMajorVersion();
  let result: GlassAvailability;

  try {
    if (expoIsLiquidGlassAvailable() && expoIsGlassEffectAPIAvailable()) {
      result = {
        available: true,
        reason: "expo",
        iosMajorVersion,
      };
      cachedGlassAvailabilityKey = key;
      cachedGlassAvailability = result;
      return result;
    }
  } catch {
    // expoIsLiquidGlassAvailable should be safe, but guard just in case.
  }

  result = {
    available: false,
    reason:
      iosMajorVersion < MIN_IOS_GLASS_VERSION
        ? "ios-version-too-low"
        : "expo-unavailable",
    iosMajorVersion,
  };
  cachedGlassAvailabilityKey = key;
  cachedGlassAvailability = result;
  return result;
};

export const buildFallbackStyle = (
  variant: GlassVariant,
  isDark: boolean,
  shape: GlassShape,
  cornerRadius?: number,
  isInteractive?: boolean,
  options: { forceOpaque?: boolean } = {},
) => {
  const palette = getImessagePalette(isDark);
  // On Android, always use opaque colors since there's no glass blur effect
  // Semi-transparent colors without blur just look like gray boxes
  const forceOpaque = options.forceOpaque ?? Platform.OS === "android";
  const androidGlass = getAndroidGlassFallback(isDark);

  // Use solid colors on Android for better appearance without glass effects
  const getBackgroundColor = () => {
    if (Platform.OS === "android") {
      // Android: use solid background colors
      if (variant === "interactive" || variant === "prominent") {
        return androidGlass.accentSurface;
      }
      return palette.solid; // Solid surface (white or dark gray)
    }
    // iOS: use semi-transparent for potential glass effect fallback
    return variant === "interactive" || variant === "prominent"
      ? palette.accentSurface
      : palette.surface;
  };

  const getBorderColor = () => {
    if (Platform.OS === "android") {
      if (variant === "interactive" || variant === "prominent") {
        return androidGlass.accentBorder;
      }
      return androidGlass.border;
    }
    return variant === "interactive" || variant === "prominent"
      ? palette.accentBorder
      : palette.border;
  };

  const backgroundColor = getBackgroundColor();
  const borderColor = getBorderColor();
  const borderRadius = shapeRadius(shape, cornerRadius);

  const normalizeColor = (value: string) =>
    forceOpaque ? ensureOpaqueColor(value) : value;

  // Android-specific: use elevation instead of shadows
  if (Platform.OS === "android") {
    return {
      backgroundColor: normalizeColor(backgroundColor),
      borderRadius,
      borderWidth: 1,
      borderColor: normalizeColor(borderColor),
      overflow: "hidden" as const,
      elevation: isInteractive ? 4 : 2,
    };
  }

  if (Platform.OS === "web") {
    return {
      backgroundColor: normalizeColor(backgroundColor),
      borderRadius,
      borderWidth: 1,
      borderColor: normalizeColor(borderColor),
      overflow: "hidden" as const,
      boxShadow: isInteractive
        ? `0px 10px 24px rgba(10, 132, 255, ${isDark ? 0.35 : 0.25})`
        : `0px ${isDark ? 12 : 8}px 20px rgba(0, 0, 0, ${isDark ? 0.4 : 0.12})`,
    };
  }

  // iOS: use shadow properties
  return {
    backgroundColor: normalizeColor(backgroundColor),
    borderRadius,
    borderWidth: 1,
    borderColor: normalizeColor(borderColor),
    overflow: "hidden" as const,
    ...(isInteractive
      ? {
          shadowColor: "#0A84FF",
          shadowOpacity: isDark ? 0.35 : 0.25,
          shadowRadius: 24,
          shadowOffset: { width: 0, height: 10 },
        }
      : {
          shadowColor: "#111827",
          shadowOpacity: isDark ? 0.4 : 0.12,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: isDark ? 12 : 8 },
        }),
  };
};

/**
 * Shared Reduce Transparency store.
 *
 * Every wrapper instance used to query AccessibilityInfo and register its own
 * `reduceTransparencyChanged` listener; a screen with seven glass surfaces paid
 * for seven native round trips and seven listeners. One module-level cache with
 * a single native listener now serves every consumer through
 * `useSyncExternalStore`. The snapshot is a plain boolean, so it stays
 * referentially stable between renders.
 *
 * Initial value semantics are unchanged: iOS starts conservative (`true`, no
 * glass) and is corrected once the native value resolves.
 */
let reduceTransparencyValue = Platform.OS === "ios";
let reduceTransparencyResolved: Promise<void> = Promise.resolve();
let nativeReduceTransparencySubscription: { remove: () => void } | null = null;
const reduceTransparencyListeners = new Set<() => void>();

const applyReduceTransparency = (value: boolean) => {
  const next = Boolean(value);
  if (next === reduceTransparencyValue) return;
  reduceTransparencyValue = next;
  reduceTransparencyListeners.forEach((listener) => listener());
};

const getReduceTransparencySnapshot = () => reduceTransparencyValue;

const subscribeReduceTransparency = (onStoreChange: () => void) => {
  reduceTransparencyListeners.add(onStoreChange);

  if (reduceTransparencyListeners.size === 1 && Platform.OS === "ios") {
    nativeReduceTransparencySubscription = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      applyReduceTransparency,
    );
    reduceTransparencyResolved =
      AccessibilityInfo.isReduceTransparencyEnabled().then(
        applyReduceTransparency,
        () => undefined,
      );
  }

  return () => {
    reduceTransparencyListeners.delete(onStoreChange);
    if (reduceTransparencyListeners.size === 0) {
      nativeReduceTransparencySubscription?.remove();
      nativeReduceTransparencySubscription = null;
    }
  };
};

const useReduceTransparency = () =>
  useSyncExternalStore(
    subscribeReduceTransparency,
    getReduceTransparencySnapshot,
    getReduceTransparencySnapshot,
  );

const tintForVariant = (
  variant: GlassVariant,
  isDark: boolean,
  override?: string,
) => {
  if (override) return override;
  const palette = getImessagePalette(isDark);
  if (variant === "interactive" || variant === "prominent") {
    return palette.accentTint;
  }
  return palette.tint;
};

export const LiquidGlassWrapper: React.FC<LiquidGlassProps> = ({
  variant = "regular",
  shape = "roundedRect",
  cornerRadius,
  tintColor,
  isInteractive = false,
  enableContainer = false,
  containerSpacing = 12,
  style,
  children,
  ...rest
}) => {
  const colorScheme = useResolvedColorScheme();
  const isDark = colorScheme === "dark";
  const reduceTransparency = useReduceTransparency();

  const glassKey = isInteractive ? "interactive" : "static";
  const radius = shapeRadius(shape, cornerRadius);

  const baseContainerStyle = { borderRadius: radius };
  const canRenderGlass = computeGlassAvailability().available;

  if (!canRenderGlass) {
    const fallbackStyle = buildFallbackStyle(
      variant,
      isDark,
      shape,
      cornerRadius,
      isInteractive,
      { forceOpaque: reduceTransparency },
    );
    return (
      <View style={[baseContainerStyle, fallbackStyle, style]} {...rest}>
        {children}
      </View>
    );
  }

  const tint = tintForVariant(variant, isDark, tintColor);
  const fallbackStyle = reduceTransparency
    ? buildFallbackStyle(variant, isDark, shape, cornerRadius, isInteractive, {
        forceOpaque: true,
      })
    : undefined;

  const { containerStyle, glassStyle } = splitGlassStyles(style);
  const containerStyles = [baseContainerStyle, fallbackStyle, containerStyle];
  const glassStyles = [baseContainerStyle, glassStyle];

  const glassContent = (
    <GlassView
      glassEffectStyle={reduceTransparency ? "none" : "regular"}
      isInteractive={isInteractive}
      tintColor={tint}
      style={glassStyles}
      {...rest}
      key={glassKey}
    >
      {children}
    </GlassView>
  );

  if (enableContainer) {
    return (
      <View style={containerStyles}>
        <GlassContainer spacing={containerSpacing} style={glassStyles}>
          {glassContent}
        </GlassContainer>
      </View>
    );
  }

  return <View style={containerStyles}>{glassContent}</View>;
};

export const useLiquidGlassCapabilities = () => {
  // Subscribes first, so the shared store's native query is already in flight
  // when the effect below waits on it.
  const reduceTransparency = useReduceTransparency();
  const [availability, setAvailability] = useState<GlassAvailability>(() =>
    computeGlassAvailability(),
  );
  const [loading, setLoading] = useState(Platform.OS === "ios");

  // Effect: settle glass capability once the shared accessibility value resolves.
  useEffect(() => {
    if (Platform.OS !== "ios") {
      // Non-iOS state is already fully determined by the useState initializers
      // (computeGlassAvailability() returns the identical unsupported-platform
      // object and `loading` starts false), so no synchronous state write is
      // needed here — which also keeps the effect React Compiler-clean.
      return;
    }

    let cancelled = false;

    void reduceTransparencyResolved.then(() => {
      if (cancelled) return;
      setAvailability(computeGlassAvailability());
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const supports = availability.available && !reduceTransparency;

  return {
    available: supports,
    loading,
    isSupported: Platform.OS === "ios" && supports,
    supportsLiquidGlass: supports,
    capabilitySource: availability.reason,
    iosMajorVersion: availability.iosMajorVersion,
    reduceTransparencyEnabled: reduceTransparency,
  };
};

export { expoIsLiquidGlassAvailable as isLiquidGlassAvailable };

export default LiquidGlassWrapper;
