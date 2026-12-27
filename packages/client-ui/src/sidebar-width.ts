/** The width of the sidebar beside the rail. In a single-pane window, style.css makes it fill the window instead. */

export const MIN_SIDEBAR_WIDTH = 240;
export const MAX_SIDEBAR_WIDTH = 480;
/** Leaves a group chat at least 300 px with its details open, at every width where they sit beside it. */
const MAX_SIDEBAR_SHARE = 0.36;

const STORAGE_KEY = "agentwechat-sidebar-width";

/** The width at the layout breakpoints of style.css until someone drags the sidebar. */
function defaultSidebarWidth(viewportWidth: number): number {
  if (viewportWidth >= 1500) return 330;
  if (viewportWidth > 1150) return 308;
  if (viewportWidth > 980) return 270;
  return 255;
}

export function maxSidebarWidth(viewportWidth: number): number {
  return Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.floor(viewportWidth * MAX_SIDEBAR_SHARE)));
}

/** The width to show: the chosen one as far as the window has room for it, or the default when `chosen` is null. */
export function sidebarWidth(chosen: number | null, viewportWidth: number): number {
  if (chosen === null) return defaultSidebarWidth(viewportWidth);
  return Math.round(Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxSidebarWidth(viewportWidth), chosen)));
}

export function readSidebarWidth(): number | null {
  try {
    const width = Number(globalThis.localStorage?.getItem(STORAGE_KEY));
    return Number.isFinite(width) && width > 0 ? width : null;
  } catch {
    return null;
  }
}

/** Remembers the chosen width on this device; `null` goes back to the default. */
export function saveSidebarWidth(width: number | null): void {
  try {
    if (width === null) globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, String(width));
  } catch {}
}
