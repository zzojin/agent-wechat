import type { NativeThread } from "@agent-wechat/shared";
import { REMINDER_NOTIFICATION_THREADS } from "../message-reminders-helpers.ts";
import { type ChatSidebarItem, threadActivityTime } from "../minimized-groups.ts";
import { threadBadgeCount, threadPreview } from "../thread-preview.ts";

/** Groups that collapse into one row of the unfiltered chat list. */
export const chatFolderIds = ["official", "service", "notices"] as const;
export type ChatFolderId = (typeof chatFolderIds)[number];

/** WeChat Pay's account ID and its alias. It always keeps its own row. */
const WECHAT_PAY_IDS: ReadonlySet<string> = new Set(["gh_3dfda90e39d6", "wxzhifu"]);

export function isChatFolderId(value: string): value is ChatFolderId {
  return (chatFolderIds as readonly string[]).includes(value);
}

/** The folder a chat belongs to, or null for a chat that keeps its own row. */
export function chatFolder(thread: Pick<NativeThread, "id" | "classification" | "muted" | "pinned" | "folded">): ChatFolderId | null {
  if (WECHAT_PAY_IDS.has(thread.id) || thread.pinned === true || thread.folded === true) return null;
  // WeChat's own notices, and Mini Programs, which deliver theirs from `gh_…@app`.
  if (REMINDER_NOTIFICATION_THREADS.has(thread.id) || thread.id.endsWith("@app")) return "notices";
  if (thread.classification?.category !== "business") return null;
  const kind = thread.classification.businessKind;
  if (kind === "official_account" || kind === "photo_account") return "official";
  // The hub reports a mute state only for followed accounts. WeChat shows what a
  // Service Account you don't follow sends you under Service Notifications.
  return thread.muted == null ? "notices" : "service";
}

export function chatFolderThreads(threads: readonly NativeThread[], folder: ChatFolderId): NativeThread[] {
  return threads.filter((thread) => chatFolder(thread) === folder);
}

export type ChatFolderEntry = {
  kind: "folder";
  folder: ChatFolderId;
  threads: NativeThread[];
  latest: NativeThread;
  /** Unread messages from chats that aren't muted. */
  unread: number;
  /** Chats with something unread, muted or not. */
  unreadChats: number;
};

export type FolderedSidebarItem = ChatSidebarItem | ChatFolderEntry;

const itemTime = (item: FolderedSidebarItem) => threadActivityTime(item.kind === "thread" ? item.thread : item.latest);

/** Replaces foldered chats with one row per folder, placed by its newest chat and below pinned chats. */
export function withChatFolders(items: readonly ChatSidebarItem[]): FolderedSidebarItem[] {
  const result: FolderedSidebarItem[] = [];
  const folders = new Map<ChatFolderId, NativeThread[]>();
  for (const item of items) {
    const folder = item.kind === "thread" ? chatFolder(item.thread) : null;
    if (item.kind !== "thread" || !folder) result.push(item);
    else folders.set(folder, [...(folders.get(folder) ?? []), item.thread]);
  }
  for (const [folder, threads] of folders) {
    const latest = threads.reduce((newest, thread) => (threadActivityTime(thread) > threadActivityTime(newest) ? thread : newest));
    const entry: ChatFolderEntry = {
      kind: "folder",
      folder,
      threads,
      latest,
      unread: threads.reduce((sum, thread) => sum + (thread.muted === true ? 0 : threadBadgeCount(thread)), 0),
      unreadChats: threads.filter((thread) => threadBadgeCount(thread) > 0).length,
    };
    // A chat without a last message has no time and says nothing about the order.
    const at = result.findIndex((item) => !(item.kind === "thread" && item.thread.pinned === true) && itemTime(item) > 0 && itemTime(item) < itemTime(entry));
    result.splice(at < 0 ? result.length : at, 0, entry);
  }
  return result;
}

/** A notice sender's name. Mini Programs have no saved contact, so theirs comes from their latest card. */
export function noticeSenderName(thread: NativeThread, name: string): string {
  if (name !== thread.id) return name;
  const summary = thread.lastMessage?.summary;
  return (summary?.kind === "template_notification" && summary.accountName?.trim()) || name;
}

/** A folder row's preview text. The row already names the account, so a card shows only its title. */
export function folderPreview(thread: NativeThread): string {
  const summary = thread.lastMessage?.summary;
  const title = summary?.kind === "template_notification" ? summary.title : summary?.kind === "official_account_articles" ? summary.items[0]?.title : undefined;
  return title?.trim() || threadPreview(thread);
}
