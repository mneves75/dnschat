import React from "react";
import {
  Link,
  Stack,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
} from "expo-router";
import { Chat } from "../../src/navigation/screens/Chat";
import { EmptyState } from "../../src/components/EmptyState";
import { Form } from "../../src/components/glass/GlassForm";
import { useChat } from "../../src/context/ChatContext";
import { useSettings } from "../../src/context/SettingsContext";
import { ShareService } from "../../src/services/ShareService";
import { useTranslation } from "../../src/i18n";
import { resolveRouteChat } from "../../src/utils/chatRoute";
import { displayChatTitle } from "../../src/utils/chatTitle";
import { normalizeRouteParam } from "../../src/utils/routeParams";
import { devWarn } from "../../src/utils/devLog";
import { appAlert } from "../../src/utils/appAlert";

// Auto-create retry ceiling: one transient storage failure recovers, but a
// persistent failure stops retrying instead of looping create/fail forever.
const MAX_AUTO_CREATE_ATTEMPTS = 3;

export default function ChatRoute() {
  const { threadId } = useLocalSearchParams<{
    threadId?: string | string[];
  }>();
  const { replace } = useRouter();
  const focused = useIsFocused();
  const { t } = useTranslation();
  const { locale } = useSettings();
  const {
    chats,
    currentChat,
    isLoading,
    loadChats,
    setCurrentChat,
    createChat,
    deleteChat,
  } = useChat();
  const normalizedThreadId = normalizeRouteParam(threadId);
  const [isResolving, setIsResolving] = React.useState(false);
  const [isRouteHydrating, setIsRouteHydrating] = React.useState(false);
  const [hasAttemptedRouteLoad, setHasAttemptedRouteLoad] =
    React.useState(false);
  const lastAttemptedRef = React.useRef<string | null>(null);
  const createAttemptsRef = React.useRef(0);
  const [isDeletingRouteChat, setIsDeletingRouteChat] = React.useState(false);
  const routeChat = resolveRouteChat(chats, currentChat, normalizedThreadId);
  const isMissingRouteChat = Boolean(
    normalizedThreadId &&
    !isLoading &&
    !isRouteHydrating &&
    !isDeletingRouteChat &&
    !routeChat &&
    (hasAttemptedRouteLoad || chats.length > 0),
  );

  // Effect: a new route target is a new visit — give it a fresh auto-create
  // budget. Without this, three failed attempts exhaust the guards forever
  // (they otherwise reset only on success), leaving later parameterless
  // visits permanently stuck even after storage recovers. The retry cap
  // still holds within a single visit: this only fires when the normalized
  // target actually changes, not when the resolve effect re-runs.
  React.useEffect(() => {
    lastAttemptedRef.current = null;
    createAttemptsRef.current = 0;
    setIsDeletingRouteChat(false);
    setHasAttemptedRouteLoad(false);
  }, [normalizedThreadId]);

  // Effect: load chats lazily when a thread route is hit without cached data.
  React.useEffect(() => {
    if (
      !normalizedThreadId ||
      isLoading ||
      chats.length > 0 ||
      hasAttemptedRouteLoad
    ) {
      return;
    }

    setHasAttemptedRouteLoad(true);
    setIsRouteHydrating(true);
    loadChats()
      .catch((error) => {
        devWarn("[ChatRoute] Failed to load chats", error);
      })
      .finally(() => {
        setIsRouteHydrating(false);
      });
  }, [
    chats.length,
    hasAttemptedRouteLoad,
    isLoading,
    loadChats,
    normalizedThreadId,
  ]);

  // Effect: resolve the route thread id into a chat or create one and redirect.
  React.useEffect(() => {
    if (!focused || isLoading || isResolving || isRouteHydrating) {
      return;
    }

    const targetId = normalizedThreadId;

    if (targetId && chats.length === 0 && !hasAttemptedRouteLoad) {
      return;
    }

    if (!targetId) {
      if (!currentChat) {
        if (lastAttemptedRef.current === "new") {
          return;
        }
        lastAttemptedRef.current = "new";
        setIsResolving(true);
        createChat()
          .then((chat) => {
            // Reset the guards on success: Expo Router reuses this component
            // instance across param changes, so stale refs would block a later
            // parameterless visit from auto-creating (and old transient
            // failures would keep consuming the retry budget).
            lastAttemptedRef.current = null;
            createAttemptsRef.current = 0;
            setCurrentChat(chat);
            replace({
              pathname: "/chat/[threadId]",
              params: { threadId: chat.id },
            });
          })
          .catch((error) => {
            // Bounded retry: re-arm the guard so the next effect run can retry
            // the auto-create (leaving it as "new" would strand the route with
            // no active thread forever), but cap the attempts — this effect
            // re-fires when isResolving settles, so an unconditional reset
            // would loop create/fail unboundedly while storage stays down.
            createAttemptsRef.current += 1;
            if (createAttemptsRef.current < MAX_AUTO_CREATE_ATTEMPTS) {
              lastAttemptedRef.current = null;
            }
            devWarn("[ChatRoute] Failed to create chat", error);
          })
          .finally(() => setIsResolving(false));
      }
      return;
    }

    const matching = chats.find((chat) => chat.id === targetId);
    if (matching) {
      if (currentChat?.id !== matching.id) {
        setCurrentChat(matching);
      }
      return;
    }
  }, [
    chats,
    createChat,
    focused,
    currentChat,
    hasAttemptedRouteLoad,
    isLoading,
    isRouteHydrating,
    isResolving,
    normalizedThreadId,
    replace,
    setCurrentChat,
  ]);

  // Same localized transcript and failure alert as sharing from the chat list.
  const handleShare = async () => {
    if (!routeChat) return;
    await ShareService.shareChat(routeChat.messages, locale);
  };

  const handleClearChat = () => {
    if (!routeChat) return;
    appAlert(
      t("common.clear"),
      t("screen.glassChatList.alerts.deleteMessage", {
        title: displayChatTitle(routeChat.title, t),
      }),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("common.clear"),
          style: "destructive",
          onPress: () => {
            setIsDeletingRouteChat(true);
            void deleteChat(routeChat.id).then(
              () => {
                replace("/(tabs)");
              },
              () => {
                setIsDeletingRouteChat(false);
              },
            );
          },
        },
      ],
    );
  };

  const handleBackToChats = () => {
    replace("/(tabs)");
  };

  const handleStartNewChat = () => {
    if (isResolving) {
      return;
    }
    setIsResolving(true);
    createChat()
      .then((chat) => {
        // A successful manual create also proves storage recovered — clear the
        // auto-create guards so future effect-driven cycles start fresh.
        lastAttemptedRef.current = null;
        createAttemptsRef.current = 0;
        setCurrentChat(chat);
        replace({
          pathname: "/chat/[threadId]",
          params: { threadId: chat.id },
        });
      })
      .catch((error) => {
        devWarn("[ChatRoute] Failed to create replacement chat", error);
      })
      .finally(() => setIsResolving(false));
  };

  return (
    <>
      <Stack.Screen.Title>
        {routeChat ? displayChatTitle(routeChat.title, t) : ""}
      </Stack.Screen.Title>
      {routeChat ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Menu icon="ellipsis.circle">
            <Stack.Toolbar.MenuAction
              icon="square.and.arrow.up"
              onPress={handleShare}
            >
              {t("screen.chat.messageActions.share")}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon="trash"
              destructive
              onPress={handleClearChat}
            >
              {t("common.clear")}
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}
      {isMissingRouteChat ? (
        <Form.List
          testID="chat-route-missing"
          navigationTitle={t("screen.chat.missing.navigationTitle")}
        >
          <Form.Section>
            <EmptyState
              title={t("screen.chat.missing.title")}
              description={t("screen.chat.missing.description")}
              iconType="error"
              actionLabel={t("screen.chat.missing.startNew")}
              onAction={handleStartNewChat}
              testID="chat-route-missing-state"
            />
          </Form.Section>
          <Form.Section>
            <Form.Item
              testID="chat-route-back-to-chats"
              title={t("screen.chat.missing.backToChats")}
              onPress={handleBackToChats}
              showChevron
            />
          </Form.Section>
        </Form.List>
      ) : (
        <Link.AppleZoomTarget>
          <Chat />
        </Link.AppleZoomTarget>
      )}
    </>
  );
}
