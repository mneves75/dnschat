import React from "react";
import { View, StyleSheet, Platform } from "react-native";
import type { AccessibilityActionEvent } from "react-native";
import type { Message } from "../types/chat";
import { useTypography } from "../ui/hooks/useTypography";
import { useImessagePalette } from "../ui/theme/imessagePalette";
import {
  LiquidGlassSpacing,
  getCornerRadius,
} from "../ui/theme/liquidGlassSpacing";
import { HapticFeedback } from "../utils/haptics";
import { ClipboardService } from "../services/ClipboardService";
import { ShareService } from "../services/ShareService";
import { MessageContent } from "./MessageContent";
import type { SafeMarkdownStyle } from "./SafeMarkdown";
import { useTranslation } from "../i18n";
import { useLocale } from "../context/SettingsContext";
import { NativeMenu } from "./platform/NativeMenu";
import type {
  NativeMenuAction,
  NativeMenuActionEvent,
} from "./platform/NativeMenu";
import { useResolvedColorScheme } from "../ui/theme/resolvedColorScheme";

// Platform-specific monospace font for code rendering
const MONOSPACE_FONT = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "Courier",
});

const MARKDOWN_LINK_PATTERN =
  /\[[^\]]+\]\((?:https:\/\/|mailto:)[^)]+\)|(?:https:\/\/|mailto:)\S+/i;

const markdownStylesCache = new Map<string, SafeMarkdownStyle>();

function getMarkdownStyles(
  isDark: boolean,
  textColor: string,
  warningColor: string,
  codeBg: string,
  bodyFontSize: number,
  bodyLineHeight: number,
  bodyLetterSpacing: number | undefined,
  footnoteFontSize: number,
): SafeMarkdownStyle {
  const key = `${isDark}:${textColor}:${warningColor}:${codeBg}:${bodyFontSize}:${bodyLineHeight}:${bodyLetterSpacing ?? ""}:${footnoteFontSize}`;
  const cached = markdownStylesCache.get(key);
  if (cached) {
    return cached;
  }
  const style: SafeMarkdownStyle = {
    body: {
      color: textColor,
      fontSize: bodyFontSize,
      lineHeight: bodyLineHeight,
      letterSpacing: bodyLetterSpacing,
    },
    code_inline: {
      backgroundColor: codeBg,
      color: warningColor,
      paddingHorizontal: 4,
      paddingVertical: 2,
      borderRadius: 4,
      fontSize: footnoteFontSize,
      fontFamily: MONOSPACE_FONT,
    },
    code_block: {
      backgroundColor: codeBg,
      padding: LiquidGlassSpacing.sm,
      borderRadius: getCornerRadius("input"),
      marginVertical: LiquidGlassSpacing.xs,
      fontFamily: MONOSPACE_FONT,
    },
    fence: {
      backgroundColor: codeBg,
      padding: LiquidGlassSpacing.sm,
      borderRadius: getCornerRadius("input"),
      marginVertical: LiquidGlassSpacing.xs,
      fontFamily: MONOSPACE_FONT,
    },
  };
  if (markdownStylesCache.size > 32) {
    markdownStylesCache.clear();
  }
  markdownStylesCache.set(key, style);
  return style;
}

interface MessageBubbleProps {
  message: Message;
  /**
   * Absolute bubble max width in pixels, resolved once by MessageList. The
   * native menu measures its content in a separate layout root, so a
   * percentage loses the outer constraint; reading window dimensions here
   * would also open one subscription per row.
   */
  maxWidth: number;
}

function MessageBubbleComponent({
  message,
  maxWidth: bubbleMaxWidth,
}: MessageBubbleProps) {
  const colorScheme = useResolvedColorScheme();
  const isDark = colorScheme === "dark";
  const typography = useTypography();
  const palette = useImessagePalette();
  const { t } = useTranslation();
  const locale = useLocale();

  const isUser = message.role === "user";
  const isLoading = message.status === "sending";
  const hasError = message.status === "error";
  // A failed reply stores the service diagnostic; people see, hear and copy
  // the localized error instead (MessageContent renders the same copy).
  const visibleText = hasError
    ? t("screen.chat.errorMessage")
    : message.content;
  const exposesInteractiveMarkdown =
    !isUser && !hasError && MARKDOWN_LINK_PATTERN.test(message.content);
  const messageCornerRadius = getCornerRadius("message");

  const runMessageAction = async (actionKey: string) => {
    switch (actionKey) {
      case "copy":
        void HapticFeedback.light();
        await ClipboardService.copy(visibleText);
        break;

      case "share":
        void HapticFeedback.light();
        await ShareService.shareMessage(visibleText, message.timestamp, locale);
        break;

      default:
        // Unknown action, silently ignore
        break;
    }
  };

  const handleMenuPress = async (event: NativeMenuActionEvent) => {
    await runMessageAction(event.nativeEvent.event);
  };

  const handleAccessibilityAction = (event: AccessibilityActionEvent) => {
    void runMessageAction(event.nativeEvent.actionName);
  };

  // iOS 26 HIG: Message bubbles are CONTENT, not controls
  // Use simple solid backgrounds (standard materials), NOT Liquid Glass
  // Real iMessage uses solid colors: blue for user, gray for assistant
  const bubbleStyles = [
    styles.bubbleBase,
    {
      maxWidth: bubbleMaxWidth,
      backgroundColor: hasError
        ? palette.destructive
        : isUser
          ? palette.userBubble
          : palette.assistantBubble,
    },
    {
      // iMessage-style tail: small corner radius on message origin side
      borderBottomRightRadius: isUser ? 6 : messageCornerRadius,
      borderBottomLeftRadius: isUser ? messageCornerRadius : 6,
    },
  ];

  // Text color: AA text on blue/red, dark/light on gray depending on mode.
  const textColor =
    isUser || hasError ? palette.bubbleTextOnBlue : palette.bubbleTextOnGray;

  const textStyles = [
    styles.text,
    {
      color: textColor,
    },
  ];

  const markdownStyles = getMarkdownStyles(
    isDark,
    textColor,
    palette.warning,
    isDark ? palette.solid : palette.surface,
    typography.body.fontSize,
    typography.body.lineHeight,
    typography.body.letterSpacing,
    typography.footnote.fontSize,
  );

  // SF Symbols for the iOS native menu; the React Native menu on Android and
  // web shows titles only.
  const copyImage = Platform.select({
    ios: "doc.on.doc",
  }) as NativeMenuAction["image"];
  const shareImage = Platform.select({
    ios: "square.and.arrow.up",
  }) as NativeMenuAction["image"];
  const menuActions: NativeMenuAction[] = [
    {
      id: "copy",
      title: t("screen.chat.messageActions.copy"),
      ...(copyImage ? { image: copyImage } : {}),
    },
    {
      id: "share",
      title: t("screen.chat.messageActions.share"),
      ...(shareImage ? { image: shareImage } : {}),
    },
  ];
  const messageAccessibilityActions = isLoading
    ? undefined
    : [
        { name: "copy", label: t("screen.chat.messageActions.copy") },
        { name: "share", label: t("screen.chat.messageActions.share") },
      ];

  const messageContentProps = {
    message,
    textColor,
    textStyles,
    markdownStyles,
    palette,
    typography,
  };

  const content = (
    <View
      style={bubbleStyles}
      accessible={!exposesInteractiveMarkdown}
      {...(!exposesInteractiveMarkdown
        ? {
            accessibilityRole: "text" as const,
            accessibilityLabel: t(
              isUser
                ? "screen.chat.accessibility.userMessage"
                : "screen.chat.accessibility.assistantMessage",
              { content: visibleText.replace(/[`*_~]/g, "") },
            ),
            accessibilityHint: isLoading
              ? t("screen.chat.accessibility.loadingHint")
              : t("screen.chat.accessibility.menuHint"),
            accessibilityActions: messageAccessibilityActions,
            onAccessibilityAction: isLoading
              ? undefined
              : handleAccessibilityAction,
          }
        : {})}
    >
      <MessageContent {...messageContentProps} />
    </View>
  );

  return (
    <View
      style={[
        styles.container,
        { maxWidth: bubbleMaxWidth },
        isUser ? styles.userContainer : styles.assistantContainer,
      ]}
    >
      {!isLoading ? (
        <NativeMenu
          onPressAction={handleMenuPress}
          actions={menuActions}
          shouldOpenOnLongPress={true}
        >
          {content}
        </NativeMenu>
      ) : (
        content
      )}
    </View>
  );
}

// Virtualized-list exception to the repo's no-manual-memoization rule:
// React Compiler memoization does not cross the FlatList/VirtualizedList
// boundary, so without React.memo every chat state update re-renders all
// mounted bubbles (and re-parses markdown). ChatContext preserves message
// object identities, so this memo bails out correctly for unchanged rows.
// Exempted in doctor.config.json (react-compiler-no-manual-memoization).
export const MessageBubble = React.memo(MessageBubbleComponent);

const styles = StyleSheet.create({
  container: {
    marginVertical: LiquidGlassSpacing.xxs,
    marginHorizontal: LiquidGlassSpacing.md,
  },
  userContainer: {
    alignSelf: "flex-end",
  },
  assistantContainer: {
    alignSelf: "flex-start",
  },
  bubbleBase: {
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.sm,
    borderRadius: getCornerRadius("message"),
    minWidth: 60,
  },
  text: {
    // Typography and color applied inline from palette
  },
});
