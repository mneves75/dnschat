import { View, StyleSheet } from "react-native";
import { useImessagePalette } from "../ui/theme/imessagePalette";
import {
  LiquidGlassSpacing,
  getCornerRadius,
} from "../ui/theme/liquidGlassSpacing";
import { useResponsiveLayout } from "../ui/hooks/useResponsiveLayout";
import { useTranslation } from "../i18n";
import { SkeletonBox, SkeletonShimmerProvider } from "./skeletons/SkeletonBase";

/** Placeholder for a stored reply, on the same footprint as MessageBubble. */
export function SkeletonMessage() {
  const palette = useImessagePalette();
  const { messageMaxWidth } = useResponsiveLayout();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.bubble,
        {
          width: messageMaxWidth,
          backgroundColor: palette.assistantBubble,
        },
      ]}
      accessible
      accessibilityLabel={t("components.skeleton.message")}
      accessibilityRole="progressbar"
    >
      <SkeletonShimmerProvider>
        <SkeletonBox width="80%" height={16} style={styles.line} />
        <SkeletonBox width="60%" height={16} style={styles.line} />
        <SkeletonBox width={40} height={12} style={styles.timestamp} />
      </SkeletonShimmerProvider>
    </View>
  );
}

// Block height plus margins equals the bubble's line heights: body is 22, the
// timestamp is 16 below a 6-point gap.
const styles = StyleSheet.create({
  bubble: {
    alignSelf: "flex-start",
    marginVertical: LiquidGlassSpacing.xxs,
    marginHorizontal: LiquidGlassSpacing.md,
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.sm,
    borderRadius: getCornerRadius("message"),
    borderBottomLeftRadius: 6,
  },
  line: {
    marginVertical: 3,
  },
  timestamp: {
    marginTop: 6 + 2,
    marginBottom: 2,
  },
});
