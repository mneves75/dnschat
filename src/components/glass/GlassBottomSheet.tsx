/**
 * GlassBottomSheet - React Native modal sheet.
 *
 * Keep this implementation independent of native Expo UI adapters. The iOS
 * TestFlight startup crash for build 47 occurred in a React Native fatal path
 * after the Expo UI bottom-sheet migration, and hidden per-row native sheets
 * made that startup surface too broad for production.
 */

import React from "react";
import {
  // react-doctor-disable-next-line react-doctor/rn-prefer-reanimated
  Animated,
  Easing,
  Modal,
  Platform,
  StyleSheet,
  ScrollView,
  Text,
  TouchableWithoutFeedback,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "../../i18n";
import { useMotionReduction } from "../../context/AccessibilityContext";
import { LiquidGlassWrapper } from "../LiquidGlassWrapper";
import { useImessagePalette } from "../../ui/theme/imessagePalette";
import { useWebFocusTrap } from "../../ui/hooks/useWebFocusTrap";
import { PressableRipple } from "../PressableRipple";
import { CloseIcon } from "../icons/CloseIcon";
import { useResolvedColorScheme } from "../../ui/theme/resolvedColorScheme";

interface GlassBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  /** Share of the window height, before the bottom safe area. */
  height?: number;
  showCloseButton?: boolean;
  testID?: string;
}

interface GlassSheetAction {
  title: string;
  onPress: () => void;
  style?: "default" | "destructive" | "cancel";
  disabled?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  icon?: React.ReactNode;
}

interface GlassActionSheetProps extends Omit<
  GlassBottomSheetProps,
  "children"
> {
  actions: GlassSheetAction[];
  message?: string;
}

// Leaving is faster than arriving: the person already decided to move on.
const ENTER_DURATION_MS = 300;
const EXIT_DURATION_MS = 200;

const WEB_DIALOG_PROPS = {
  role: "dialog",
  "aria-modal": true,
  tabIndex: -1,
} as const;

/**
 * Drives one 0..1 progress value and keeps the sheet mounted until its exit
 * animation finishes. A closed sheet renders nothing: mounting the modal host
 * and the dimensions subscription for hidden sheets was measurable commit cost
 * on screens that declare several of them (e.g. GlassSettings).
 */
function useSheetPresentation(visible: boolean) {
  const { shouldReduceMotion } = useMotionReduction();
  // A useState initializer creates the value once and is safe to read during
  // render (a ref's `.current` cannot be accessed while rendering).
  const [progress] = React.useState(() => new Animated.Value(0));
  const [isPresented, setIsPresented] = React.useState(visible);

  // Present during render (React's supported "adjust state when a prop changes"
  // path) so opening still mounts in the same commit.
  if (visible && !isPresented) {
    setIsPresented(true);
  }

  React.useEffect(() => {
    if (!isPresented) {
      return;
    }
    const duration = visible ? ENTER_DURATION_MS : EXIT_DURATION_MS;
    Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: shouldReduceMotion ? 0 : duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== "web",
    }).start(({ finished }) => {
      // An interrupted close (reopened mid-animation) never drops the sheet.
      if (finished && !visible) {
        setIsPresented(false);
      }
    });
  }, [isPresented, progress, shouldReduceMotion, visible]);

  return { isPresented, progress };
}

function SheetHeader({
  title,
  subtitle,
  onClose,
}: {
  title?: string | undefined;
  subtitle?: string | undefined;
  onClose?: (() => void) | undefined;
}) {
  const colors = useGlassSheetColors();
  const { t } = useTranslation();

  return (
    <View style={[styles.header, { borderBottomColor: colors.separator }]}>
      <View style={styles.headerText}>
        {Boolean(title) && (
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: colors.textPrimary }]}
          >
            {title}
          </Text>
        )}
        {Boolean(subtitle) && (
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {subtitle}
          </Text>
        )}
      </View>
      {onClose && (
        <PressableRipple
          style={[
            styles.closeButton,
            { backgroundColor: colors.closeButtonBackground },
          ]}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t("common.close")}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          variant="icon"
          borderless
          rippleRadius={22}
        >
          <CloseIcon size={16} color={colors.actionDefault} />
        </PressableRipple>
      )}
    </View>
  );
}

export const GlassBottomSheet: React.FC<GlassBottomSheetProps> = ({
  visible,
  onClose,
  children,
  title,
  subtitle,
  height = 0.6,
  showCloseButton = true,
  testID,
}) => {
  const colors = useGlassSheetColors();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const { isPresented, progress } = useSheetPresentation(visible);
  const sheetRef = React.useRef<React.ComponentRef<typeof View>>(null);
  useWebFocusTrap(sheetRef, visible, onClose);

  if (!isPresented) {
    return null;
  }

  const sheetHeight = screenHeight * height + insets.bottom;
  // Travel exactly one sheet height, so tall windows never clip the start of
  // the slide the way a fixed offset did.
  const translateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [sheetHeight, 0],
  });

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
      accessibilityViewIsModal
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View
          style={[
            styles.backdrop,
            { opacity: progress, backgroundColor: colors.backdrop },
          ]}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
      </TouchableWithoutFeedback>

      <Animated.View
        ref={sheetRef}
        {...(Platform.OS === "web" ? WEB_DIALOG_PROPS : {})}
        style={[
          styles.sheetContainer,
          {
            backgroundColor: colors.sheetBackground,
            borderTopColor: colors.sheetBorder,
            height: sheetHeight,
            transform: [{ translateY }],
          },
        ]}
      >
        <LiquidGlassWrapper
          variant="prominent"
          shape="roundedRect"
          cornerRadius={16}
          enableContainer
          style={styles.sheetContent}
        >
          <SheetHeader
            title={title}
            subtitle={subtitle}
            onClose={showCloseButton ? onClose : undefined}
          />
          <ScrollView
            testID={testID}
            style={styles.content}
            contentContainerStyle={styles.contentContainer}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          <View style={{ height: insets.bottom }} />
        </LiquidGlassWrapper>
      </Animated.View>
    </Modal>
  );
};

export const GlassActionSheet: React.FC<GlassActionSheetProps> = ({
  actions,
  message,
  title,
  ...props
}) => {
  const colors = useGlassSheetColors();

  return (
    <GlassBottomSheet
      {...props}
      {...(title ? { title } : {})}
      {...(message ? { subtitle: message } : {})}
      height={Math.min(0.8, 0.2 + actions.length * 0.06)}
      showCloseButton={false}
    >
      <View style={styles.actionsContainer}>
        {actions.map((action, index) => (
          <React.Fragment key={`${action.title}-${index}`}>
            <PressableRipple
              style={[
                styles.actionItem,
                action.disabled && styles.actionDisabled,
              ]}
              onPress={() => {
                if (!action.disabled) {
                  action.onPress();
                  props.onClose();
                }
              }}
              disabled={action.disabled}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel ?? action.title}
              accessibilityHint={action.accessibilityHint}
              accessibilityState={{ disabled: action.disabled }}
              variant={
                action.style === "destructive" ? "destructive" : "surface"
              }
            >
              <View style={styles.actionContent}>
                {Boolean(action.icon) && (
                  <View style={styles.actionIcon}>{action.icon}</View>
                )}
                <Text
                  style={[
                    styles.actionText,
                    {
                      color: action.disabled
                        ? colors.actionDisabled
                        : action.style === "destructive"
                          ? colors.actionDestructive
                          : action.style === "cancel"
                            ? colors.textSecondary
                            : colors.actionDefault,
                    },
                    action.style === "cancel" && styles.actionCancelText,
                  ]}
                >
                  {action.title}
                </Text>
              </View>
            </PressableRipple>

            {index < actions.length - 1 && (
              <View
                style={[
                  styles.actionSeparator,
                  { backgroundColor: colors.separator },
                ]}
              />
            )}
          </React.Fragment>
        ))}
      </View>
    </GlassBottomSheet>
  );
};

export const useGlassBottomSheet = () => {
  const [visible, setVisible] = React.useState(false);

  const show = () => setVisible(true);
  const hide = () => setVisible(false);
  const toggle = () => setVisible((prev) => !prev);

  return { visible, show, hide, toggle };
};

function useGlassSheetColors() {
  const isDark = useResolvedColorScheme() === "dark";
  const palette = useImessagePalette();

  return {
    backdrop: isDark ? "rgba(0, 0, 0, 0.6)" : "rgba(0, 0, 0, 0.4)",
    sheetBackground: palette.backgroundSecondary,
    sheetBorder: palette.separator,
    textPrimary: palette.textPrimary,
    textSecondary: palette.textSecondary,
    actionDefault: palette.userBubble,
    actionDestructive: palette.destructive,
    actionDisabled: palette.textTertiary,
    separator: palette.separator,
    closeButtonBackground:
      Platform.OS === "ios" ? palette.highlight : palette.transparent,
  };
}

export type { GlassBottomSheetProps, GlassSheetAction, GlassActionSheetProps };

const styles = StyleSheet.create({
  backdrop: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheetContainer: {
    position: "absolute",
    right: 0,
    bottom: 0,
    left: 0,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  sheetContent: {
    flex: 1,
    backgroundColor: "transparent",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: "600",
    letterSpacing: 0,
  },
  subtitle: {
    fontSize: 16,
    fontWeight: "400",
    letterSpacing: 0,
    marginTop: 4,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  actionsContainer: {
    paddingVertical: 8,
  },
  actionItem: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  actionDisabled: {
    opacity: 0.5,
  },
  actionContent: {
    flexDirection: "row",
    alignItems: "center",
  },
  actionIcon: {
    width: 24,
    marginRight: 12,
    alignItems: "center",
  },
  actionText: {
    fontSize: 17,
    fontWeight: "400",
    letterSpacing: 0,
  },
  actionCancelText: {
    fontWeight: "600",
  },
  actionSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 20,
  },
});
