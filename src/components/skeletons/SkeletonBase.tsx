/**
 * Skeleton building blocks driven by one shared shimmer clock.
 * Respects the reduce-motion setting.
 */

import React, { createContext, use, useEffect } from "react";
import { Text, View, StyleSheet } from "react-native";
import type { TextStyle, ViewStyle } from "react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  Easing,
} from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import { useMotionReduction } from "../../context/AccessibilityContext";
import { shimmerDuration } from "../../utils/animations";

const MIN_OPACITY = 0.3;
const MAX_OPACITY = 0.7;
const STILL_OPACITY = 0.5;

const ShimmerOpacityContext = createContext<SharedValue<number> | null>(null);

/** One opacity value drives every descendant block, instead of a loop each. */
export function SkeletonShimmerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { shouldReduceMotion } = useMotionReduction();
  const opacity = useSharedValue(
    shouldReduceMotion ? STILL_OPACITY : MIN_OPACITY,
  );

  useEffect(() => {
    if (shouldReduceMotion) {
      opacity.set(STILL_OPACITY);
      return;
    }
    opacity.set(MIN_OPACITY);
    // Reversing keeps the pulse continuous; restarting each cycle snapped the
    // blocks from their brightest to their dimmest frame.
    opacity.set(
      withRepeat(
        withTiming(MAX_OPACITY, {
          duration: shimmerDuration / 2,
          easing: Easing.inOut(Easing.quad),
        }),
        -1,
        true,
      ),
    );
  }, [shouldReduceMotion, opacity]);

  return (
    <ShimmerOpacityContext value={opacity}>{children}</ShimmerOpacityContext>
  );
}

interface SkeletonBoxProps {
  width: number | `${number}%`;
  height: number | `${number}%`;
  borderRadius?: number;
  style?: ViewStyle;
}

export function SkeletonBox({
  width,
  height,
  borderRadius = 4,
  style,
}: SkeletonBoxProps) {
  const palette = useImessagePalette();
  const opacity = use(ShimmerOpacityContext);
  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: opacity?.get() ?? STILL_OPACITY,
  }));

  return (
    <Animated.View
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: palette.isDark
            ? "rgba(255, 255, 255, 0.2)"
            : "rgba(0, 0, 0, 0.1)",
        },
        shimmerStyle,
        style,
      ]}
    />
  );
}

/**
 * Stands in for one line of text. A hidden character in the real text style
 * gives it that line's height on every platform and at every text size.
 */
export function SkeletonLine({
  width,
  textStyle,
  style,
}: {
  width: SkeletonBoxProps["width"];
  textStyle: TextStyle;
  style?: ViewStyle;
}) {
  return (
    <View style={[{ width }, style]}>
      <Text style={[textStyle, styles.hiddenText]}> </Text>
      <SkeletonBox width="100%" height="64%" style={styles.bar} />
    </View>
  );
}

/**
 * Placeholder rows for a grouped list. Rows reuse the real row's padding and
 * separator so content replaces them in place.
 */
export function SkeletonRows({
  count,
  testID,
  children,
}: {
  count: number;
  testID: string;
  children: React.ReactNode;
}) {
  const palette = useImessagePalette();

  return (
    <SkeletonShimmerProvider>
      <View
        testID={testID}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: count }, (_, index) => (
          <View
            key={index}
            style={[
              styles.row,
              {
                borderBottomColor: palette.separator,
                borderBottomWidth:
                  index < count - 1 ? StyleSheet.hairlineWidth : 0,
              },
            ]}
          >
            {children}
          </View>
        ))}
      </View>
    </SkeletonShimmerProvider>
  );
}

const styles = StyleSheet.create({
  hiddenText: {
    opacity: 0,
  },
  bar: {
    position: "absolute",
    top: "18%",
  },
  row: {
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
  },
});
