import { formatLocale, t } from "./i18n.ts";
import { type ConversationEntry, entryCreatedAt, entryLastCreatedAt } from "./media-groups.ts";
import { messageDate, messageTime } from "./message-time.ts";

const LINE_INTERVAL_MS = 5 * 60_000;

/**
 * The entries with a time line above them: the first, one on another day than the entry before it,
 * and one five minutes or more after the entry or the line before it.
 *
 * `skipped` keeps the entries found to need no line. Loading older messages moves the first line,
 * and counting five minutes from there again would move every line already on screen.
 */
export function timeLines(entries: readonly ConversationEntry[], skipped: Set<string>): Set<string> {
  const lines = new Set<string>();
  let previous: Date | null = null;
  let line = 0;
  for (const entry of entries) {
    const createdAt = entryCreatedAt(entry);
    const date = messageDate(createdAt);
    const time = date.getTime();
    if (!createdAt || Number.isNaN(time)) continue;
    const apart = !previous || date.toDateString() !== previous.toDateString() || time - previous.getTime() >= LINE_INTERVAL_MS;
    if (apart || (!skipped.has(entry.id) && time - line >= LINE_INTERVAL_MS)) {
      lines.add(entry.id);
      line = time;
    } else skipped.add(entry.id);
    previous = messageDate(entryLastCreatedAt(entry));
  }
  return lines;
}

/** The time today, "Yesterday" or the weekday with the time in the week before, and the date with the time for older messages. */
export function timeLineText(value: string, today: Date): string {
  const date = messageDate(value);
  const time = messageTime(value);
  // Calendar days apart, counted in UTC so that a clock change doesn't make a day short.
  const day = (each: Date) => Date.UTC(each.getFullYear(), each.getMonth(), each.getDate()) / 86_400_000;
  const days = day(today) - day(date);
  if (days === 0) return time;
  if (days === 1) return t("moments.timeYesterdayAt", { time });
  const format: Intl.DateTimeFormatOptions =
    days > 1 && days < 7 ? { weekday: "long" } : { year: date.getFullYear() === today.getFullYear() ? undefined : "numeric", month: "long", day: "numeric" };
  return `${date.toLocaleDateString(formatLocale(), format)} ${time}`;
}
