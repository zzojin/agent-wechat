import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test, { mock } from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { setLanguagePreference } from "../src/i18n.ts";
import { messageTime, threadTime } from "../src/message-time.ts";
import { useLongPress } from "../src/use-long-press.ts";
import { ensureFakeDom, mountHook } from "./fixtures/react-dom-harness.mjs";

process.env.TZ = "America/New_York";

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

const { ConversationRow } = await import("../src/conversation-row.tsx");
const { ThreadTime } = await import("../src/thread-row-parts.tsx");

const doc = ensureFakeDom();
const Node = globalThis.HTMLElement;

/** Keeps listeners, so an event reaches React the way the browser delivers it. */
function listening(node) {
  const listeners = [];
  node.addEventListener = (type, listener, options) => listeners.push({ type, listener, capture: options === true || options?.capture === true });
  node.removeEventListener = (type, listener) => {
    const index = listeners.findIndex((each) => each.type === type && each.listener === listener);
    if (index >= 0) listeners.splice(index, 1);
  };
  node.emit = (event) => {
    for (const capture of [true, false])
      for (const each of listeners.filter((each) => each.type === event.type && each.capture === capture)) each.listener.call(node, event);
    return event;
  };
  return node;
}

const nativeEvent = (type, target, init = {}) => ({
  type,
  target,
  bubbles: true,
  cancelable: true,
  defaultPrevented: false,
  timeStamp: performance.now(),
  preventDefault() {
    this.defaultPrevented = true;
  },
  stopPropagation() {
    this.stopped = true;
  },
  ...init,
});

listening(doc);
listening(globalThis);
globalThis.innerWidth = 1000;
globalThis.innerHeight = 700;
globalThis.IntersectionObserver = class {
  observe() {}
  unobserve() {}
};
Object.defineProperty(Node.prototype, "isConnected", {
  get() {
    return doc.body.contains(this);
  },
});
Node.prototype.focus = function () {
  doc.activeElement = this;
};
Node.prototype.getBoundingClientRect = function () {
  const [width, height] = this.getAttribute("role") === "menu" ? [180, 330] : [300, 60];
  return { left: 0, top: 0, right: width, bottom: height, width, height };
};
Node.prototype.querySelectorAll = function (selector) {
  assert.match(selector, /^\[role="menuitem"\]/);
  return all(this, (node) => node.getAttribute?.("role") === "menuitem");
};

function all(root, match) {
  const found = [];
  const visit = (node) => {
    if (node.nodeType === 1 && match(node)) found.push(node);
    for (const child of node.childNodes) visit(child);
  };
  visit(root);
  return found;
}

const store = (value) => ({ subscribe: () => () => {}, snapshot: () => value, toggle: async () => {}, check: async () => {} });
const idle = { supported: true, saving: false, busy: false, disabled: false };
const connection = {
  threadPinning: () => store({ ...idle, pinned: false }),
  threadMuting: () => store({ ...idle, muted: false }),
  threadFolding: () => store({ ...idle, folded: false }),
  threadUnread: () => store({ ...idle, unread: false }),
  session: store({ opening: false, accounts: [] }),
  avatars: { subscribeKey: () => () => {}, get: () => undefined },
};

/** Renders one row. It is removed after the test, even one that fails, since the time it shows keeps a midnight timer. */
async function renderRow(t, overrides = {}, models = {}) {
  const container = listening(doc.createElement("div"));
  doc.body.appendChild(container);
  doc.activeElement = doc.body;
  const selected = [];
  const thread = {
    id: "peer",
    kind: "direct",
    unreadCount: 0,
    lastMessage: { id: "1", type: 1, text: "Hello", direction: "incoming", createdAt: "2023-11-14T17:00:00Z" },
    ...overrides,
  };
  const root = createRoot(container);
  await act(async () =>
    root.render(
      createElement(ConversationRow, {
        connection: { ...connection, ...models },
        account: "a",
        thread,
        name: "Peer",
        selected: false,
        select: () => selected.push(1),
      }),
    ),
  );
  t.after(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container);
  });
  const button = () => all(container, (node) => node.tagName === "BUTTON")[0];
  return {
    container,
    button,
    selected,
    menus: () => all(doc.body, (node) => node.getAttribute("role") === "menu"),
    emit: async (type, init) => {
      let event;
      await act(async () => {
        event = container.emit(nativeEvent(type, button(), init));
      });
      return event;
    },
  };
}

// React also listens on a portal's container.
listening(doc.body);

const classes = (root, name) => all(root, (node) => (node.getAttribute("class") ?? "").split(" ").includes(name));

test("resting the pointer or the focus on a row shows nothing more", async (t) => {
  const row = await renderRow(t);
  const before = all(doc.body, () => true).length;
  await row.emit("pointerover", { pointerType: "mouse", relatedTarget: null });
  await row.emit("mouseover", { relatedTarget: null });
  await row.emit("focusin");
  await act(async () => new Promise((done) => setTimeout(done, 600)));
  assert.equal(all(doc.body, () => true).length, before);
  assert.equal(all(row.container, (node) => node.tagName === "BUTTON").length, 1, "the row is the only button");
  assert.equal(all(row.container, (node) => node.getAttribute("title") !== null).length, 0, "no browser tooltip");
});

test("a right click, Shift+F10 and the Menu key open the row's menu and closing it returns the focus", async (t) => {
  for (const [type, init] of [
    ["contextmenu", { clientX: 900, clientY: 600 }],
    ["keydown", { key: "F10", shiftKey: true }],
    ["keydown", { key: "ContextMenu" }],
  ]) {
    const row = await renderRow(t);
    await row.emit("keydown", { key: "F10" });
    assert.equal(row.menus().length, 0);
    const event = await row.emit(type, init);
    assert.equal(event.defaultPrevented, true);
    const [menu] = row.menus();
    assert.ok(menu, `${type} ${init.key ?? ""} opens the menu`);
    assert.equal(doc.activeElement.getAttribute("role"), "menuitem");
    if (type === "contextmenu") {
      assert.equal(menu.style.top, "362px", "the whole menu stays in the window");
      assert.equal(menu.style.left, "812px");
    }
    await act(async () => doc.emit(nativeEvent("keydown", menu, { key: "Escape" })));
    assert.equal(row.menus().length, 0);
    assert.ok(doc.activeElement === row.button());
    assert.deepEqual(row.selected, []);
  }
});

test("a press outside, a scrolled list and a resized window close the menu", async (t) => {
  const row = await renderRow(t);
  const close = async (send) => {
    await row.emit("contextmenu", { clientX: 20, clientY: 20 });
    assert.equal(row.menus().length, 1);
    await act(async () => send(row.menus()[0]));
  };
  await close((menu) => doc.emit(nativeEvent("pointerdown", menu)));
  assert.equal(row.menus().length, 1, "a press inside keeps it open");
  await act(async () => doc.emit(nativeEvent("pointerdown", row.button())));
  assert.equal(row.menus().length, 0);
  await close(() => doc.emit(nativeEvent("scroll", row.container)));
  assert.equal(row.menus().length, 0);
  await close(() => globalThis.emit(nativeEvent("resize", globalThis)));
  assert.equal(row.menus().length, 0);
});

test("a row marks unread messages with a number, or with a dot and the count before the preview", async (t) => {
  const number = await renderRow(t, { unreadCount: 150 });
  assert.equal(classes(number.container, "count")[0].textContent, "99+");
  assert.equal(classes(number.container, "count")[0].getAttribute("aria-label"), "150 unread");
  assert.equal(classes(number.container, "preview")[0].textContent, "Hello");

  const quiet = await renderRow(t, { unreadCount: 128, muted: true, pinned: true });
  assert.equal(classes(quiet.container, "is-dot")[0].textContent, "");
  assert.equal(classes(quiet.container, "is-dot")[0].getAttribute("aria-label"), "128 unread");
  assert.equal(classes(quiet.container, "preview")[0].textContent, "[128 messages] Hello");
  assert.equal(classes(quiet.container, "chat-muted")[0].getAttribute("aria-label"), "Notifications muted");
  assert.equal(classes(quiet.container, "sr-only")[0].textContent, "Pinned");

  const one = await renderRow(t, { unreadCount: 1, muted: true });
  assert.equal(classes(one.container, "is-dot").length, 1);
  assert.equal(classes(one.container, "preview")[0].textContent, "Hello");

  const summary = { kind: "transfer", status: "pending", amountText: "¥25.00", isGroup: false };
  const transfer = await renderRow(t, { lastMessage: { id: "1", type: 49, text: "", direction: "incoming", summary } });
  assert.equal(classes(transfer.container, "preview-waiting")[0].textContent, "[Transfer]");
  assert.equal(classes(transfer.container, "preview")[0].textContent, "[Transfer] ¥25.00 · Pending confirmation");

  const marked = await renderRow(t, { unreadCount: 0, badgeCount: 1, markedUnread: true });
  assert.equal(classes(marked.container, "count")[0].textContent, "1");
  assert.equal(classes(marked.container, "count")[0].getAttribute("aria-label"), "Marked as unread");
});

test("a change that is saving shows a spinner in place of the muted icon", async (t) => {
  for (const [model, state] of [
    ["threadPinning", { pinned: false, saving: true }],
    ["threadMuting", { muted: true, saving: true }],
    ["threadFolding", { folded: false, saving: true }],
    ["threadUnread", { unread: false, busy: true }],
  ]) {
    const row = await renderRow(t, { muted: true }, { [model]: () => store({ ...idle, ...state }) });
    assert.equal(classes(row.container, "pin-spinner").length, 1, model);
    assert.equal(classes(row.container, "chat-muted").length, 0, model);
  }
});

test("a chat list time in Chinese is written as WeChat writes it", () => {
  const now = new Date("2023-11-15T12:00:00-05:00");
  setLanguagePreference("zh-CN");
  try {
    assert.deepEqual(
      ["2023-11-15T09:05", "2023-11-14T19:29", "2023-11-09T10:00", "2023-11-01T10:00", "2022-12-20T10:00"].map((at) => threadTime(`${at}:00-05:00`, now)),
      ["09:05", "昨天 19:29", "周四", "11/01", "2022/12/20"],
    );
  } finally {
    setLanguagePreference("system");
  }
});

test("a chat list time uses the 24-hour clock in English too", () => {
  const now = new Date("2023-11-15T23:00:00-05:00");
  setLanguagePreference("en");
  try {
    assert.deepEqual(
      ["2023-11-15T22:21", "2023-11-15T00:05", "2023-11-14T18:30"].map((at) => threadTime(`${at}:00-05:00`, now)),
      ["22:21", "00:05", "Yesterday 18:30"],
    );
  } finally {
    setLanguagePreference("system");
  }
});

test("a chat list time is the time, yesterday, a weekday or a date by calendar day", () => {
  const now = new Date("2023-11-08T00:10:00-05:00");
  const at = (value) => threadTime(value, now);
  const local = (value, options) => new Date(value).toLocaleDateString([], options);
  assert.equal(at("2023-11-08T00:05:00-05:00"), messageTime("2023-11-08T00:05:00-05:00"));
  assert.equal(at("2023-11-07T23:59:00-05:00"), `Yesterday ${messageTime("2023-11-07T23:59:00-05:00")}`, "eleven minutes ago, but the day before");
  assert.equal(at("2023-11-06T12:00:00-05:00"), local("2023-11-06T17:00:00Z", { weekday: "short" }));
  // The clocks went back on 5 November, so this is six days and one hour ago.
  assert.equal(at("2023-11-02T00:10:00-04:00"), local("2023-11-02T12:00:00Z", { weekday: "short" }));
  assert.equal(at("2023-11-01T23:59:00-04:00"), local("2023-11-01T12:00:00Z", { month: "2-digit", day: "2-digit" }));
  assert.equal(at("2022-12-20T12:00:00-05:00"), local("2022-12-20T12:00:00Z", { year: "numeric", month: "2-digit", day: "2-digit" }));
  assert.equal(at("2023-11-09T12:00:00-05:00"), local("2023-11-09T12:00:00Z", { month: "2-digit", day: "2-digit" }), "a clock behind the server");
  assert.equal(at(String(Date.parse("2023-11-08T00:05:00-05:00") / 1000)), messageTime("2023-11-08T00:05:00-05:00"));
  assert.equal(at("not a date"), "");
});

test("a chat list time becomes Yesterday at midnight, and takes no space without a time", async () => {
  mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2023-11-08T23:59:50-05:00") });
  const container = listening(doc.createElement("div"));
  const root = createRoot(container);
  try {
    await act(async () => root.render([null, "", "2023-11-08T09:00:00-05:00"].map((value, key) => createElement(ThreadTime, { key, value }))));
    assert.equal(container.childNodes.length, 1);
    const [time] = container.childNodes;
    assert.equal(time.textContent, messageTime("2023-11-08T09:00:00-05:00"));
    await act(async () => mock.timers.tick(10_000));
    assert.equal(time.textContent, `Yesterday ${messageTime("2023-11-08T09:00:00-05:00")}`);
  } finally {
    await act(async () => root.unmount());
    mock.timers.reset();
  }
});

test("returning to the window after the computer slept through midnight updates the time", async () => {
  for (const [target, type] of [
    [globalThis, "focus"],
    [doc, "visibilitychange"],
  ]) {
    mock.timers.enable({ apis: ["Date", "setTimeout"], now: new Date("2023-11-08T22:00:00-05:00") });
    const container = listening(doc.createElement("div"));
    const root = createRoot(container);
    try {
      await act(async () => root.render(createElement(ThreadTime, { value: "2023-11-08T09:00:00-05:00" })));
      // Moves the clock without running the midnight timer.
      mock.timers.setTime(Date.parse("2023-11-09T08:00:00-05:00"));
      await act(async () => target.emit(nativeEvent(type, target)));
      assert.match(container.childNodes[0].textContent, /^Yesterday /, type);
    } finally {
      await act(async () => root.unmount());
      mock.timers.reset();
    }
  }
});

test("a long press opens the menu once and keeps the rest of the touch from the page", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const element = listening({});
    const presses = [];
    const hook = await mountHook(() => useLongPress({ current: element }, (point) => presses.push(point)), {});
    const touches = (...points) => {
      const list = points.map(([clientX, clientY]) => ({ clientX, clientY }));
      return { touches: list, targetTouches: list };
    };
    const emit = (type, init) => element.emit(nativeEvent(type, element, init));

    emit("touchstart", touches([50, 60]));
    emit("touchmove", touches([54, 63]));
    mock.timers.tick(500);
    assert.deepEqual(presses, [{ x: 50, y: 60 }]);
    const move = emit("touchmove", touches([50, 160]));
    assert.ok(move.defaultPrevented && move.stopped, "moving on doesn't scroll or pull to refresh");
    assert.equal(emit("touchend", touches()).defaultPrevented, true, "no click follows");

    // A tap, a scroll, a cancelled touch and a second finger.
    emit("touchstart", touches([50, 60]));
    mock.timers.tick(200);
    assert.equal(emit("touchend", touches()).defaultPrevented, false, "a tap still clicks");
    emit("touchstart", touches([50, 60]));
    assert.equal(emit("touchmove", touches([50, 75])).defaultPrevented, false, "the list still scrolls");
    mock.timers.tick(1000);
    emit("touchend", touches());
    emit("touchstart", touches([50, 60]));
    emit("touchcancel", touches());
    mock.timers.tick(1000);
    emit("touchstart", touches([50, 60]));
    emit("touchstart", touches([50, 60], [90, 60]));
    mock.timers.tick(1000);
    // Android sends contextmenu, which opens the menu itself.
    emit("touchstart", touches([50, 60]));
    emit("contextmenu");
    mock.timers.tick(1000);
    assert.equal(emit("touchend", touches()).defaultPrevented, true);
    assert.equal(presses.length, 1);
    await hook.unmount();
  } finally {
    mock.timers.reset();
  }
});
