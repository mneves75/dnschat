import { Platform } from "react-native";
import {
  applyDynamicType,
  getTypographyForPlatform,
} from "../theme/liquidGlassTypography";
import type { TypographyScale } from "../theme/liquidGlassTypography";
import { useFontSize } from "../../context/AccessibilityContext";

const typographyCache = new Map<string, TypographyScale>();

/**
 * useTypography Hook
 * Returns platform-appropriate typography system
 *
 * Usage:
 * ```typescript
 * const typography = useTypography();
 * <Text style={typography.body}>Hello</Text>
 * ```
 *
 * Returns:
 * - iOS: LiquidGlassType (SF Pro scales)
 * - Android: Material3Type (Roboto scales)
 */
export const useTypography = (): TypographyScale => {
  const { scale } = useFontSize();
  const baseTypography = getTypographyForPlatform();
  if (scale === 1) {
    return baseTypography;
  }

  const cacheKey = `${Platform.OS}:${scale}`;
  const cached = typographyCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const computed = Object.fromEntries(
    Object.entries(baseTypography).map(([key, style]) => [
      key,
      applyDynamicType(style, scale),
    ]),
  ) as TypographyScale;
  typographyCache.set(cacheKey, computed);
  return computed;
};
