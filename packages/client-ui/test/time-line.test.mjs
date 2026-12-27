import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import { setLanguagePreference } from "../src/i18n.ts";
import { ensureFakeDom, mountHook } from "./fixtures/react-dom-harness.mjs";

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

const { TimeLine, useToday } = await import("../src/time-line.tsx");

test("today changes within a minute after midnight and not before", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: new Date(2026, 9, 14, 23, 58, 30) });
  const hook = await mountHook(useToday);
  const before = hook.current();
  await hook.flush(() => t.mock.timers.tick(60_000));
  assert.equal(hook.current(), before, "the same day keeps the same value, so nothing is drawn again");
  await hook.flush(() => t.mock.timers.tick(60_000));
  assert.equal(hook.current().getDate(), 15);
  t.mock.timers.setTime(new Date(2026, 9, 16, 0, 0, 5).getTime());
  await hook.rerender();
  assert.equal(hook.current().getDate(), 16, "a message drawn right after midnight doesn't wait for the next check");
  await hook.unmount();
});

test("pressing a time line shows its date and weekday, and pressing again the short time", async (t) => {
  t.after(() => setLanguagePreference("system"));
  setLanguagePreference("en");
  const container = ensureFakeDom().createElement("div");
  const root = createRoot(container);
  const show = (value) => act(async () => root.render(createElement(TimeLine, { value, today: new Date(2026, 9, 14) })));
  const yesterday = new Date(2026, 9, 13, 19, 33).toISOString();
  await show(yesterday);
  const line = container.firstChild;
  const press = () => act(async () => line.firstChild[Object.keys(line.firstChild).find((key) => key.startsWith("__reactProps$"))].onClick());
  assert.equal(line.textContent, "Yesterday 19:33");
  assert.equal(line.firstChild.firstChild.getAttribute("dateTime"), yesterday);
  await press();
  assert.equal(line.textContent, "Tuesday, October 13 19:33");
  await press();
  assert.equal(line.textContent, "Yesterday 19:33");
  await show(new Date(2025, 9, 31, 19, 47).toISOString());
  assert.equal(line.textContent, "October 31, 2025 19:47");
  assert.equal(line.firstChild.tagName, "TIME", "a time that shows its year is not a button");
  await act(async () => root.unmount());
});
