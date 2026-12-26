import { NativeApiError, type NativeMessage, type NativeThread } from "@agent-wechat/shared";
import { t } from "../i18n.ts";
import { type HubSession, readableError } from "../session.ts";
import { threadBadgeCount } from "../thread-preview.ts";
import { addNewestPage, addOlderPage, type NoticeSource, noticeTime, noticeTimeline } from "./service-notices.ts";

const PAGE = 40;
const REOPEN_PAGE = 100;
const READ_ATTEMPTS = 3;

export type ServiceNoticesState = {
  /** The merged notices, oldest first. */
  items: NativeMessage[];
  hasOlder: boolean;
  loading: boolean;
  loadingOlder: boolean;
  error: string;
};

type Sender = {
  thread: NativeThread;
  source?: NoticeSource;
  /** The last message the loaded newest page was read for. */
  loadedFor?: string;
  request: number;
  /** Whether its newest page is being read. */
  loading: boolean;
  /** Counts edits and recalls, so a page read before one isn't used after it. */
  changes: number;
  /** Whether rows older than the newest page may be out of date, so the next load starts over. */
  restart: boolean;
  error: string;
  /** Why its unread count couldn't be cleared, and the last message that was tried. */
  readFailure?: { latest: string; error: string };
};

type Session = Pick<HubSession, "client" | "onEvent" | "onEventGap" | "refreshConversations">;

const apiCode = (error: unknown) => (error instanceof NativeApiError ? error.code : undefined);
const latestId = (thread: NativeThread) => thread.lastMessage?.id ?? "";

/** Loads every notice sender of one account, keeps them current and clears what has been seen. */
export class ServiceNotices {
  private senders = new Map<string, Sender>();
  private listeners = new Set<() => void>();
  private value: ServiceNoticesState = { items: [], hasOlder: false, loading: true, loadingOlder: false, error: "" };
  private running = false;
  private loadingOlder = false;
  private olderError = "";
  private acknowledging = false;
  /** Whether something changed while senders were being acknowledged. */
  private acknowledgeAgain = false;
  private session: Session;
  private account: string;

  constructor(session: Session, account: string) {
    this.session = session;
    this.account = account;
  }

  snapshot = (): ServiceNoticesState => this.value;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Follows edits, recalls and missed events until the returned function is called. */
  start = (): (() => void) => {
    this.running = true;
    const stops = [
      this.session.onEvent((event, account) => {
        if (account !== this.account || (event.kind !== "message.updated" && event.kind !== "message.recalled")) return;
        for (const sender of this.senders.values()) {
          if (typeof event.data.threadId === "string" && event.data.threadId !== sender.thread.id) continue;
          sender.changes++;
          if (sender.loading) void this.load(sender);
        }
        if (typeof event.data.messageId === "string") void this.reread(event.data.messageId, event.data.removed === true);
      }),
      this.session.onEventGap((account) => {
        if (account !== this.account) return;
        for (const sender of this.senders.values()) {
          sender.changes++;
          sender.restart = true;
          void this.load(sender);
        }
      }),
    ];
    return () => {
      this.running = false;
      for (const stop of stops) stop();
    };
  };

  private publish(): void {
    const sources = new Map([...this.senders].flatMap(([id, { source }]) => (source ? [[id, source] as const] : [])));
    const { items: rows, next } = noticeTimeline(sources);
    const shown = this.value.items;
    // The same rows keep the same list, so a view can tell when they change.
    const items = rows.length === shown.length && rows.every((row, index) => row === shown[index]) ? shown : rows;
    const senders = [...this.senders.values()];
    this.value = {
      items,
      hasOlder: next !== null,
      loading: senders.some((sender) => !sender.source && !sender.error),
      loadingOlder: this.loadingOlder,
      error: senders.find((sender) => sender.error)?.error || this.olderError || senders.find((sender) => sender.readFailure)?.readFailure?.error || "",
    };
    for (const listener of this.listeners) listener();
  }

  /** Takes the folder's current senders and reads those with a new latest message, or more unread than before. */
  update(threads: readonly NativeThread[]): void {
    const present = new Set(threads.map((thread) => thread.id));
    for (const id of this.senders.keys()) if (!present.has(id)) this.senders.delete(id);
    for (const thread of threads) {
      const sender = this.senders.get(thread.id) ?? { thread, request: 0, loading: false, changes: 0, restart: false, error: "" };
      const arrived = threadBadgeCount(thread) > threadBadgeCount(sender.thread);
      sender.thread = thread;
      this.senders.set(thread.id, sender);
      if (arrived || sender.loadedFor !== latestId(thread)) void this.load(sender);
    }
    this.publish();
  }

  private isCurrent(sender: Sender): boolean {
    return this.running && this.senders.get(sender.thread.id) === sender;
  }

  private async load(sender: Sender): Promise<void> {
    const request = ++sender.request;
    sender.loading = true;
    sender.loadedFor = latestId(sender.thread);
    try {
      const page = await this.session.client.messages(this.account, sender.thread.id, { limit: PAGE });
      if (sender.request !== request || !this.isCurrent(sender)) return;
      sender.source = addNewestPage(sender.restart ? undefined : sender.source, page);
      sender.restart = false;
      sender.error = "";
      sender.loading = false;
    } catch (error) {
      if (sender.request !== request || !this.isCurrent(sender)) return;
      sender.loadedFor = undefined;
      sender.error = readableError(error);
      sender.loading = false;
    }
    this.publish();
  }

  private async reread(messageId: string, removed: boolean): Promise<void> {
    const sender = [...this.senders.values()].find((item) => item.source?.items.some((row) => row.id === messageId));
    if (!sender) return;
    let message: NativeMessage | null = null;
    if (!removed) {
      try {
        message = await this.session.client.message(this.account, messageId);
      } catch (error) {
        if (!(error instanceof NativeApiError && error.status === 404)) {
          sender.error = readableError(error);
          sender.restart = true;
          this.publish();
          return;
        }
      }
    }
    if (!sender.source || !this.isCurrent(sender)) return;
    const items = sender.source.items.flatMap((row) => (row.id !== messageId ? [row] : message ? [message] : []));
    sender.source = { ...sender.source, items };
    this.publish();
  }

  /** Tries again whatever failed. */
  retry(): void {
    this.olderError = "";
    for (const sender of this.senders.values()) {
      sender.readFailure = undefined;
      if (sender.error) void this.load(sender);
    }
    this.publish();
  }

  /** Reads back until an earlier notice appears or there are none. */
  async loadOlder(): Promise<void> {
    if (this.loadingOlder) return;
    this.loadingOlder = true;
    this.olderError = "";
    this.publish();
    const first = this.value.items[0]?.id;
    try {
      while (this.running && this.value.hasOlder && this.value.items[0]?.id === first) {
        const sources = new Map([...this.senders].flatMap(([id, { source }]) => (source ? [[id, source] as const] : [])));
        const sender = this.senders.get(noticeTimeline(sources).next ?? "");
        if (!sender?.source) break;
        await this.readOlder(sender, sender.source);
        this.publish();
      }
    } catch (error) {
      this.olderError = readableError(error);
    }
    this.loadingOlder = false;
    this.publish();
  }

  private async readOlder(sender: Sender, source: NoticeSource): Promise<void> {
    const { changes } = sender;
    try {
      const page = await this.session.client.messages(this.account, sender.thread.id, { cursor: source.nextCursor!, limit: PAGE });
      if (sender.changes !== changes) return;
      // A newest page may have started this sender over meanwhile; then this page no longer adjoins it.
      if (sender.source?.nextCursor === source.nextCursor) sender.source = addOlderPage(sender.source, page);
    } catch (error) {
      if (apiCode(error) !== "pagination_cursor_expired") throw error;
      await this.reopen(sender, source);
    }
  }

  /** The hub drops old page views. Reads the sender again from its newest page to just past its oldest row. */
  private async reopen(sender: Sender, source: NoticeSource): Promise<void> {
    const { changes } = sender;
    const oldest = source.items.length ? noticeTime(source.items[0]) : Number.POSITIVE_INFINITY;
    let fresh: NoticeSource = { items: [], nextCursor: null };
    do {
      const page = await this.session.client.messages(this.account, sender.thread.id, {
        ...(fresh.nextCursor && { cursor: fresh.nextCursor }),
        limit: REOPEN_PAGE,
      });
      fresh = addOlderPage(fresh, page);
    } while (this.running && fresh.nextCursor && !(fresh.items.length && noticeTime(fresh.items[0]) < oldest));
    if (sender.source && sender.changes === changes) sender.source = addOlderPage(sender.source, fresh);
  }

  /**
   * Clears the unread count of each sender whose latest notice is in the timeline, while
   * `seen` holds. The hub's read version changes with every write to the profile, so
   * senders go one at a time, each at a version read just before.
   */
  async acknowledge(seen: () => boolean): Promise<void> {
    if (this.acknowledging) {
      this.acknowledgeAgain = true;
      return;
    }
    this.acknowledging = true;
    try {
      do {
        this.acknowledgeAgain = false;
        await this.acknowledgeOnce(seen);
      } while (this.acknowledgeAgain);
    } finally {
      this.acknowledging = false;
    }
  }

  private async acknowledgeOnce(seen: () => boolean): Promise<void> {
    let cleared = false;
    for (const sender of [...this.senders.values()]) {
      if (!this.running || !seen()) break;
      const latest = latestId(sender.thread);
      // A sender still loading comes round again when its page arrives.
      if (sender.loading || threadBadgeCount(sender.thread) <= 0 || sender.readFailure?.latest === latest || !this.shows(latest)) continue;
      try {
        cleared = (await this.clearUnread(sender, seen)) || cleared;
        sender.readFailure = undefined;
      } catch (error) {
        sender.readFailure = { latest, error: t("session.couldnTClearUnreadStatus", { name: readableError(error) }) };
        this.publish();
      }
    }
    if (cleared && this.running) await this.session.refreshConversations(this.account).catch(() => {});
  }

  private shows(messageId: string): boolean {
    return this.value.items.some((item) => item.id === messageId);
  }

  private async clearUnread(sender: Sender, seen: () => boolean): Promise<boolean> {
    for (let attempt = 1; ; attempt++) {
      const thread = await this.session.client.thread(this.account, sender.thread.id);
      // Something newer than the timeline shows stays unread until it is shown.
      if (!this.isCurrent(sender) || !seen() || threadBadgeCount(thread) <= 0 || !thread.readStateVersion || !this.shows(latestId(thread))) return false;
      try {
        await this.session.client.markRead(this.account, thread.id, thread.readStateVersion);
        return true;
      } catch (error) {
        if (apiCode(error) !== "read_state_conflict" || attempt === READ_ATTEMPTS) throw error;
      }
    }
  }
}
