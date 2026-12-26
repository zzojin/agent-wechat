import { isNativeTombstone, type NativeMessage, type NativePage } from "@agent-wechat/shared";
import { messageDate } from "../message-time.ts";

type Page = Pick<NativePage<NativeMessage>, "items" | "nextCursor">;

/** What has been read so far from one sender, oldest first. */
export type NoticeSource = { items: NativeMessage[]; nextCursor: string | null };

export const noticeTime = (message: NativeMessage) => messageDate(message.createdAt).getTime();
const byTime = (a: NativeMessage, b: NativeMessage) => noticeTime(a) - noticeTime(b) || a.id.localeCompare(b.id, undefined, { numeric: true });

const liveRows = (page: Page) => page.items.filter((item) => !isNativeTombstone(item)) as NativeMessage[];

function merge(rows: NativeMessage[], page: Page): NativeMessage[] {
  const merged = new Map(rows.map((row) => [row.id, row]));
  for (const item of page.items) {
    if (isNativeTombstone(item)) merged.delete(item.id);
    else merged.set(item.id, item);
  }
  return [...merged.values()].sort(byTime);
}

/** Adds the page before a source's oldest row. */
export function addOlderPage(source: NoticeSource, page: Page): NoticeSource {
  return { items: merge(source.items, page), nextCursor: page.nextCursor };
}

/**
 * Adds a sender's newest page. It replaces the rows it covers, so one deleted since is
 * dropped. When it repeats none of them and has more behind it, rows between the two are
 * missing, so the source starts over from it.
 */
export function addNewestPage(source: NoticeSource | undefined, page: Page): NoticeSource {
  const rows = liveRows(page);
  const ids = new Set(rows.map((row) => row.id));
  if (!source || !page.nextCursor || !source.items.some((row) => ids.has(row.id))) return { items: merge([], page), nextCursor: page.nextCursor };
  const from = Math.min(...rows.map(noticeTime));
  return {
    items: merge(
      source.items.filter((row) => noticeTime(row) <= from),
      page,
    ),
    nextCursor: source.nextCursor,
  };
}

/**
 * Merges the senders into one timeline, oldest first. A sender with unread pages may
 * still have notices older than its oldest row, so nothing before the newest such row
 * is shown yet; `next` is the sender whose next page moves that limit back.
 */
export function noticeTimeline(sources: ReadonlyMap<string, NoticeSource>): { items: NativeMessage[]; next: string | null } {
  let from = Number.NEGATIVE_INFINITY;
  let next: string | null = null;
  for (const [id, source] of sources) {
    if (!source.nextCursor) continue;
    // A sender whose pages held no rows yet can't say where its notices start.
    const oldest = source.items.length ? noticeTime(source.items[0]) : Number.NEGATIVE_INFINITY;
    if (next === null || oldest > from) {
      from = oldest;
      next = id;
    }
  }
  const items = [...sources.values()].flatMap((source) => source.items.filter((item) => noticeTime(item) >= from));
  return { items: items.sort(byTime), next };
}
