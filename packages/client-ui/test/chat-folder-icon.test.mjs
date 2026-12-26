import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith(".css")) return { format: "module", shortCircuit: true, source: "export {};" };
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      fileName: fileURLToPath(url),
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", shortCircuit: true, source: outputText };
  },
});

const { ChatFolderIcon } = await import("../src/chat-folders/chat-folder-icon.tsx");
const { chatFolderIds } = await import("../src/chat-folders/chat-folders.ts");
const folder = new URL("../src/chat-folders/", import.meta.url);

test("every folder icon is a scalable mark inside the shared avatar tile", () => {
  for (const id of chatFolderIds) {
    const html = renderToStaticMarkup(createElement(ChatFolderIcon, { folder: id }));
    assert.match(html, new RegExp(`class="conversation-avatar"[^>]*><span class="avatar chat-folder-icon is-${id}"><svg viewBox="0 0 48 48"`));
    assert.match(html, /<path /);
  }
});

test("folder styles never set an icon's own size or corners, so a change to .avatar reaches them", () => {
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".css"))) {
    const css = readFileSync(new URL(file, folder), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/chat-folder-icon/.test(selector) || /svg/.test(selector)) continue;
      assert.doesNotMatch(body, /(?:^|[\s;])(?:width|height|border-radius|clip-path)\s*:/, `${file}: ${selector.trim()}`);
    }
  }
});
