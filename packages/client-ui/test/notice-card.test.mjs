import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { mountHook } from "./fixtures/react-dom-harness.mjs";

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

const { NoticeCard } = await import("../src/chat-folders/service-notices.tsx");
const { languagePreference, setLanguagePreference } = await import("../src/i18n.ts");

test("a card already on screen follows a change of language", async (t) => {
  const before = languagePreference();
  t.after(() => setLanguagePreference(before));
  setLanguagePreference("en");
  const message = { id: "m1", threadId: "gh_a@app", createdAt: "1700000000", direction: "incoming", body: "Ready" };
  const props = { message, senderName: "Parcel Locker", connection: {}, account: "a" };
  // The memoized component itself, so nothing but the language can redraw it.
  const card = await mountHook(() => NoticeCard.type(props), null);
  const time = () => card.current().props.children[0].props.children;
  assert.match(time(), /November/);
  await card.flush(() => setLanguagePreference("zh-CN"));
  assert.match(time(), /11月/);
  await card.unmount();
});
