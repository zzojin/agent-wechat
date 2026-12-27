import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { ensureFakeDom } from "./fixtures/react-dom-harness.mjs";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export {};" };
    if (url.endsWith(".tsx")) {
      const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
        fileName: fileURLToPath(url),
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: "module", shortCircuit: true, source: outputText };
    }
    return nextLoad(url, context);
  },
});

const { OverlayScrollbar, scrollThumb } = await import("../src/primitives/overlay-scrollbar.tsx");

const doc = ensureFakeDom();
Object.defineProperty(globalThis.HTMLElement.prototype, "parentElement", {
  get() {
    return this.parentNode;
  },
});
let observed = 0;
globalThis.ResizeObserver = class {
  observe() {
    observed += 1;
  }
  disconnect() {
    observed -= 1;
  }
};

test("the thumb shows how much is in view and where, and stays big enough to grab", () => {
  assert.deepEqual(scrollThumb({ clientHeight: 502, scrollHeight: 2008, scrollTop: 0 }), { track: 500, size: 125, travel: 375, range: 1506, top: 0 });
  assert.equal(scrollThumb({ clientHeight: 502, scrollHeight: 2008, scrollTop: 753 }).top, 187.5);
  assert.equal(scrollThumb({ clientHeight: 502, scrollHeight: 2008, scrollTop: 1506 }).top, 375);
  assert.equal(scrollThumb({ clientHeight: 502, scrollHeight: 80_000, scrollTop: 0 }).size, 36);
  assert.equal(scrollThumb({ clientHeight: 502, scrollHeight: 2008, scrollTop: -40 }).top, 0, "while the list bounces at its top");
});

test("a list that fits has no scrollbar", () => {
  assert.equal(scrollThumb({ clientHeight: 502, scrollHeight: 502, scrollTop: 0 }), null);
  assert.equal(scrollThumb({ clientHeight: 0, scrollHeight: 0, scrollTop: 0 }), null);
});

/** A list of 2008 px in a view of 502 px, whose track starts 101 px down the page. */
async function mount() {
  const scroller = doc.createElement("div");
  doc.body.appendChild(scroller);
  Object.assign(scroller, { clientHeight: 502, scrollHeight: 2008, scrollTop: 0 });
  const listeners = new Map();
  scroller.addEventListener = (type, listener, options) => {
    listeners.set(type, listener);
    options?.signal?.addEventListener("abort", () => listeners.delete(type));
  };
  const root = createRoot(scroller);
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const element = create(tag);
    const handlers = {};
    Object.assign(element, {
      handlers,
      dataset: {},
      addEventListener: (type, listener, options) => {
        handlers[type] = listener;
        options?.signal?.addEventListener("abort", () => delete handlers[type]);
      },
      setPointerCapture: (pointer) => {
        element.captured = pointer;
      },
      getBoundingClientRect: () => ({ top: 101 }),
    });
    return element;
  };
  const render = () => act(async () => root.render(createElement(OverlayScrollbar)));
  await render();
  doc.createElement = create;
  const bar = scroller.firstChild;
  const track = bar.firstChild;
  const pointer = (type, clientY, init = {}) => track.handlers[type]({ pointerId: 1, button: 0, clientY, preventDefault() {}, ...init });
  return { scroller, bar, track, thumb: track.firstChild, listeners, pointer, render, unmount: () => act(async () => root.unmount()) };
}

test("a press on the track brings the thumb's middle to the pointer, which can drag it on", async () => {
  const { scroller, bar, track, pointer, unmount } = await mount();
  pointer("pointerdown", 101 + 250);
  assert.equal(track.captured, 1, "the drag goes on outside the track");
  assert.equal(scroller.scrollTop, 753);
  assert.equal(bar.dataset.dragging, "true");
  pointer("pointermove", 101 + 437.5);
  assert.equal(scroller.scrollTop, 1506);
  pointer("pointerup", 101 + 437.5);
  pointer("pointermove", 101);
  assert.equal(scroller.scrollTop, 1506, "letting go ends the drag");
  assert.equal(bar.dataset.dragging, undefined);
  await unmount();
});

test("a press on the thumb doesn't move the list until the pointer does", async () => {
  const { scroller, pointer, unmount } = await mount();
  scroller.scrollTop = 753;
  pointer("pointerdown", 101 + 200);
  assert.equal(scroller.scrollTop, 753);
  pointer("pointermove", 101 + 275);
  assert.equal(scroller.scrollTop, 753 + (75 / 375) * 1506);
  pointer("lostpointercapture", 0);
  pointer("pointerdown", 101 + 10, { button: 2 });
  assert.equal(scroller.scrollTop, 753 + (75 / 375) * 1506, "only the primary button scrolls");
  await unmount();
});

test("a finger scrolls the list itself, and a second pointer doesn't take over a drag", async () => {
  const { scroller, pointer, unmount } = await mount();
  pointer("pointerdown", 101 + 250, { pointerType: "touch" });
  assert.equal(scroller.scrollTop, 0);
  pointer("pointerdown", 101 + 250);
  pointer("pointerdown", 101, { pointerId: 2 });
  pointer("pointermove", 101, { pointerId: 2 });
  assert.equal(scroller.scrollTop, 753);
  await unmount();
});

test("a press keeps the focus where it is", async () => {
  const { track, unmount } = await mount();
  let prevented = false;
  track.handlers.mousedown({ preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  await unmount();
});

test("the thumb follows scrolling and new rows, and shows for a moment after scrolling", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  const { scroller, bar, track, thumb, listeners, render, unmount } = await mount();
  assert.equal(thumb.style.transform, "translateY(0px)");
  assert.equal(bar.getAttribute("aria-hidden"), "true");
  scroller.scrollTop = 1506;
  listeners.get("scroll")();
  assert.equal(thumb.style.transform, "translateY(375px)");
  assert.equal(bar.dataset.scrolling, "true");
  mock.timers.tick(600);
  listeners.get("scroll")();
  mock.timers.tick(999);
  assert.equal(bar.dataset.scrolling, "true", "counts from the last scroll");
  mock.timers.tick(1);
  assert.equal(bar.dataset.scrolling, undefined);
  scroller.scrollHeight = 4016;
  await render();
  assert.equal(thumb.style.height, "63px");
  scroller.scrollHeight = 400;
  await render();
  assert.equal(track.hidden, true);
  await unmount();
  mock.timers.reset();
  assert.equal(listeners.has("scroll") || listeners.has("pointerenter"), false);
  assert.deepEqual(Object.keys(track.handlers), []);
  assert.equal(observed, 0);
});

test("the system scrollbar goes only where the floating one shows", () => {
  const css = readFileSync(new URL("../src/primitives/overlay-scrollbar.css", import.meta.url), "utf8");
  const query = css.indexOf("@media (hover: hover) and (pointer: fine) and (forced-colors: none) and (prefers-contrast: no-preference)");
  assert.ok(query > 0);
  assert.ok(css.indexOf("scrollbar-width: none") > query);
  assert.ok(css.indexOf("::-webkit-scrollbar") > query);
  assert.match(css.slice(0, query), /\.ui-overlay-scrollbar \{\s*display: none;/);
});
