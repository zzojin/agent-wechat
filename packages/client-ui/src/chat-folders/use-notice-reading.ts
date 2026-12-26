import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { ServiceNotices, ServiceNoticesState } from "./service-notices-store.ts";

const AT_BOTTOM = 24;

/** Keeps the reading place as rows change, and clears unread counts once the newest notices are on screen. */
export function useNoticeReading(notices: Pick<ServiceNotices, "acknowledge">, state: ServiceNoticesState) {
  const scroller = useRef<HTMLDivElement>(null);
  const place = useRef<{ atBottom: boolean; anchor?: { id: string; top: number } }>({ atBottom: true });

  const settle = useCallback(() => {
    const node = scroller.current;
    if (!node) return;
    const { atBottom, anchor } = place.current;
    if (atBottom) node.scrollTop = node.scrollHeight;
    else if (anchor) {
      const row = node.querySelector(`[data-notice-id="${CSS.escape(anchor.id)}"]`);
      if (row) node.scrollTop += row.getBoundingClientRect().top - node.getBoundingClientRect().top - anchor.top;
    }
  }, []);
  const acknowledge = useCallback(() => {
    void notices.acknowledge(() => {
      // An open call hides this pane without unmounting it.
      const onScreen = (scroller.current?.getClientRects().length ?? 0) > 0;
      return onScreen && place.current.atBottom && document.visibilityState === "visible" && document.hasFocus();
    });
  }, [notices]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the rows change
  useLayoutEffect(settle, [state.items]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on every update, because a count can change while the rows don't
  useEffect(acknowledge, [state]);
  useEffect(() => {
    const resized = new ResizeObserver(() => {
      settle();
      acknowledge();
    });
    if (scroller.current) resized.observe(scroller.current);
    window.addEventListener("focus", acknowledge);
    return () => {
      resized.disconnect();
      window.removeEventListener("focus", acknowledge);
    };
  }, [settle, acknowledge]);

  const onScroll = () => {
    const node = scroller.current;
    if (!node) return;
    const top = node.getBoundingClientRect().top;
    const row = [...node.querySelectorAll<HTMLElement>("[data-notice-id]")].find((item) => item.getBoundingClientRect().bottom > top);
    place.current = {
      atBottom: node.scrollHeight - node.clientHeight - node.scrollTop <= AT_BOTTOM,
      anchor: row && { id: row.dataset.noticeId!, top: row.getBoundingClientRect().top - top },
    };
    acknowledge();
  };
  return { scroller, onScroll };
}
