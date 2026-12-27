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

/** Calendar days from `date` to `today`, counted in UTC so that a clock change doesn't make a day short. */
function daysAgo(date: Date, today: Date): number {
  const day = (each: Date) => Date.UTC(each.getFullYear(), each.getMonth(), each.getDate()) / 86_400_000;
  return day(today) - day(date);
}

/** Whether a time line shows its year: a message from an earlier year that is more than six days old. */
function showsYear(date: Date, today: Date): boolean {
  const days = daysAgo(date, today);
  return (days < 0 || days > 6) && date.getFullYear() !== today.getFullYear();
}

/** The time today, "Yesterday" or the weekday with the time in the week before, and the date with the time for older messages. */
export function timeLineText(value: string, today: Date): string {
  const date = messageDate(value);
  const time = messageTime(value);
  const days = daysAgo(date, today);
  if (days === 0) return time;
  if (days === 1) return t("moments.timeYesterdayAt", { time });
  const format: Intl.DateTimeFormatOptions =
    days > 1 && days < 7 ? { weekday: "long" } : { year: showsYear(date, today) ? "numeric" : undefined, month: "long", day: "numeric" };
  return `${date.toLocaleDateString(formatLocale(), format)} ${time}`;
}

/** Whether pressing a time line shows its weekday. The official client leaves one that shows its year as it is. */
export function timeLineOpens(value: string, today: Date): boolean {
  return !showsYear(messageDate(value), today);
}

/** An opened time line: the date and weekday with the time. */
export function timeLineDetail(value: string): string {
  const date = messageDate(value);
  const parts = new Intl.DateTimeFormat(formatLocale(), { month: "long", day: "numeric", weekday: "long" }).formatToParts(date);
  // Chinese puts no space before the weekday; the official client does.
  const day = parts.map((part, index) => (part.type === "weekday" && index > 0 ? ` ${part.value}` : part.value)).join("");
  return `${day} ${messageTime(value)}`;
}
