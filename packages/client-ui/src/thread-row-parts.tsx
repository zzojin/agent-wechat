import { useSyncExternalStore } from "react";
import { messageDate, threadTime } from "./message-time.ts";

/** An unread mark on the corner of a chat's picture: a number, or a dot without `count`. */
export function UnreadBadge({ label, count }: { label: string; count?: number }) {
  return (
    <span className={count === undefined ? "count is-dot" : "count"} role="img" aria-label={label}>
      {count !== undefined && (count > 99 ? "99+" : count)}
    </span>
  );
}

const dayListeners = new Set<() => void>();
let midnight: ReturnType<typeof setTimeout> | undefined;

const today = () => new Date().toDateString();

function checkDay() {
  clearTimeout(midnight);
  const now = new Date();
  midnight = setTimeout(checkDay, Math.max(1000, new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime()));
  for (const listener of dayListeners) listener();
}

/** One midnight timer for every time shown. A timer runs late after the computer sleeps, so returning to the window checks too. */
function subscribeDay(listener: () => void) {
  dayListeners.add(listener);
  if (dayListeners.size === 1) {
    checkDay();
    window.addEventListener("focus", checkDay);
    document.addEventListener("visibilitychange", checkDay);
  }
  return () => {
    dayListeners.delete(listener);
    if (dayListeners.size > 0) return;
    clearTimeout(midnight);
    window.removeEventListener("focus", checkDay);
    document.removeEventListener("visibilitychange", checkDay);
  };
}

/** When a chat's last message was sent, kept right when the day changes. */
export function ThreadTime({ value }: { value: string | null | undefined }) {
  useSyncExternalStore(subscribeDay, today);
  const text = value ? threadTime(value) : "";
  if (!value || !text) return null;
  return (
    <time className="chat-time" dateTime={messageDate(value).toISOString()}>
      {text}
    </time>
  );
}
