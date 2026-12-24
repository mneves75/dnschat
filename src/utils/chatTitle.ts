import { MESSAGE_CONSTANTS } from "../constants/appConstants";
import type { MessageKey } from "../i18n";

/**
 * Stored title of a chat nobody has named. Existing chats on disk carry this
 * exact English string, so it is a storage value, never display copy.
 */
export const UNTITLED_CHAT_TITLE = "New Chat";

export function displayChatTitle(
  title: string,
  t: (key: MessageKey) => string,
): string {
  return title === UNTITLED_CHAT_TITLE
    ? t("screen.glassChatList.untitledChat")
    : title;
}

/** Names a chat after its first message; a chat that has a title keeps it. */
export function titleAfterFirstMessage(
  currentTitle: string,
  content: string,
): string {
  if (currentTitle !== UNTITLED_CHAT_TITLE) return currentTitle;
  // Titles are one line. Spreading keeps an emoji at the cut in one piece.
  const characters = [...content.trim().replace(/\s+/g, " ")];
  const limit = MESSAGE_CONSTANTS.TITLE_MAX_LENGTH;
  return characters.length > limit
    ? `${characters.slice(0, limit).join("")}...`
    : characters.join("");
}
