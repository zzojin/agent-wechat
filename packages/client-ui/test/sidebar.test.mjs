import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { maxSidebarWidth, readSidebarWidth, saveSidebarWidth, sidebarWidth } from "../src/sidebar-width.ts";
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

const { Sidebar } = await import("../src/sidebar.tsx");

const KEY = "agentwechat-sidebar-width";
const stored = new Map();
const storage = {
  getItem: (key) => stored.get(key) ?? null,
  setItem: (key, value) => void stored.set(key, String(value)),
  removeItem: (key) => void stored.delete(key),
};
const useStorage = (value) => Object.defineProperty(globalThis, "localStorage", { configurable: true, get: value });

const doc = ensureFakeDom();
const resizeListeners = new Set();
globalThis.addEventListener = (type, listener) => type === "resize" && resizeListeners.add(listener);
globalThis.removeEventListener = (type, listener) => type === "resize" && resizeListeners.delete(listener);

beforeEach(() => {
  stored.clear();
  useStorage(() => storage);
  globalThis.innerWidth = 1280;
});

async function resizeWindow(width) {
  globalThis.innerWidth = width;
  await act(async () => {
    for (const listener of resizeListeners) listener();
  });
}

let renders = 0;
function List() {
  renders += 1;
  return null;
}

async function mount() {
  const host = doc.createElement("div");
  doc.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(Sidebar, null, createElement(List))));
  const aside = host.firstChild;
  const handle = aside.lastChild;
  handle.setPointerCapture = (pointer) => {
    handle.captured = pointer;
  };
  const props = () => handle[Object.keys(handle).find((key) => key.startsWith("__reactProps$"))];
  const fire = (name, event = {}) =>
    act(async () => props()[name]({ type: name.slice(2).toLowerCase(), currentTarget: handle, preventDefault() {}, ...event }));
  return {
    fire,
    press: (key) => fire("onKeyDown", { key }),
    down: (clientX) => fire("onPointerDown", { pointerId: 1, button: 0, clientX }),
    move: (clientX) => fire("onPointerMove", { pointerId: 1, clientX }),
    up: () => fire("onPointerUp", { pointerId: 1 }),
    width: () => Number.parseInt(aside.style["--sidebar-width"], 10),
    label: (name) => handle.getAttribute(name),
    captured: () => handle.captured,
    renders: () => renders,
    unmount: () => act(async () => root.unmount()),
  };
}

test("the sidebar keeps its default width at each breakpoint until one is chosen", () => {
  for (const [viewport, expected] of [
    [721, 255],
    [980, 255],
    [981, 270],
    [1150, 270],
    [1151, 308],
    [1499, 308],
    [1500, 330],
  ]) {
    assert.equal(sidebarWidth(null, viewport), expected, `${viewport} px window`);
    assert.ok(maxSidebarWidth(viewport) >= expected, `the default fits a ${viewport} px window`);
  }
});

test("a chosen width stays between 240 px and 480 px, and within 36% of the window", () => {
  assert.equal(sidebarWidth(100, 1280), 240);
  assert.equal(sidebarWidth(400, 1280), 400);
  assert.equal(sidebarWidth(900, 1920), 480);
  assert.equal(sidebarWidth(900, 1120), 403);
});

test("a group chat keeps 300 px with its details open beside it", () => {
  for (let viewport = 981; viewport <= 1600; viewport += 1) {
    const rail = viewport <= 1150 ? 65 : 76;
    const details = viewport >= 1100 ? 320 : 215;
    assert.ok(viewport - rail - maxSidebarWidth(viewport) - details >= 300, `${viewport} px window`);
  }
});

test("an unreadable saved width counts as none, and blocked storage is no error", () => {
  for (const value of ["", "wide", "-5", "NaN"]) {
    stored.set(KEY, value);
    assert.equal(readSidebarWidth(), null, value);
  }
  useStorage(() => {
    throw new Error("blocked");
  });
  assert.equal(readSidebarWidth(), null);
  assert.doesNotThrow(() => saveSidebarWidth(300));
});

test("dragging changes the width, and letting go remembers it for the next sidebar", async () => {
  const sidebar = await mount();
  assert.equal(sidebar.width(), 308);
  const renders = sidebar.renders();
  await sidebar.down(384);
  assert.equal(sidebar.captured(), 1, "the drag goes on outside the handle");
  await sidebar.fire("onPointerDown", { pointerId: 2, button: 0, clientX: 0 });
  await sidebar.move(414);
  await sidebar.move(454);
  assert.equal(sidebar.width(), 378);
  assert.equal(sidebar.label("aria-valuenow"), "378");
  assert.equal(stored.has(KEY), false, "not saved while dragging");
  await sidebar.up();
  await sidebar.fire("onLostPointerCapture", { pointerId: 1 });
  await sidebar.move(700);
  assert.equal(sidebar.width(), 378);
  assert.equal(stored.get(KEY), "378");
  assert.equal(sidebar.renders(), renders, "the list isn't rendered again");
  await sidebar.unmount();
  const next = await mount();
  assert.equal(next.width(), 378);
  await next.unmount();
});

test("a click or an interrupted drag leaves the width as it was", async () => {
  const sidebar = await mount();
  await sidebar.down(384);
  await sidebar.up();
  assert.equal(stored.has(KEY), false, "a click doesn't fix the default width");
  await sidebar.down(384);
  await sidebar.move(454);
  await sidebar.fire("onLostPointerCapture", { pointerId: 1 });
  assert.equal(sidebar.width(), 308);
  assert.equal(stored.has(KEY), false);
  await sidebar.unmount();
});

test("the arrow keys change the width in steps and stop at the limits", async () => {
  const sidebar = await mount();
  await sidebar.press("ArrowRight");
  assert.equal(sidebar.width(), 332);
  assert.equal(stored.get(KEY), "332");
  await sidebar.press("ArrowLeft");
  assert.equal(sidebar.width(), 308);
  for (let press = 0; press < 5; press += 1) await sidebar.press("ArrowLeft");
  assert.equal(sidebar.width(), 240);
  assert.equal(sidebar.label("aria-valuemin"), "240");
  for (let press = 0; press < 12; press += 1) await sidebar.press("ArrowRight");
  assert.equal(sidebar.width(), 460);
  assert.equal(sidebar.label("aria-valuemax"), "460");
  await sidebar.unmount();
});

test("double-clicking goes back to the default width", async () => {
  stored.set(KEY, "420");
  const sidebar = await mount();
  assert.equal(sidebar.width(), 420);
  await sidebar.fire("onDoubleClick");
  assert.equal(sidebar.width(), 308);
  assert.equal(stored.has(KEY), false);
  await sidebar.unmount();
});

test("a narrower window makes room for the chat, and a wider one brings the chosen width back", async () => {
  stored.set(KEY, "460");
  const sidebar = await mount();
  await resizeWindow(1000);
  assert.equal(sidebar.width(), 360);
  await sidebar.down(425);
  await sidebar.up();
  await sidebar.press("ArrowRight");
  assert.equal(stored.get(KEY), "460", "a click and a key at the limit don't replace it");
  await resizeWindow(1280);
  assert.equal(sidebar.width(), 460);
  await sidebar.unmount();
  assert.equal(resizeListeners.size, 0);
});
