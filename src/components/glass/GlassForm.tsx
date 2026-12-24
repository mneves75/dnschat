/**
 * GlassForm - Evan Bacon Glass UI inspired form components
 *
 * Implements iOS Settings app style glass form lists and sections
 * following Apple's design guidelines and best practices.
 *
 * @author DNSChat Team
 * @since 1.8.0 (iOS 26 Liquid Glass Support + Evan Bacon Glass UI)
 */

import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  Platform,
} from "react-native";
import { useRouter } from "expo-router";
import type { AccessibilityState, ViewStyle, StyleProp } from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { PressableRipple } from "../PressableRipple";
import { ChevronIcon } from "../icons/ChevronIcon";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import {
  LiquidGlassSpacing,
  SafeAreaDefaults,
} from "../../ui/theme/liquidGlassSpacing";
import { HapticFeedback } from "../../utils/haptics";
import { openExternalLink } from "../../utils/externalLinks";

// ==================================================================================
// TYPES AND INTERFACES
// ==================================================================================

interface GlassFormProps {
  /** Navigation title for the form */
  navigationTitle?: string;
  /** Children form sections */
  children: React.ReactNode;
  /** Custom container style */
  style?: StyleProp<ViewStyle>;
  /** Custom ScrollView content container style */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** Enable nested scrolling on Android */
  nestedScrollEnabled?: boolean;
  /** Pull-to-refresh active state. When provided (with onRefresh), a native
   * RefreshControl is attached to the scroll view. */
  refreshing?: boolean;
  /** Pull-to-refresh handler. Required to enable the RefreshControl. */
  onRefresh?: () => void;
  /** Test ID for UI testing */
  testID?: string;
}

interface GlassFormSectionProps {
  /** Section title */
  title?: string;
  /** Section footer text */
  footer?: string;
  /** Children form items */
  children: React.ReactNode;
  /** Custom section style */
  style?: StyleProp<ViewStyle>;
}

interface GlassFormItemProps {
  /** Item title */
  title: string;
  /** Item subtitle/description */
  subtitle?: string;
  /** Right side content */
  rightContent?: React.ReactNode;
  /** Press handler */
  onPress?: () => void;
  /** Custom item style */
  style?: StyleProp<ViewStyle>;
  /** Show chevron indicator */
  showChevron?: boolean;
  /** Render title/subtitle using destructive colors */
  destructive?: boolean;
  /** Disable press handling */
  disabled?: boolean;
  /** Disable haptic feedback */
  disableHaptics?: boolean;
  /** Test ID for testing */
  testID?: string;
  /** Accessibility label for UI automation and screen readers */
  accessibilityLabel?: string;
  /** Accessibility hint for screen readers */
  accessibilityHint?: string;
  /** Accessibility state for selectable rows */
  accessibilityState?: AccessibilityState;
}

interface GlassFormLinkProps extends GlassFormItemProps {
  /** Navigation href */
  href?: string;
  /** External URL */
  url?: string;
}

// ==================================================================================
// ADAPTIVE COLOR SYSTEM
// ==================================================================================

const useGlassColors = () => {
  const palette = useImessagePalette();

  return {
    palette,
    glassPrimary: palette.surface,
    glassSecondary: palette.accentSurface,
    textPrimary: palette.textPrimary,
    textSecondary: palette.textSecondary,
    textTertiary: palette.textTertiary,
    separator: palette.separator,
    highlighted: palette.highlight,
    border: palette.border,
    background: palette.background,
    backgroundSecondary: palette.backgroundSecondary,
  };
};

// ==================================================================================
// HAPTIC FEEDBACK SYSTEM
// ==================================================================================

const triggerSelectionFeedback = () => {
  HapticFeedback.light();
};

const triggerImpactFeedback = () => {
  HapticFeedback.medium();
};

const useHapticFeedback = () => {
  return { triggerSelectionFeedback, triggerImpactFeedback };
};

// ==================================================================================
// GLASS FORM COMPONENTS
// ==================================================================================

/**
 * Main Glass Form Container
 */
export const GlassForm: React.FC<GlassFormProps> = ({
  navigationTitle,
  children,
  style,
  contentContainerStyle,
  nestedScrollEnabled = false,
  refreshing,
  onRefresh,
  testID,
}) => {
  const colors = useGlassColors();
  const insets = useSafeAreaInsets();

  const contentPaddingBottom =
    Platform.OS === "web"
      ? 24
      : Math.max(insets.bottom + SafeAreaDefaults.bottom.tabBar + 24, 96);
  const contentStyle = [
    styles.scrollContent,
    Platform.OS === "web" && styles.webContentWidth,
    { paddingBottom: contentPaddingBottom },
    contentContainerStyle,
  ].filter(Boolean) as ViewStyle[];

  return (
    <SafeAreaView
      testID={testID}
      edges={["left", "right"]}
      style={[
        styles.safeAreaContainer,
        { backgroundColor: colors.background },
        style,
      ]}
    >
      <ScrollView
        style={styles.scrollContainer}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={Platform.OS === "web"}
        contentContainerStyle={contentStyle}
        nestedScrollEnabled={nestedScrollEnabled}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing ?? false}
              onRefresh={onRefresh}
              tintColor={colors.textSecondary}
            />
          ) : undefined
        }
      >
        {navigationTitle && (
          <View style={styles.titleContainer}>
            <Text
              accessibilityRole="header"
              style={[styles.navigationTitle, { color: colors.textPrimary }]}
            >
              {navigationTitle}
            </Text>
          </View>
        )}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
};

/**
 * Glass Form Section
 */
export const GlassFormSection: React.FC<GlassFormSectionProps> = ({
  title,
  footer,
  children,
  style,
}) => {
  const colors = useGlassColors();
  // toArray drops null and false, so a hidden row leaves no stray separator.
  const rows = React.Children.toArray(children);

  return (
    <View style={[styles.sectionContainer, style]}>
      {Boolean(title) && (
        <View style={styles.sectionHeaderContainer}>
          <Text
            accessibilityRole="header"
            style={[styles.sectionTitle, { color: colors.textSecondary }]}
          >
            {title}
          </Text>
        </View>
      )}

      {rows.length > 0 && (
        <View
          style={[
            styles.sectionContent,
            { backgroundColor: colors.backgroundSecondary },
          ]}
        >
          {rows.map((child, index) => (
            <React.Fragment key={index}>
              {child}
              {index < rows.length - 1 && (
                <View
                  style={[
                    styles.separator,
                    { backgroundColor: colors.separator },
                  ]}
                />
              )}
            </React.Fragment>
          ))}
        </View>
      )}

      {Boolean(footer) && (
        <View style={styles.sectionFooterContainer}>
          <Text style={[styles.sectionFooter, { color: colors.textSecondary }]}>
            {footer}
          </Text>
        </View>
      )}
    </View>
  );
};

/**
 * Glass Form Item
 */
export const GlassFormItem: React.FC<GlassFormItemProps> = ({
  title,
  subtitle,
  rightContent,
  onPress,
  style,
  showChevron = false,
  destructive = false,
  disabled = false,
  disableHaptics = false,
  testID,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
}) => {
  const colors = useGlassColors();
  const { triggerSelectionFeedback } = useHapticFeedback();

  const handlePress = () => {
    if (disabled) {
      return;
    }
    if (!disableHaptics) {
      triggerSelectionFeedback();
    }
    onPress?.();
  };

  const renderContent = (extraStyle?: StyleProp<ViewStyle>) => (
    <View
      testID={onPress ? undefined : testID}
      accessible={!onPress && Boolean(accessibilityLabel || accessibilityHint)}
      accessibilityLabel={!onPress ? accessibilityLabel : undefined}
      accessibilityHint={!onPress ? accessibilityHint : undefined}
      style={[styles.itemContainer, extraStyle, style]}
    >
      <View style={styles.itemContentLeft}>
        <Text
          style={[
            styles.itemTitle,
            {
              color: destructive
                ? colors.palette.destructive
                : colors.textPrimary,
            },
          ]}
        >
          {title}
        </Text>
        {Boolean(subtitle) && (
          <Text
            style={[
              styles.itemSubtitle,
              {
                color: destructive
                  ? colors.palette.destructive
                  : colors.textSecondary,
              },
            ]}
          >
            {subtitle}
          </Text>
        )}
      </View>

      <View style={styles.itemContentRight}>
        {rightContent}
        {showChevron && <ChevronIcon size={16} color={colors.textTertiary} />}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <PressableRipple
        testID={testID}
        onPress={handlePress}
        disabled={disabled}
        variant="surface"
        rippleColor={colors.highlighted}
        pressedOpacity={0.85}
        accessible
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityHint={accessibilityHint ?? subtitle}
        accessibilityState={{ ...accessibilityState, disabled }}
      >
        {({ pressed }) =>
          renderContent(
            pressed && Platform.OS === "ios"
              ? { backgroundColor: colors.highlighted }
              : null,
          )
        }
      </PressableRipple>
    );
  }

  return renderContent();
};

/**
 * Glass Form Link (for navigation)
 */
export const GlassFormLink: React.FC<GlassFormLinkProps> = ({
  href,
  url,
  ...props
}) => {
  const { push } = useRouter();

  const handlePress = () => {
    if (href) {
      push(href as Parameters<typeof push>[0]);
    } else if (url) {
      openExternalLink(url);
    }
    props.onPress?.();
  };

  return <GlassFormItem {...props} onPress={handlePress} showChevron={true} />;
};

// ==================================================================================
// COMPONENT EXPORTS
// ==================================================================================

// Namespace export for convenience
export const Form = {
  List: GlassForm,
  Section: GlassFormSection,
  Item: GlassFormItem,
  Link: GlassFormLink,
};

// ==================================================================================
// STYLES
// ==================================================================================

const styles = StyleSheet.create({
  safeAreaContainer: {
    flex: 1,
  },
  scrollContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  webContentWidth: {
    width: "100%",
    maxWidth: 860,
    alignSelf: "center",
  },
  titleContainer: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 10,
  },
  navigationTitle: {
    fontSize: 34,
    fontWeight: "bold",
    letterSpacing: 0.37,
  },
  sectionContainer: {
    marginBottom: 35,
  },
  sectionHeaderContainer: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "400",
    letterSpacing: -0.08,
    textTransform: "uppercase",
  },
  sectionContent: {
    // Inset grouped panel. The radius travelled with the removed
    // LiquidGlassWrapper; without it the tinted inset clipped to a square.
    borderRadius: LiquidGlassSpacing.cornerRadiusSmall,
    marginHorizontal: 20,
    overflow: "hidden",
  },
  sectionFooterContainer: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  sectionFooter: {
    fontSize: 13,
    fontWeight: "400",
    lineHeight: 18,
    letterSpacing: -0.08,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 20,
  },
  itemContainer: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: Platform.OS === "android" ? 48 : 44,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  itemContentLeft: {
    flex: 1,
  },
  itemContentRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  itemTitle: {
    fontSize: 17,
    fontWeight: "400",
    letterSpacing: -0.43,
  },
  itemSubtitle: {
    fontSize: 15,
    fontWeight: "400",
    letterSpacing: -0.24,
    marginTop: 2,
  },
});
