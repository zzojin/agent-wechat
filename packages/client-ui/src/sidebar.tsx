import { useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { t } from "./i18n.ts";
import { MIN_SIDEBAR_WIDTH, maxSidebarWidth, readSidebarWidth, saveSidebarWidth, sidebarWidth } from "./sidebar-width.ts";
import "./sidebar.css";

const KEY_STEP = 24;

function onWindowResize(listener: () => void) {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
}

/**
 * The list column beside the rail. Drag its right edge or use the arrow keys on it to change the
 * width, and double-click it for the default. The width lives here, so a drag doesn't render `children` again.
 */
export function Sidebar({ className = "", children }: { className?: string; children: ReactNode }) {
  const viewportWidth = useSyncExternalStore(onWindowResize, () => window.innerWidth);
  const [chosen, setChosen] = useState(readSidebarWidth);
  const drag = useRef<{ pointer: number; startX: number; startWidth: number; before: number | null; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const width = sidebarWidth(chosen, viewportWidth);

  const choose = (next: number | null) => {
    setChosen(next);
    saveSidebarWidth(next);
  };
  const step = (by: number) => {
    const next = sidebarWidth(width + by, viewportWidth);
    if (next !== width) choose(next);
  };
  const endDrag = (event: PointerEvent<HTMLHRElement>) => {
    const ended = drag.current;
    if (ended?.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    // A click, or a drag the system interrupted, leaves the width as it was.
    if (event.type === "pointerup" && ended.width !== ended.startWidth) choose(ended.width);
    else setChosen(ended.before);
  };

  return (
    <aside className={`sidebar ${className}`} style={{ "--sidebar-width": `${width}px` } as CSSProperties}>
      {children}
      <hr
        className={`sidebar-resizer ${dragging ? "is-dragging" : ""}`}
        aria-orientation="vertical"
        aria-label={t("main.resizeSidebar")}
        aria-valuemin={MIN_SIDEBAR_WIDTH}
        aria-valuemax={maxSidebarWidth(viewportWidth)}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { pointer: event.pointerId, startX: event.clientX, startWidth: width, before: chosen, width };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (drag.current?.pointer !== event.pointerId) return;
          drag.current.width = sidebarWidth(drag.current.startWidth + event.clientX - drag.current.startX, viewportWidth);
          setChosen(drag.current.width);
        }}
        onPointerUp={endDrag}
        onLostPointerCapture={endDrag}
        onDoubleClick={() => choose(null)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          step(event.key === "ArrowRight" ? KEY_STEP : -KEY_STEP);
        }}
      />
    </aside>
  );
}
