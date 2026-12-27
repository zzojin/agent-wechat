import { useEffect, useRef, type RefObject } from "react";

const LONG_PRESS_MS = 500;
/** How far a finger may drift before the touch counts as scrolling. */
const MOVE_LIMIT_PX = 10;

/**
 * Calls `onLongPress` when a finger rests on the element. iOS Safari sends no `contextmenu` for a
 * long press. A browser that does send one (Android) opens the menu from that event instead.
 *
 * After a long press the rest of the touch is kept from the page: lifting the finger doesn't click
 * the element or the menu now under it, and moving it doesn't scroll or pull to refresh.
 */
export function useLongPress(element: RefObject<HTMLElement | null>, onLongPress: (point: { x: number; y: number }) => void) {
  const callback = useRef(onLongPress);
  callback.current = onLongPress;
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start = { x: 0, y: 0 };
    let pressed = false;
    const cancel = () => clearTimeout(timer);
    const touchStart = (event: TouchEvent) => {
      cancel();
      pressed = false;
      if (event.touches.length !== 1) return;
      start = { x: event.touches[0].clientX, y: event.touches[0].clientY };
      timer = setTimeout(() => {
        pressed = true;
        callback.current(start);
      }, LONG_PRESS_MS);
    };
    const touchMove = (event: TouchEvent) => {
      if (pressed) {
        event.stopPropagation();
        if (event.cancelable) event.preventDefault();
        return;
      }
      const { clientX, clientY } = event.targetTouches[0];
      if (Math.hypot(clientX - start.x, clientY - start.y) > MOVE_LIMIT_PX) cancel();
    };
    const touchEnd = (event: TouchEvent) => {
      cancel();
      if (pressed && event.cancelable) event.preventDefault();
    };
    const contextMenu = () => {
      cancel();
      pressed = true;
    };
    target.addEventListener("touchstart", touchStart, { passive: true });
    target.addEventListener("touchmove", touchMove, { passive: false });
    target.addEventListener("touchend", touchEnd, { passive: false });
    target.addEventListener("touchcancel", cancel);
    target.addEventListener("contextmenu", contextMenu);
    return () => {
      cancel();
      target.removeEventListener("touchstart", touchStart);
      target.removeEventListener("touchmove", touchMove);
      target.removeEventListener("touchend", touchEnd);
      target.removeEventListener("touchcancel", cancel);
      target.removeEventListener("contextmenu", contextMenu);
    };
  }, [element]);
}
