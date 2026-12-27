import { formatLocale, t } from "./i18n.ts";

export function messageDate(value: string | null): Date {
  return new Date(value && /^\d+$/.test(value) ? Number(value) * 1000 : (value ?? 0));
}
export function messageTime(value: string | null): string {
  return value
    ? messageDate(value).toLocaleTimeString(formatLocale(), {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : "";
}

/** A chat list time: the time today, "Yesterday" with the time, the weekday for the rest of a week, and the date. */
export function threadTime(value: string, now = new Date()): string {
  const date = messageDate(value);
  if (Number.isNaN(date.getTime())) return "";
  // Calendar days apart, counted in UTC so that a clock change doesn't make a day short.
  const day = (each: Date) => Date.UTC(each.getFullYear(), each.getMonth(), each.getDate()) / 86_400_000;
  const days = day(now) - day(date);
  if (days === 0) return messageTime(value);
  if (days === 1) return t("moments.timeYesterdayAt", { time: messageTime(value) });
  if (days > 1 && days < 7) return date.toLocaleDateString(formatLocale(), { weekday: "short" });
  return date.toLocaleDateString(formatLocale(), {
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
    month: "2-digit",
    day: "2-digit",
  });
}
