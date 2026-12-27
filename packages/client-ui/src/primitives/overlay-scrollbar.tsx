import { useLayoutEffect, useRef } from "react";
import "./overlay-scrollbar.css";

/** Space between the thumb and the ends of the scroller. */
const EDGE = 1;
const MIN_THUMB = 36;
/** How long the thumb stays after scrolling without the pointer over the scroller. */
const LINGER_MS = 1000;

/** Where the thumb sits on its track, or null when there is nothing to scroll. */
export function scrollThumb({ clientHeight, scrollHeight, scrollTop }: Pick<HTMLElement, "clientHeight" | "scrollHeight" | "scrollTop">) {
  const track = clientHeight - 2 * EDGE;
  const range = scrollHeight - clientHeight;
  if (range <= 0 || track <= MIN_THUMB) return null;
  const size = Math.max(MIN_THUMB, Math.round((track * clientHeight) / scrollHeight));
  const travel = track - size;
  return { track, size, travel, range, top: travel * Math.max(0, Math.min(1, scrollTop / range)) };
}

/** Keeps the thumb in place and handles presses on the track. Returns `place` and what undoes it. */
function connect(root: HTMLElement, track: HTMLElement, thumb: HTMLElement, scroller: HTMLElement) {
  let drag: { pointer: number; grab: number } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const place = () => {
    const box = scrollThumb(scroller);
    track.hidden = !box;
    if (!box) return;
    track.style.height = `${box.track}px`;
    thumb.style.height = `${box.size}px`;
    thumb.style.transform = `translateY(${box.top}px)`;
  };
  const scrolled = () => {
    place();
    root.dataset.scrolling = "true";
    clearTimeout(timer);
    timer = setTimeout(() => delete root.dataset.scrolling, LINGER_MS);
  };
  const pointOnTrack = (event: PointerEvent) => event.clientY - track.getBoundingClientRect().top;
  const move = (event: PointerEvent) => {
    const box = scrollThumb(scroller);
    if (box && drag?.pointer === event.pointerId) scroller.scrollTop = ((pointOnTrack(event) - drag.grab) / box.travel) * box.range;
  };
  // A finger on a touch screen beside the mouse scrolls the list as it does elsewhere.
  const press = (event: PointerEvent) => {
    const box = scrollThumb(scroller);
    if (event.button !== 0 || event.pointerType === "touch" || drag || !box) return;
    const onThumb = pointOnTrack(event) - box.top;
    // Off the thumb, its middle comes to the pointer, which can then drag it on.
    drag = { pointer: event.pointerId, grab: onThumb >= 0 && onThumb <= box.size ? onThumb : box.size / 2 };
    track.setPointerCapture(event.pointerId);
    root.dataset.dragging = "true";
    move(event);
  };
  const release = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return;
    drag = null;
    delete root.dataset.dragging;
  };
  // Like a system scrollbar, a press leaves the focus and the selection where they are.
  const keepFocus = (event: MouseEvent) => event.preventDefault();

  const listening = new AbortController();
  const { signal } = listening;
  const resized = new ResizeObserver(place);
  resized.observe(scroller);
  scroller.addEventListener("scroll", scrolled, { passive: true, signal });
  scroller.addEventListener("pointerenter", place, { signal });
  track.addEventListener("mousedown", keepFocus, { signal });
  track.addEventListener("pointerdown", press, { signal });
  track.addEventListener("pointermove", move, { signal });
  track.addEventListener("pointerup", release, { signal });
  track.addEventListener("lostpointercapture", release, { signal });
  return {
    place,
    disconnect: () => {
      clearTimeout(timer);
      resized.disconnect();
      listening.abort();
    },
  };
}

/**
 * A thin scrollbar that floats over the right margin of a vertical scroller, so it takes no width. It shows
 * while the pointer is over the scroller or it scrolls. A press on the track scrolls to that point, whatever
 * the system's own scrollbars do. The scroller itself stays native, so this one is hidden from screen readers.
 *
 * Render it as the first child of the scroller, and give the scroller the class `ui-overlay-scroller`.
 */
export function OverlayScrollbar() {
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const connection = useRef<ReturnType<typeof connect> | null>(null);
  useLayoutEffect(() => {
    if (!root.current?.parentElement || !track.current || !thumb.current) return;
    connection.current = connect(root.current, track.current, thumb.current, root.current.parentElement);
    return () => connection.current?.disconnect();
  }, []);
  // The scroller's content changes when its owner renders, which renders this too.
  useLayoutEffect(() => connection.current?.place());
  return (
    <div ref={root} className="ui-overlay-scrollbar" aria-hidden="true">
      <div ref={track} className="ui-overlay-scrollbar-track">
        <div ref={thumb} className="ui-overlay-scrollbar-thumb" />
      </div>
    </div>
  );
}
