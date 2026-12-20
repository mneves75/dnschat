import React, { useEffect } from "react";
import { View, Text, StyleSheet } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useOnboarding } from "../../context/OnboardingContext";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import { useTypography } from "../../ui/hooks/useTypography";
import { LiquidGlassSpacing } from "../../ui/theme/liquidGlassSpacing";
import { useTranslation } from "../../i18n";
import { useMotionReduction } from "../../context/AccessibilityContext";

export function OnboardingProgress() {
  const palette = useImessagePalette();
  const typography = useTypography();
  const { currentStep, steps } = useOnboarding();
  const { t } = useTranslation();
  const { shouldReduceMotion } = useMotionReduction();

  const progress = (currentStep + 1) / steps.length;
  const animatedProgress = useSharedValue(shouldReduceMotion ? progress : 0);

  // Effect: animate progress scaleX on the UI thread when step changes.
  useEffect(() => {
    if (shouldReduceMotion) {
      animatedProgress.set(progress);
      return;
    }

    animatedProgress.set(withTiming(progress, { duration: 300 }));
  }, [animatedProgress, progress, shouldReduceMotion]);

  const progressBarStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: animatedProgress.get() }],
  }));

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text
          style={[
            typography.footnote,
            styles.stepText,
            { color: palette.textSecondary },
          ]}
        >
          {t("screen.onboarding.navigation.stepCounter", {
            current: currentStep + 1,
            total: steps.length,
          })}
        </Text>
      </View>

      <View style={styles.progressContainer}>
        <View
          style={[
            styles.progressBackground,
            { backgroundColor: palette.separator },
          ]}
        >
          <Animated.View
            style={[
              styles.progressBar,
              { backgroundColor: palette.userBubble },
              progressBarStyle,
            ]}
          />
        </View>

        <View style={styles.dotsContainer}>
          {steps.map((_, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                {
                  backgroundColor:
                    index <= currentStep
                      ? palette.userBubble
                      : palette.separator,
                },
              ]}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingTop: LiquidGlassSpacing.xs,
    paddingBottom: LiquidGlassSpacing.sm,
  },
  header: {
    marginBottom: LiquidGlassSpacing.xs,
  },
  stepText: {
    fontWeight: "500",
    marginBottom: LiquidGlassSpacing.xxs,
  },
  progressContainer: {
    position: "relative",
  },
  progressBackground: {
    width: "100%",
    height: LiquidGlassSpacing.xxs,
    borderRadius: 2,
    overflow: "hidden",
  },
  progressBar: {
    width: "100%",
    height: "100%",
    borderRadius: 2,
    transformOrigin: "left",
  },
  dotsContainer: {
    flexDirection: "row",
    justifyContent: "space-between",
    position: "absolute",
    top: -2,
    width: "100%",
    paddingHorizontal: LiquidGlassSpacing.xxs,
  },
  dot: {
    width: LiquidGlassSpacing.xs,
    height: LiquidGlassSpacing.xs,
    borderRadius: LiquidGlassSpacing.xxs,
  },
});
