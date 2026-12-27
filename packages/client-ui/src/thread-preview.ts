import {
  isClawBotChat,
  WECHAT_APP_SUBTYPE,
  WECHAT_MESSAGE_TYPE,
  type NativeThread,
  type NativeThreadAvatarMember,
  type NativeMessage,
  type NativeThreadMessage,
} from "@agent-wechat/shared";
import { t } from "./i18n.ts";
import { messagePresentation, recallText } from "./message-presentation.ts";
import { formatSummaryPreview, isKnownSummaryKind } from "./message-summary-text.ts";
import { emojiText } from "./emoji-text.ts";
import { isWeComGroupId } from "./wecom.ts";

export function conversationName(
  id: string,
  displayName: string | null | undefined,
  members: NativeThreadAvatarMember[] | undefined,
  ownUsername?: string | null,
): string {
  if (isClawBotChat(id)) return displayName && displayName !== id ? displayName : t("threadPreview.clawBot");
  if (!id.endsWith("@chatroom")) return displayName || (id === "filehelper" ? t("threadPreview.fileTransfer") : id);
  const savedName = displayName?.trim();
  if (savedName && savedName !== id) return savedName;
  const names = (members ?? [])
    .filter((member) => member.id !== ownUsername)
    .map((member) => {
      const name = member.displayName.trim();
      return name === member.id ? "" : name;
    })
    .filter(Boolean)
    .slice(0, 3);
  const suffix = id.slice(0, -"@chatroom".length).slice(-4);
  return t("threadPreview.groupChatNames", { names: names.length ? names.join(", ") : `…${suffix}` });
}

/** The number on a chat's unread badge, which also counts a chat marked unread by hand. An older hub sends only `unreadCount`. */
export function threadBadgeCount(thread: Pick<NativeThread, "badgeCount" | "unreadCount">): number {
  return Math.max(0, thread.badgeCount ?? thread.unreadCount ?? 0);
}

/** WeChat's own rows for Official Accounts, Service Accounts and service notifications, which the hub classifies as built-in chats. */
const NOTICE_THREADS = new Set(["brandsessionholder", "brandservicesessionholder", "notifymessage", "notification_messages"]);

/**
 * How a chat row marks unread messages, or null when there are none. `badge` is the number on the
 * picture. A chat that doesn't notify (muted, a business account or a service notification) has a
 * dot instead, and its preview starts with `messages` when there are several.
 */
export function unreadMark(
  thread: Pick<NativeThread, "id" | "muted" | "classification" | "unreadCount" | "badgeCount">,
): { badge?: number; messages: number } | null {
  const badge = threadBadgeCount(thread);
  if (badge === 0) return null;
  const messages = thread.unreadCount ?? 0;
  const quiet = thread.muted === true || thread.classification?.category === "business" || NOTICE_THREADS.has(thread.id);
  return quiet ? { messages } : { badge, messages };
}

export function orderThreads(threads: NativeThread[]): NativeThread[] {
  // The hub orders both pinned and ordinary chats. Never rank its saved page again.
  return [...threads];
}

export function messageSummary(message: NativeMessage, senderName: string | null): NativeThreadMessage {
  const kind = messagePresentation(message);
  // A pat line, like a system notice, shows its sentence with no sender name.
  const line = kind === "system" || kind === "pat";
  const text =
    kind === "recalled"
      ? recallText(message)
      : line
        ? message.body || t("threadPreview.systemMessage")
        : (kind === "summary" || kind === "group_note") && message.summary
          ? formatSummaryPreview(message.summary, message.direction)
          : kind === "forwarded"
            ? message.body?.trim() || t("threadPreview.forwardedMessages")
            : ["text", "reply"].includes(kind)
              ? message.body || t("threadPreview.message")
              : kind === "link" && message.type === 49 && message.appMessageType === 51
                ? [t("threadPreview.channelsVideo"), message.link?.description?.trim()].filter(Boolean).join(": ")
                : kind === "link"
                  ? message.link?.title || t("threadPreview.link")
                  : message.type === 48 && message.location
                    ? message.location.name || message.location.address || t("threadPreview.location")
                    : [42, 66, 67].includes(message.type)
                      ? t("threadPreview.sharedContact")
                      : message.type === 50
                        ? t("threadPreview.call")
                        : message.type === 49 && message.appMessageType === 8
                          ? t("threadPreview.sticker")
                          : (
                              {
                                3: t("threadPreview.image"),
                                34: t("threadPreview.voiceMessage"),
                                43: t("threadPreview.video"),
                                47: t("threadPreview.sticker"),
                                48: t("threadPreview.location"),
                                49: t("threadPreview.attachment"),
                                62: t("threadPreview.video"),
                              } as Record<number, string>
                            )[message.type] || t("threadPreview.unsupportedMessage");
  return {
    id: message.id,
    senderId: line ? null : message.senderId,
    senderName: line ? null : senderName,
    direction: line ? null : message.direction,
    type: kind === "recalled" ? 10000 : message.type,
    text: text.replace(/\s+/g, " ").slice(0, 240),
    ...(kind === "summary" && message.summary ? { summary: message.summary } : {}),
    createdAt: message.createdAt,
  };
}

/** What the hub calls a type-49 message whose preview is only its name. */
function appPreview(message: NativeMessage): string | undefined {
  if (message.type !== WECHAT_MESSAGE_TYPE.APP) return undefined;
  switch (messagePresentation(message)) {
    case "media":
      return message.appMessageType === WECHAT_APP_SUBTYPE.STICKER ? "Sticker" : "File";
    case "forwarded":
      return "Chat history";
    case "link":
      return message.link?.title || message.appMessageType === WECHAT_APP_SUBTYPE.CHANNELS_VIDEO ? undefined : "Shared link";
    case "unsupported":
      return "Shared content";
  }
}

/** The chat list's preview of a message that just arrived. It uses the hub's names, so it reads the same after a refresh. */
export function threadMessage(message: NativeMessage, senderName: string | null): NativeThreadMessage {
  const summary = messageSummary(message, senderName);
  return { ...summary, text: appPreview(message) ?? summary.text };
}

/** Message types whose preview is only their name. */
const TYPE_LABELS: Partial<Record<number, () => string>> = {
  [WECHAT_MESSAGE_TYPE.IMAGE]: () => t("threadPreview.labelPhoto"),
  [WECHAT_MESSAGE_TYPE.VOICE]: () => t("threadPreview.labelVoiceMessage"),
  [WECHAT_MESSAGE_TYPE.CONTACT_CARD]: () => t("threadPreview.labelSharedContact"),
  [WECHAT_MESSAGE_TYPE.WECOM_CONTACT_CARD]: () => t("threadPreview.labelSharedContact"),
  [WECHAT_MESSAGE_TYPE.CUSTOMER_SUPPORT_CARD]: () => t("threadPreview.labelSharedContact"),
  [WECHAT_MESSAGE_TYPE.VIDEO]: () => t("threadPreview.labelVideo"),
  [WECHAT_MESSAGE_TYPE.SHORT_VIDEO]: () => t("threadPreview.labelVideo"),
  [WECHAT_MESSAGE_TYPE.STICKER]: () => t("threadPreview.labelSticker"),
  [WECHAT_MESSAGE_TYPE.LOCATION]: () => t("threadPreview.labelLocation"),
  [WECHAT_MESSAGE_TYPE.VOIP_CALL]: () => t("threadPreview.labelCall"),
};

/** The names the hub gives type-49 messages. Other type-49 previews are a reply's text or a link's title. */
const APP_LABELS: Record<string, () => string> = {
  Sticker: () => t("threadPreview.labelSticker"),
  File: () => t("threadPreview.labelFile"),
  "Chat history": () => t("threadPreview.labelForwardedMessages"),
  "Shared link": () => t("threadPreview.labelSharedLink"),
  "Shared content": () => t("threadPreview.labelSharedContent"),
};

// The hub sends these placeholder previews in English; show them in the UI language.
const NOTICE_LABELS: Record<string, () => string> = {
  "Message recalled": () => t("threadPreview.labelMessageRecalled"),
  "System message": () => t("threadPreview.labelSystemMessage"),
  Message: () => t("threadPreview.labelMessage"),
};

function summaryPreview(thread: NativeThread, message: NativeThreadMessage): string {
  let summary = message.summary!;
  // In the account's own row its name is already above the preview.
  if ((summary.kind === "official_account_articles" || summary.kind === "template_notification") && summary.accountName?.trim() === thread.displayName?.trim())
    summary = { ...summary, accountName: undefined };
  const text = formatSummaryPreview(summary, message.direction).replace(/\s+/g, " ").trim().slice(0, 240);
  // The type in brackets isn't an emoji code, though 红包 is also one.
  const label = /^\[[^\]]+\]/.exec(text)?.[0] ?? "";
  return label + emojiText(text.slice(label.length));
}

function messagePreview(message: NativeThreadMessage): string {
  const text = message.text.replace(/\s+/g, " ").trim();
  const label = TYPE_LABELS[message.type] ?? (message.type === WECHAT_MESSAGE_TYPE.APP && Object.hasOwn(APP_LABELS, text) ? APP_LABELS[text] : undefined);
  if (label) return `[${label()}]`;
  return Object.hasOwn(NOTICE_LABELS, text) ? NOTICE_LABELS[text]() : emojiText(text);
}

/** The label at the start of a preview to colour as a reminder: the chat's last message is a transfer or red packet you haven't accepted. */
export function waitingLabel(thread: NativeThread): string | undefined {
  const { direction, summary } = thread.lastMessage ?? {};
  if (direction !== "incoming") return undefined;
  // In a group these may be for someone else.
  if (summary?.kind === "transfer" && !summary.isGroup && (summary.status === "pending" || summary.status === "pending_delayed"))
    return `[${t("messageSummary.transfer")}]`;
  const isGroup = thread.id.endsWith("@chatroom") || isWeComGroupId(thread.id);
  // The hub reports a red packet nobody has opened as unknown.
  if (summary?.kind === "red_packet" && !isGroup && summary.scene === "ordinary" && ["unopened", "unknown"].includes(summary.status))
    return `[${t("messageSummary.redPacket")}]`;
}

export function threadPreview(thread: NativeThread): string {
  const message = thread.lastMessage;
  if (message === null) return t("threadPreview.noMessagesYet");
  if (!message) return t("threadPreview.previewUnavailable");
  const text = isKnownSummaryKind(message.summary) ? summaryPreview(thread, message) : messagePreview(message);
  // A system notice or a pat (拍一拍) line is its sentence alone, with no sender name.
  if (message.type === 10000 || message.type === 10002 || message.summary?.kind === "pat") return text;
  if (message.direction === "outgoing") return t("threadPreview.ownMessage", { text });
  if (thread.kind === "group" || thread.id.endsWith("@chatroom"))
    return t("threadPreview.memberMessage", {
      name: message.senderName || t("threadPreview.member"),
      text,
    });
  return text;
}
