import React from "react";
import { View, StyleSheet, Platform } from "react-native";
import type { AccessibilityActionEvent, ViewProps } from "react-native";
import type { Message } from "../types/chat";
import { useTypography } from "../ui/hooks/useTypography";
import type { TypographyScale } from "../ui/theme/liquidGlassTypography";
import { useImessagePalette } from "../ui/theme/imessagePalette";
import type { IMessagePalette } from "../ui/theme/imessagePalette";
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

// Platform-specific monospace font for code rendering
const MONOSPACE_FONT = Platform.select({
  ios: "Menlo",
  android: "monospace",
  default: "Courier",
});

const MARKDOWN_LINK_PATTERN =
  /\[[^\]]+\]\((?:https:\/\/|mailto:)[^)]+\)|(?:https:\/\/|mailto:)\S+/i;

const markdownStylesCache = new Map<string, SafeMarkdownStyle>();
const textColorStyleCache = new Map<string, { color: string }>();

function getCachedTextColorStyle(color: string): { color: string } {
  const cached = textColorStyleCache.get(color);
  if (cached) return cached;
  const style = { color };
  textColorStyleCache.set(color, style);
  return style;
}

// The library gives list text a zero width basis, so in a bubble sized by its
// content a list counts as empty and wraps letter by letter.
const LIST_TEXT = {
  flex: 0,
  flexGrow: 0,
  flexShrink: 1,
  flexBasis: "auto",
} as const;

function getMarkdownStyles(
  textColor: string,
  palette: IMessagePalette,
  typography: TypographyScale,
  bubbleMaxWidth: number,
): SafeMarkdownStyle {
  const { body, footnote, headline, title2, title3 } = typography;
  const codeBg = palette.isDark ? palette.solid : palette.surface;
  const lineColor = palette.textSecondary;
  // Equal columns have no width of their own, so a table needs one, but never
  // more than a narrow bubble has inside its padding.
  const tableWidth = Math.min(220, bubbleMaxWidth - 2 * LiquidGlassSpacing.md);
  const key = `${textColor}:${palette.warning}:${codeBg}:${lineColor}:${body.fontSize}:${tableWidth}`;
  const cached = markdownStylesCache.get(key);
  if (cached) {
    return cached;
  }
  const smallHeading = {
    fontSize: headline.fontSize,
    lineHeight: headline.lineHeight,
    fontWeight: "600",
  } as const;
  const style: SafeMarkdownStyle = {
    body: {
      color: textColor,
      fontSize: body.fontSize,
      lineHeight: body.lineHeight,
      letterSpacing: body.letterSpacing,
      // Space between blocks only, so a reply sits as evenly as a sent message.
      rowGap: 10,
    },
    paragraph: { marginTop: 0, marginBottom: 0 },
    heading1: {
      fontSize: title2.fontSize,
      lineHeight: title2.lineHeight,
      fontWeight: "600",
    },
    heading2: {
      fontSize: title3.fontSize,
      lineHeight: title3.lineHeight,
      fontWeight: "600",
    },
    heading3: smallHeading,
    heading4: smallHeading,
    heading5: smallHeading,
    heading6: smallHeading,
    bullet_list_content: LIST_TEXT,
    ordered_list_content: LIST_TEXT,
    blockquote: {
      backgroundColor: "transparent",
      borderColor: lineColor,
      borderLeftWidth: 3,
      marginLeft: 0,
      paddingHorizontal: 10,
    },
    hr: { backgroundColor: lineColor },
    table: { borderColor: lineColor, minWidth: tableWidth },
    tr: { borderColor: lineColor },
    code_inline: {
      backgroundColor: codeBg,
      color: palette.warning,
      paddingHorizontal: 4,
      paddingVertical: 2,
      borderRadius: 4,
      fontSize: footnote.fontSize,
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

// SF Symbols for the iOS native menu; the React Native menu on Android and web
// shows titles only.
const COPY_IMAGE = Platform.select({ ios: "doc.on.doc" as const });
const SHARE_IMAGE = Platform.select({ ios: "square.and.arrow.up" as const });

function useMessageActions(message: Message, visibleText: string) {
  const { t } = useTranslation();
  const locale = useLocale();
  const copyLabel = t("screen.chat.messageActions.copy");
  const shareLabel = t("screen.chat.messageActions.share");

  const run = async (actionKey: string) => {
    if (actionKey === "copy") {
      void HapticFeedback.light();
      await ClipboardService.copy(visibleText);
    } else if (actionKey === "share") {
      void HapticFeedback.light();
      await ShareService.shareMessage(visibleText, message.timestamp, locale);
    }
  };

  const menuActions: NativeMenuAction[] = [
    {
      id: "copy",
      title: copyLabel,
      ...(COPY_IMAGE ? { image: COPY_IMAGE } : {}),
    },
    {
      id: "share",
      title: shareLabel,
      ...(SHARE_IMAGE ? { image: SHARE_IMAGE } : {}),
    },
  ];

  return {
    menuActions,
    accessibilityActions: [
      { name: "copy", label: copyLabel },
      { name: "share", label: shareLabel },
    ],
    onMenuPress: (event: NativeMenuActionEvent) => run(event.nativeEvent.event),
    onAccessibilityAction: (event: AccessibilityActionEvent) => {
      void run(event.nativeEvent.actionName);
    },
  };
}

// iOS 26 HIG: bubbles are content, not controls, so they use solid fills like
// iMessage (blue for the user, gray for the assistant), never Liquid Glass.
function getBubbleColors(palette: IMessagePalette, message: Message) {
  if (message.status === "error") {
    return {
      background: palette.destructive,
      text: palette.bubbleTextOnBlue,
    };
  }
  return message.role === "user"
    ? { background: palette.userBubble, text: palette.bubbleTextOnBlue }
    : { background: palette.assistantBubble, text: palette.bubbleTextOnGray };
}

function MessageBubbleComponent({
  message,
  maxWidth: bubbleMaxWidth,
}: MessageBubbleProps) {
  const typography = useTypography();
  const palette = useImessagePalette();
  const { t } = useTranslation();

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
  const actions = useMessageActions(message, visibleText);
  const colors = getBubbleColors(palette, message);

  const markdownStyles =
    isUser || hasError
      ? undefined
      : getMarkdownStyles(colors.text, palette, typography, bubbleMaxWidth);
  const textStyles = getCachedTextColorStyle(colors.text);

  // Links inside the reply must stay reachable one by one, so such a bubble is
  // not collapsed into a single accessibility element.
  const accessibilityProps: ViewProps = exposesInteractiveMarkdown
    ? { accessible: false }
    : {
        accessible: true,
        accessibilityRole: "text",
        accessibilityLabel: t(
          isUser
            ? "screen.chat.accessibility.userMessage"
            : "screen.chat.accessibility.assistantMessage",
          { content: visibleText.replace(/[`*_~]/g, "") },
        ),
        ...(isLoading
          ? { accessibilityHint: t("screen.chat.accessibility.loadingHint") }
          : {
              accessibilityHint: t("screen.chat.accessibility.menuHint"),
              accessibilityActions: actions.accessibilityActions,
              onAccessibilityAction: actions.onAccessibilityAction,
            }),
      };

  const content = (
    <View
      style={[
        styles.bubbleBase,
        isUser ? styles.userTail : styles.assistantTail,
        { maxWidth: bubbleMaxWidth, backgroundColor: colors.background },
      ]}
      {...accessibilityProps}
    >
      <MessageContent
        message={message}
        textColor={colors.text}
        textStyles={textStyles}
        markdownStyles={markdownStyles}
        palette={palette}
        typography={typography}
      />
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
      {isLoading ? (
        content
      ) : (
        <NativeMenu
          onPressAction={actions.onMenuPress}
          actions={actions.menuActions}
          shouldOpenOnLongPress={true}
        >
          {content}
        </NativeMenu>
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
  // iMessage-style tail: a small corner radius on the sender's side.
  userTail: {
    borderBottomRightRadius: 6,
  },
  assistantTail: {
    borderBottomLeftRadius: 6,
  },
});
