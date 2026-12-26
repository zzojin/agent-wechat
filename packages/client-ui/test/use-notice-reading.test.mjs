import assert from "node:assert/strict";
import test from "node:test";
import { useNoticeReading } from "../src/chat-folders/use-notice-reading.ts";
import { ensureFakeDom, mountHook } from "./fixtures/react-dom-harness.mjs";

/** A 100-high pane of 50-high notices. */
function fakeScroller(ids) {
  const node = { ids, shown: true, scrollTop: 0, clientHeight: 100 };
  const rowAt = (index) => ({
    dataset: { noticeId: node.ids[index] },
    getBoundingClientRect: () => ({ top: index * 50 - node.scrollTop, bottom: (index + 1) * 50 - node.scrollTop }),
  });
  return Object.defineProperties(node, {
    scrollHeight: { get: () => node.ids.length * 50 },
    getClientRects: { value: () => (node.shown ? [{}] : []) },
    getBoundingClientRect: { value: () => ({ top: 0 }) },
    querySelectorAll: { value: () => node.ids.map((_, index) => rowAt(index)) },
    querySelector: { value: (selector) => (node.ids.includes(selector.split('"')[1]) ? rowAt(node.ids.indexOf(selector.split('"')[1])) : null) },
  });
}

test("the timeline follows new notices only at the bottom, and only then counts as seen", async (t) => {
  ensureFakeDom();
  const saved = [globalThis.ResizeObserver, globalThis.CSS, globalThis.addEventListener, globalThis.removeEventListener];
  t.after(() => {
    [globalThis.ResizeObserver, globalThis.CSS, globalThis.addEventListener, globalThis.removeEventListener] = saved;
  });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.CSS = { escape: (value) => value };
  const listeners = new Map();
  globalThis.addEventListener = (type, listener) => listeners.set(type, listener);
  globalThis.removeEventListener = () => {};
  const page = { focused: true, visibilityState: "visible" };
  document.hasFocus = () => page.focused;
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => page.visibilityState });

  let seen;
  let asked = 0;
  const notices = {
    acknowledge: async (check) => {
      asked++;
      seen = check;
    },
  };
  const node = fakeScroller(["1", "2", "3", "4"]);
  const hook = await mountHook((state) => useNoticeReading(notices, state), { items: [] });
  hook.current().scroller.current = node;
  let state = { items: node.ids };
  await hook.rerender(state);
  assert.deepEqual([node.scrollTop, seen()], [200, true]);

  node.shown = false;
  assert.equal(seen(), false, "hidden by a call");
  node.shown = true;
  page.focused = false;
  assert.equal(seen(), false, "window without focus");
  page.focused = true;
  page.visibilityState = "hidden";
  assert.equal(seen(), false, "hidden window");
  page.visibilityState = "visible";

  node.scrollTop = 60;
  hook.current().onScroll();
  assert.equal(seen(), false, "scrolled up");
  // Two older notices above and a new one below: the row being read stays where it was.
  node.ids = ["x", "y", "1", "2", "3", "4", "5"];
  state = { items: node.ids };
  await hook.rerender(state);
  assert.deepEqual([node.scrollTop, seen()], [160, false]);

  // A count can change while the rows don't.
  const before = asked;
  await hook.rerender({ ...state });
  assert.equal(asked, before + 1);
  listeners.get("focus")();
  assert.equal(asked, before + 2, "coming back to the window");
  await hook.unmount();
});
