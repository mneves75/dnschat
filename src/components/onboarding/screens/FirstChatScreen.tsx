import React, { useState, useRef, useEffect } from "react";
import { View, Text, StyleSheet, TextInput, ScrollView } from "react-native";
import type { LayoutChangeEvent } from "react-native";
import {
  KeyboardStickyView,
  useKeyboardState,
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { OnboardingNavigation } from "../OnboardingNavigation";
import { PressableRipple } from "../../PressableRipple";
import { DNSService } from "../../../services/dnsService";
import { useImessagePalette } from "../../../ui/theme/imessagePalette";
import { useTypography } from "../../../ui/hooks/useTypography";
import {
  LiquidGlassSpacing,
  getMinimumTouchTarget,
} from "../../../ui/theme/liquidGlassSpacing";
import { useTranslation } from "../../../i18n";
import { useMotionReduction } from "../../../context/AccessibilityContext";
import { SendIcon } from "../../icons/SendIcon";
import { MESSAGE_CONSTANTS } from "../../../constants/appConstants";
import { useDelayedProgress } from "../../../ui/hooks/useDelayedProgress";
import { devWarn } from "../../../utils/devLog";

const composerInset = LiquidGlassSpacing.xs;
const composerBorder = 1;
const composerRadius = LiquidGlassSpacing.xl;

interface Message {
  id: string;
  text: string;
  isUser: boolean;
  timestamp: Date;
  status?: "sending" | "sent" | "failed";
}

export function FirstChatScreen() {
  const palette = useImessagePalette();
  const typography = useTypography();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const isMountedRef = useRef(true);
  const sendInFlightRef = useRef(false);
  const messagesScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const keyboardHeight = useKeyboardState((state) => state.height);
  const { shouldReduceMotion } = useMotionReduction();
  const minimumTouchTarget = getMinimumTouchTarget();

  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: "1",
      text: t("screen.onboarding.firstChat.welcomeMessage"),
      isUser: false,
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const showProgress = useDelayedProgress(isLoading);
  const [hasTriedChat, setHasTriedChat] = useState(false);
  const [navigationHeight, setNavigationHeight] = useState(0);

  const lastMessage = messages[messages.length - 1];
  const lastMessageKey = lastMessage
    ? `${lastMessage.id}-${lastMessage.status ?? "none"}-${lastMessage.text.length}`
    : "";
  // KeyboardStickyView translates from its normal layout slot. The onboarding
  // navigation sits below that slot, so compensate without moving downward for
  // short keyboard/accessory heights.
  const compensatedNavigationHeight = Math.min(
    navigationHeight,
    keyboardHeight,
  );
  const stickyInputOffset = { closed: 0, opened: compensatedNavigationHeight };
  const keyboardOverlayInset = Math.max(0, keyboardHeight - navigationHeight);

  // Effect: mark unmounted state to prevent async updates after unmount.
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (messages.length === 0) return;

    const frameId = requestAnimationFrame(() => {
      messagesScrollRef.current?.scrollToEnd({ animated: !shouldReduceMotion });
    });

    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [
    keyboardOverlayInset,
    messages.length,
    lastMessageKey,
    shouldReduceMotion,
  ]);

  const handleNavigationLayout = (event: LayoutChangeEvent) => {
    const nextHeight = event.nativeEvent.layout.height;

    setNavigationHeight((previousHeight) =>
      Math.abs(previousHeight - nextHeight) < 1 ? previousHeight : nextHeight,
    );
  };

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!text || isLoading || sendInFlightRef.current) return;
    sendInFlightRef.current = true;

    const userMessage: Message = {
      id: Date.now().toString(),
      text,
      isUser: true,
      timestamp: new Date(),
    };

    const assistantMessage: Message = {
      id: (Date.now() + 1).toString(),
      text: "",
      isUser: false,
      timestamp: new Date(),
      status: "sending",
    };

    setMessages((prev) => [...prev, userMessage, assistantMessage]);
    setInputText("");
    setIsLoading(true);
    setHasTriedChat(true);

    try {
      const response = await DNSService.queryLLM(text, undefined, false);

      if (!isMountedRef.current) {
        sendInFlightRef.current = false;
        return;
      }

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessage.id
            ? { ...msg, text: response, status: "sent" }
            : msg,
        ),
      );
    } catch (error) {
      devWarn("[FirstChatScreen] DNS query failed", error);

      if (!isMountedRef.current) {
        sendInFlightRef.current = false;
        return;
      }

      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === assistantMessage.id
            ? {
                ...msg,
                text: t("screen.onboarding.firstChat.failureMessage"),
                status: "failed",
              }
            : msg,
        ),
      );
    }
    sendInFlightRef.current = false;
    // Replaces `finally`; mount-guarded so the early `!isMountedRef` returns
    // (where this is a no-op) skip it harmlessly.
    if (isMountedRef.current) {
      setIsLoading(false);
    }
  };

  const suggestedMessages = [
    t("screen.onboarding.firstChat.suggestions.option1"),
    t("screen.onboarding.firstChat.suggestions.option2"),
    t("screen.onboarding.firstChat.suggestions.option3"),
    t("screen.onboarding.firstChat.suggestions.option4"),
  ];

  return (
    <View testID="onboarding-first-chat" style={styles.container}>
      <View style={styles.content}>
        <View style={styles.headerSection}>
          <Text
            style={[typography.displayMedium, { color: palette.accentText }]}
          >
            {t("screen.onboarding.firstChat.label")}
          </Text>

          <Text
            style={[
              typography.title1,
              styles.title,
              { color: palette.textPrimary },
            ]}
          >
            {t("screen.onboarding.firstChat.title")}
          </Text>

          <Text
            style={[
              typography.callout,
              styles.subtitle,
              { color: palette.textSecondary },
            ]}
          >
            {t("screen.onboarding.firstChat.subtitle")}
          </Text>
        </View>

        <ScrollView
          ref={messagesScrollRef}
          style={styles.messagesContainer}
          contentContainerStyle={[
            styles.messagesContent,
            { paddingBottom: keyboardOverlayInset },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              palette={palette}
              typography={typography}
            />
          ))}

          {/* iOS HIG: Show message suggestions before first chat attempt */}
          {!hasTriedChat && (
            <View style={styles.suggestionsContainer}>
              <Text
                style={[
                  typography.footnote,
                  styles.suggestionsTitle,
                  { color: palette.textSecondary, fontWeight: "600" },
                ]}
              >
                {t("screen.onboarding.firstChat.suggestions.title")}
              </Text>
              {suggestedMessages.map((suggestion, index) => (
                <PressableRipple
                  testID={`onboarding-first-chat-suggestion-${index + 1}`}
                  key={suggestion}
                  style={[
                    styles.suggestionButton,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                  onPress={() => setInputText(suggestion)}
                  variant="surface"
                  pressedOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={t(
                    "screen.onboarding.firstChat.accessibility.suggestionLabel",
                    {
                      suggestion,
                    },
                  )}
                  accessibilityHint={t(
                    "screen.onboarding.firstChat.accessibility.suggestionHint",
                  )}
                >
                  <Text
                    style={[
                      typography.callout,
                      styles.suggestionText,
                      { color: palette.accentText },
                    ]}
                  >
                    {suggestion}
                  </Text>
                </PressableRipple>
              ))}
            </View>
          )}
        </ScrollView>
      </View>

      {/* iOS HIG: Message input row follows the keyboard via KeyboardStickyView.
          OnboardingNavigation stays anchored to the safe-area bottom below. */}
      <KeyboardStickyView
        offset={stickyInputOffset}
        style={styles.stickyInputWrapper}
      >
        <View
          style={[
            styles.inputContainer,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
        >
          <TextInput
            testID="onboarding-first-chat-input"
            style={[
              typography.callout,
              styles.textInput,
              { color: palette.textPrimary },
            ]}
            value={inputText}
            onChangeText={setInputText}
            placeholder={t("screen.onboarding.firstChat.input.placeholder")}
            placeholderTextColor={palette.textTertiary}
            multiline
            maxLength={MESSAGE_CONSTANTS.MAX_MESSAGE_LENGTH}
            accessibilityLabel={t(
              "screen.onboarding.firstChat.accessibility.inputLabel",
            )}
            accessibilityHint={t(
              "screen.onboarding.firstChat.accessibility.inputHint",
              {
                max: MESSAGE_CONSTANTS.MAX_MESSAGE_LENGTH,
              },
            )}
          />
          <PressableRipple
            testID="onboarding-first-chat-send"
            style={styles.sendButton}
            onPress={sendMessage}
            disabled={!inputText.trim() || isLoading}
            variant="icon"
            borderless
            rippleRadius={minimumTouchTarget / 2}
            pressedOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t(
              isLoading
                ? "screen.onboarding.firstChat.accessibility.sendingLabel"
                : "screen.onboarding.firstChat.accessibility.sendLabel",
            )}
            accessibilityHint={t(
              "screen.onboarding.firstChat.accessibility.sendHint",
            )}
            accessibilityState={{
              disabled: !inputText.trim() || isLoading,
              busy: isLoading,
            }}
          >
            <View
              style={[
                styles.sendFace,
                {
                  backgroundColor:
                    !inputText.trim() || isLoading
                      ? palette.textTertiary
                      : palette.userBubble,
                  width: minimumTouchTarget,
                  height: minimumTouchTarget,
                  borderRadius: Math.max(
                    0,
                    composerRadius - composerInset - composerBorder,
                  ),
                },
              ]}
            >
              {showProgress ? (
                <Text
                  style={[typography.headline, { color: palette.textOnChroma }]}
                >
                  …
                </Text>
              ) : (
                <SendIcon size={20} isActive={!!inputText.trim()} />
              )}
            </View>
          </PressableRipple>
        </View>
      </KeyboardStickyView>

      <View
        style={{ paddingBottom: insets.bottom }}
        onLayout={handleNavigationLayout}
      >
        <OnboardingNavigation
          nextButtonText={
            hasTriedChat
              ? t("screen.onboarding.firstChat.navigation.continue")
              : t("screen.onboarding.firstChat.navigation.skip")
          }
        />
      </View>
    </View>
  );
}

interface MessageBubbleProps {
  message: Message;
  palette: ReturnType<typeof useImessagePalette>;
  typography: ReturnType<typeof useTypography>;
}

function MessageBubble({ message, palette, typography }: MessageBubbleProps) {
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.messageContainer,
        message.isUser
          ? styles.userMessageContainer
          : styles.assistantMessageContainer,
      ]}
    >
      <View
        style={[
          styles.messageBubble,
          {
            backgroundColor: message.isUser
              ? palette.userBubble
              : message.status === "sending"
                ? palette.surface
                : palette.solid,
            borderColor: message.isUser ? palette.accentTint : palette.border,
          },
        ]}
      >
        <Text
          style={[
            typography.callout,
            styles.messageText,
            {
              // Same token pairing as the real chat MessageBubble, so the
              // onboarding preview does not disagree with the app it previews.
              color: message.isUser
                ? palette.bubbleTextOnBlue
                : palette.textPrimary,
            },
          ]}
        >
          {message.text}
        </Text>

        {message.status === "sending" && (
          <Text
            style={[
              typography.caption1,
              styles.statusText,
              { color: palette.textTertiary },
            ]}
          >
            {t("screen.onboarding.firstChat.input.sendingVia")}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    paddingHorizontal: LiquidGlassSpacing.md,
  },
  headerSection: {
    alignItems: "center",
    paddingTop: LiquidGlassSpacing.lg,
    paddingBottom: LiquidGlassSpacing.lg,
  },
  title: {
    textAlign: "center",
    marginBottom: LiquidGlassSpacing.xs,
    fontWeight: "700",
  },
  subtitle: {
    textAlign: "center",
    opacity: 0.8,
  },
  messagesContainer: {
    flex: 1,
    marginBottom: LiquidGlassSpacing.md,
  },
  messagesContent: {
    flexGrow: 1,
  },
  messageContainer: {
    marginVertical: LiquidGlassSpacing.xxs,
  },
  userMessageContainer: {
    alignItems: "flex-end",
  },
  assistantMessageContainer: {
    alignItems: "flex-start",
  },
  messageBubble: {
    maxWidth: "80%",
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.sm,
    borderRadius: 18,
    borderWidth: 1,
  },
  messageText: {
    lineHeight: 20,
  },
  statusText: {
    marginTop: LiquidGlassSpacing.xxs,
    fontStyle: "italic",
  },
  suggestionsContainer: {
    marginTop: LiquidGlassSpacing.lg,
    gap: LiquidGlassSpacing.xs,
  },
  suggestionsTitle: {
    marginBottom: LiquidGlassSpacing.xs,
  },
  suggestionButton: {
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.sm,
    borderRadius: LiquidGlassSpacing.lg,
    borderWidth: 1,
    alignSelf: "flex-start",
    overflow: "hidden",
  },
  suggestionText: {
    fontWeight: "500",
  },
  stickyInputWrapper: {
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.xs,
  },
  inputContainer: {
    flexDirection: "row",
    alignItems: "flex-end",
    paddingStart: LiquidGlassSpacing.sm,
    paddingEnd: composerInset,
    paddingVertical: composerInset,
    borderRadius: composerRadius,
    borderWidth: composerBorder,
  },
  textInput: {
    flex: 1,
    paddingHorizontal: LiquidGlassSpacing.md,
    paddingVertical: LiquidGlassSpacing.sm,
    maxHeight: 100,
  },
  sendButton: {
    marginLeft: LiquidGlassSpacing.xs,
  },
  sendFace: {
    alignItems: "center",
    justifyContent: "center",
  },
});
