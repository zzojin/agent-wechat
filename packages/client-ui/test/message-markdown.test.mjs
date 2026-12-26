import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { ensureFakeDom } from "./fixtures/react-dom-harness.mjs";

registerHooks({
  load(url, context, next) {
    if (url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
    if (url.endsWith(".tsx"))
      return {
        format: "module",
        source: ts.transpileModule(readFileSync(new URL(url), "utf8"), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
        }).outputText,
        shortCircuit: true,
      };
    return next(url, context);
  },
});
const { MessageMarkdown, showsMarkdown } = await import("../src/message-markdown.tsx");
const { ArticleMarkdown } = await import("../src/article-markdown-view.tsx");
const { MessageCode } = await import("../src/message-code.tsx");
const { MessageReadingStore } = await import("../src/message-reading.ts");
const { Message } = await import("../src/chat-message.tsx");
const html = (text) => renderToStaticMarkup(createElement(MessageMarkdown, { text }));

test("only what a ClawBot answers is drawn as Markdown", () => {
  const message = { threadId: "bot@weclaw", direction: "incoming", type: 49, appMessageType: 1, body: "**hi** there" };
  assert.equal(showsMarkdown(message), true);
  assert.equal(showsMarkdown({ ...message, direction: "outgoing" }), false);
  assert.equal(showsMarkdown({ ...message, threadId: "alice" }), false);
  assert.equal(showsMarkdown({ ...message, type: 3, appMessageType: null }), false);
  assert.equal(showsMarkdown({ ...message, recall: { replacementText: "Message recalled" } }), false);
});

test("a message never loads a picture or inserts HTML", () => {
  const out = html('![map](https://example.invalid/map.png)\n\n<img src=x onerror="alert(1)"> [x](javascript:alert)');
  assert.ok(!out.includes("<img"));
  assert.match(out, /<a href="https:\/\/example.invalid\/map.png"[^>]*>map<\/a>/);
  assert.match(html("![](https://example.invalid/map.png)"), />https:\/\/example.invalid\/map.png<\/a>/);
  assert.ok(!out.includes('href="javascript:'));
  assert.ok(out.includes("[x](javascript:alert)"));
});

test("emoji aliases are replaced in text and kept in code", () => {
  const out = html("[微笑] `[微笑]`");
  assert.ok(!out.startsWith('<div class="message-markdown"><p>[微笑]'));
  assert.match(out, /<code>\[微笑\]<\/code>/);
});

test("line breaks stay, and a numbered list interrupted by text goes on counting", () => {
  assert.match(html("one\ntwo"), /one<br\/>two/);
  assert.match(html("1. a\ntext\n2. b"), /<ol start="2"><li>/);
});

test("struck text, also around other formatting, and single tildes that stay", () => {
  assert.match(html("a ~~b **c**~~ d"), /a <del>b <strong>c<\/strong><\/del> d/);
  for (const same of ["周一~周三，周五~周六", "哈哈~~~好的~~", "~~ a ~~", "left ~~open", "5* 酒店，4* 酒店", "选项[A](推荐)"])
    assert.equal(html(same), `<div class="message-markdown"><p>${same}</p></div>`);
  assert.match(html("~~a ~~b~~ c"), /<del>a ~~b<\/del> c/);
  assert.match(html("a ~~ b~~c~~"), /a ~~ b<del>c<\/del>/);
  assert.equal(html("\\~\\~a\\~\\~ ~~b~~"), '<div class="message-markdown"><p>~~a~~ <del>b</del></p></div>');
});

test("an address in running text is a link that ends with the address", () => {
  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">${text}</a>`;
  assert.ok(html("见 https://www.example.com。好").includes(`见 ${link("https://www.example.com/", "https://www.example.com")}。好`));
  const x = link("https://example.com/x", "https://example.com/x");
  const wiki = link("https://example.com/a_(b)", "https://example.com/a_(b)");
  for (const [source, expected] of [
    ["https://example.com/x(官网)", `${x}(官网)`],
    ["https://example.com/x).", `${x}).`],
    ["https://example.com/x)(官网)", `${x})(官网)`],
    ["(见 https://example.com/a_(b))", `(见 ${wiki})`],
    ["[参考 https://example.com/x]", `[参考 ${x}]`],
    ["https://example.com/x—详情", `${x}—详情`],
    ["https://example.com/x?!", `${x}?!`],
  ])
    assert.equal(html(source), `<div class="message-markdown"><p>${expected}</p></div>`, source);
  // An address inside a link or code is left alone.
  assert.equal(html("[https://example.com/a](https://example.com/b)").match(/<a /g).length, 1);
  assert.ok(!html("`https://example.com`").includes("<a "));
});

test("code shows its language, a copy button and the same text", () => {
  const out = html('```python\nprint("[微笑]", 804)  # ~~x~~\n```');
  assert.match(out, /<span>python<\/span><button type="button">Copy<\/button>/);
  assert.match(out, /<span class="code-string">&quot;\[微笑\]&quot;<\/span>/);
  assert.match(out, /<span class="code-comment"># ~~x~~<\/span>/);
});

/** The first element with this tag, and the text of a node, in the fake document. */
const find = (node, tag) => (node.tagName === tag ? node : node.childNodes?.map((child) => find(child, tag)).find(Boolean));
const shown = (node) => (node.childNodes?.length ? node.childNodes.map(shown).join("") : (node.nodeValue ?? node._text ?? ""));

test("a chat shows what a ClawBot answers as Markdown, and what you send as written", async (context) => {
  const observer = globalThis.IntersectionObserver;
  context.after(() => {
    globalThis.IntersectionObserver = observer;
  });
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
  };
  const container = ensureFakeDom().createElement("div");
  const root = createRoot(container);
  const connection = {
    avatars: { subscribeKey: () => () => {}, get: () => undefined },
    session: { subscribe: () => () => {}, snapshot: () => ({ capabilities: {} }) },
    messageReading: new MessageReadingStore({}),
  };
  const draw = (direction) => {
    const message = {
      id: "m",
      accountId: "a",
      threadId: "bot@weclaw",
      senderId: "bot@weclaw",
      direction,
      type: 1,
      body: "**hi**",
      createdAt: "1700000000",
      translation: { provider: "wechat", text: "你好", to: "zh_CN" },
    };
    return act(async () => root.render(createElement(Message, { message, connection, name: (id) => id })));
  };
  await draw("incoming");
  assert.equal(shown(find(container, "STRONG")), "hi");
  assert.match(shown(container), /你好/);
  await draw("outgoing");
  // Not `equal`: a failure would print the node with the whole React tree behind it.
  assert.ok(!find(container, "STRONG"), "your own text is not drawn as Markdown");
  assert.match(shown(container), /\*\*hi\*\*/);
  await act(async () => root.unmount());
});

test("the copy button copies the code as written and says how it went", async (context) => {
  const container = ensureFakeDom().createElement("div");
  const root = createRoot(container);
  const label = () => find(container, "BUTTON");
  const click = () =>
    act(async () => {
      const button = find(container, "BUTTON");
      button[Object.keys(button).find((key) => key.startsWith("__reactProps$"))].onClick();
    });
  const clipboard = (value) => Object.defineProperty(navigator, "clipboard", { configurable: true, value });
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  context.after(() => (original ? Object.defineProperty(navigator, "clipboard", original) : delete navigator.clipboard));
  context.mock.timers.enable({ apis: ["setTimeout"] });

  await act(async () => root.render(createElement(MessageCode, { language: "make", text: "all:\n\techo hi" })));
  let copied;
  clipboard({
    writeText: async (value) => {
      copied = value;
    },
  });
  await click();
  assert.equal(copied, "all:\n\techo hi");
  assert.equal(shown(label()), "Copied");
  await act(async () => context.mock.timers.tick(2000));
  assert.equal(shown(label()), "Copy");
  clipboard({ writeText: () => Promise.reject(new Error("denied")) });
  await click();
  assert.notEqual(shown(label()), "Copy");
  await act(async () => context.mock.timers.tick(2000));
  // A page opened over plain http has no clipboard.
  clipboard(undefined);
  await click();
  assert.notEqual(shown(label()), "Copy");
  await act(async () => root.unmount());
});

test("many lines are drawn whole and in order", () => {
  const lines = Array.from({ length: 2501 }, (_, at) => `${at}`);
  assert.ok(html(lines.join("\n")) === `<div class="message-markdown"><p>${lines.join("<br/>")}</p></div>`);
});

test("nothing drawn lacks a key", (context) => {
  const errors = context.mock.method(console, "error", () => {});
  const source =
    "a **b** *c*\n\n- d\n- e\n\n| f | g |\n| --- | --- |\n| 1 | 2 |\n\n> [h [**i**](https://example.com/i) j](https://example.com/h)\n\n```js\nx = 1\n```";
  html(source);
  renderToStaticMarkup(createElement(ArticleMarkdown, { markdown: source }));
  assert.equal(errors.mock.callCount(), 0);
});

test("a long hostile message is drawn in linear time", () => {
  for (const source of [
    `https://a${".".repeat(60_000)}x`,
    `https://a${"(".repeat(60_000)}`,
    "https://a.b/(".repeat(10_000),
    "~~a".repeat(20_000),
    "[a](b".repeat(20_000),
    `${"*".repeat(30_000)}a${"*".repeat(30_000)}`,
    " *a\n".repeat(15_000),
    // More pieces than a call can take as arguments.
    "1\n".repeat(130_000),
    `[a [${"1\n".repeat(130_000)}](https://a.b/c) d](https://a.b/e)`,
    `\`\`\`js\n${"1,".repeat(130_000)}\n\`\`\``,
  ]) {
    const start = performance.now();
    html(source);
    assert.ok(performance.now() - start < 2000, source.slice(0, 20));
  }
});
