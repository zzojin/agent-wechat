import test from "node:test";
import assert from "node:assert/strict";
import { ESCAPED_TILDE, parseArticleMarkdown } from "../src/article-markdown.ts";
import { MAX_TABLE_CELLS, strictMarkdown } from "../src/chat-markdown.ts";
import { codeParts } from "../src/code-colors.ts";

test("every way to write a rule becomes one", () => {
  for (const rule of ["***", "* * *", "___", "-----", "  ---"]) assert.equal(strictMarkdown(`a\n\n${rule}\n\nb`), "a\n\n---\n\nb");
  assert.equal(strictMarkdown("**bold**\n***both***\n--- | ---"), "**bold**\n***both***\n--- | ---");
});

test("lists nest whatever their markers and indents", () => {
  for (const source of ["- a\n  - b\n    * c", "* a\n    + b\n        - c", "- a\n\t- b\n\t\t- c"])
    assert.equal(strictMarkdown(source), "- a\n  - b\n    - c", source);
  assert.equal(strictMarkdown("1) a\n  - b\n     more\n2) c\nafter"), "1. a\n   - b\n     more\n2. c\nafter");
  assert.equal(strictMarkdown("> * a\n>   * b"), "> - a\n>   - b");
  const [list] = parseArticleMarkdown(strictMarkdown("- a\n  - b\n    * c"));
  assert.equal(list.items[0][1].items[0][1].items[0][0].children[0].text, "c");
});

test("code keeps its text, inside a list too", () => {
  assert.equal(strictMarkdown("```js title=x\n* a\n***\n  ~~b~~\n```  "), "title\\=x\n```js\n* a\n***\n  ~~b~~\n```");
  assert.equal(strictMarkdown("- a\n    ```\n    x\n      y\n    ```"), "- a\n  ```\n  x\n    y\n  ```");
});

test("code keeps its tabs, and tildes fence it too", () => {
  assert.equal(strictMarkdown("```make\nall:\n\techo hi\n```"), "```make\nall:\n\techo hi\n```");
  // Only the indent of the fence itself is taken off.
  assert.equal(strictMarkdown("- a\n\t```\n\tx\n\t\ty\n\t```"), "- a\n  ```\n  x\n  \ty\n  ```");
  assert.equal(strictMarkdown("  ```\n  x\n\ty\n  ```"), "```\nx\n\ty\n```");
  assert.equal(strictMarkdown("~~~ sh\n# x\n~~~\n* a"), "```sh\n# x\n```\n- a");
  assert.deepEqual(parseArticleMarkdown(strictMarkdown("~~~\n```\nx\n```\n~~~\nafter")), [
    { kind: "code", language: "", text: "```\nx\n```" },
    { kind: "paragraph", children: [{ kind: "text", text: "after" }] },
  ]);
  assert.equal(strictMarkdown("```示例\nx\n```"), "示例\n```\nx\n```");
  assert.equal(strictMarkdown("- ```index.html\n  x\n  ```"), "- index\\.html\n  ```\n  x\n  ```");
  assert.equal(strictMarkdown("```ts:src/a.ts\nx\n```"), "src\\/a\\.ts\n```ts\nx\n```");
  assert.equal(strictMarkdown("```# a\nx\n```"), "\\# a\n```\nx\n```");
  assert.equal(strictMarkdown("```js a`b\nx"), "```js a`b\nx");
  // They are text, whatever they start with.
  for (const words of ["# 安装", "- demo", "---", "1. a", "~~x~~", "a|b"]) {
    const [label, code] = parseArticleMarkdown(strictMarkdown(`\`\`\`js ${words}\nx\n\`\`\``), true);
    assert.equal(label.kind, "paragraph", words);
    assert.equal(label.children[0].text.replaceAll(ESCAPED_TILDE, "~"), words);
    assert.deepEqual(code, { kind: "code", language: "js", text: "x" });
  }
  // A shorter fence inside is code, and a line that only has tildes in it closes nothing.
  assert.equal(strictMarkdown("````\n```\nx\n```\n````\ny"), "````\n```\nx\n```\n````\ny");
  // Tildes that nothing closes are decoration.
  for (const same of ["~~~分割线~~~", "哈哈\n~~~\n正文 **x**", "~~~\nx\n好 ~~~ 的", "~~~~\nx\n~~~\ny"]) assert.equal(strictMarkdown(same), same);
});

test("an item may start with code, a table, a quote or a list", () => {
  assert.equal(strictMarkdown("1. ```sh\n   # x\n   ```\n2. b"), "1. ```sh\n   # x\n   ```\n2. b");
  assert.equal(strictMarkdown("- a | b\n  --- | ---\n  1 | 2\n- c"), "- | a | b |\n  | --- | --- |\n  | 1 | 2 |\n- c");
  assert.equal(strictMarkdown("- > * x\n  > * y\n- * a\n  * b\n-  \n- c"), "- > - x\n  > - y\n- - a\n  - b\n- \n- c");
  // An item that only looks blank takes nothing from the line after it.
  for (const blank of ["\u3000", "\t", "\u00a0", "\ufeff"])
    assert.equal(strictMarkdown(`- ${blank}\n正文内容\n1. ${blank}\n2. b`), `- ${blank}\n正文内容\n1. ${blank}\n2. b`);
});

test("a quote is read at any indent, inside a list too", () => {
  assert.equal(strictMarkdown("1. a\n   - b\n     > * x\n     > * y"), "1. a\n   - b\n     > - x\n     > - y");
  assert.equal(strictMarkdown("- a\n\t> * x"), "- a\n  > - x");
});

test("blank lines between items keep one list, and every number stays", () => {
  assert.equal(strictMarkdown("- a\n\n- b\n\n  - c\n\n  - d"), "- a\n- b\n\n  - c\n  - d");
  assert.equal(strictMarkdown("- a\n - b\r\n- c"), "- a\n- b\n- c");
  assert.equal(strictMarkdown("1. a\n\n   more\n\n2. b"), "1. a\n\n   more\n2. b");
  const lists = (source) => parseArticleMarkdown(strictMarkdown(source)).map((list) => [list.start ?? 1, list.items.length]);
  assert.deepEqual(lists("1. a\n\n1. b\n\n1. c"), [[1, 3]]);
  assert.deepEqual(lists("1. a\n3. b\n4. c\n\n1. d"), [
    [1, 1],
    [3, 2],
    [1, 1],
  ]);
});

test("a table is read however its bars are written", () => {
  const strict = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  for (const source of [
    "| a | b |\n| --- | --- |\n| 1 | 2",
    "| a | b\n| --- | --- |\n| 1 | 2 |",
    "| a | b |\n|:---|---:| \n| 1 | 2 |",
    "  | a | b |\n  | --- | --- |\n  | 1 | 2 |",
    "a | b\n--- | ---\n1 | 2",
  ])
    assert.equal(strictMarkdown(source), strict, source);
  assert.equal(strictMarkdown(`- x\n    ${strict.replaceAll("\n", "\n    ")}\n- y`), `- x\n  ${strict.replaceAll("\n", "\n  ")}\n- y`);
  const [table, after] = parseArticleMarkdown(strictMarkdown("| a |\n| - |\n| `x || y` | 2 |\ntext"));
  assert.deepEqual(table.rows, [[[{ kind: "code", text: "x || y" }], [{ kind: "text", text: "2" }]]]);
  assert.equal(after.kind, "paragraph");
  assert.equal(strictMarkdown(`${strict}\n## c | d`), `${strict}\n## c | d`);
  assert.equal(strictMarkdown(`${strict}\n* c | d`), `${strict}\n- c | d`);
  assert.equal(strictMarkdown(`${strict}\n> c | d`), `${strict}\n> c | d`);
  assert.equal(strictMarkdown(`${strict}\n\`\`\`a|b\nx\n\`\`\`\ny`), `${strict}\na\\|b\n\`\`\`\nx\n\`\`\`\ny`);
  assert.equal(strictMarkdown(`${strict}\n\`\`\` | c\n3 | 4`), `${strict}\n| \`\`\` | c |\n| 3 | 4 |`);
  assert.equal(strictMarkdown("a | b\n- | -\n1 | 2 \\|"), "| a | b |\n| --- | --- |\n| 1 | 2 \\| |");
  for (const same of ["a | b\n|", "a | b\n---", "a | b\n--- | c", "a | b", "| a | b |\n| 1 | 2 |"]) assert.equal(strictMarkdown(same), same);
});

test("a table that one wide row would blow up is shown as written", () => {
  const source = `|a|\n|-|\n${"|".repeat(1000)}\n${"|\n".repeat(200)}`.trimEnd();
  const drawn = parseArticleMarkdown(strictMarkdown(source));
  assert.deepEqual(
    drawn.map((node) => node.kind),
    ["code"],
  );
  // Not `equal`: a failure would compare thousands of characters one by one.
  assert.ok(drawn[0].text === source, "the table's source is all there");
  // The limit counts every cell of a message, head included, and tables inside quotes too.
  const sized = (cells) => `| a |\n| --- |${"\n| 1 |".repeat(cells - 1)}`;
  const kinds = (text) => parseArticleMarkdown(strictMarkdown(text)).map((node) => (node.kind === "quote" ? node.children[0].kind : node.kind));
  assert.deepEqual(kinds(sized(MAX_TABLE_CELLS)), ["table"]);
  assert.deepEqual(kinds(sized(MAX_TABLE_CELLS + 1)), ["code"]);
  assert.deepEqual(kinds(`${sized(MAX_TABLE_CELLS - 2)}\n\n> ${sized(3).replaceAll("\n", "\n> ")}\n\n${sized(2)}`), ["table", "code", "table"]);
});

test("text that only looks like Markdown stays", () => {
  for (const same of ["  首行缩进", "*强调* 开头", "-5度", "1.5 倍", "a\n\n\nb"]) assert.equal(strictMarkdown(same), same);
});

test("code parts join back to the code", () => {
  const code = 'def f(x):\n    return "a\\"b" + \'open  # not a comment\n# note\nx = 268 * 3';
  for (const language of ["python", "js", "json", "sql", "mermaid", ""]) {
    assert.equal(
      codeParts(code, language)
        .map((part) => part.text)
        .join(""),
      code,
    );
  }
  const kinds = (source, language) =>
    codeParts(source, language)
      .filter((part) => part.kind)
      .map((part) => [part.kind, part.text]);
  assert.deepEqual(kinds('{"房号": "2319", "价格": 398}', "json"), [
    ["key", '"房号"'],
    ["string", '"2319"'],
    ["key", '"价格"'],
    ["number", "398"],
  ]);
  assert.deepEqual(kinds("SELECT a1 -- all", "SQL"), [
    ["keyword", "SELECT"],
    ["comment", "-- all"],
  ]);
  assert.deepEqual(kinds("graph LR", "mermaid"), []);
  assert.deepEqual(kinds("echo a#b", "sh"), []);
  assert.deepEqual(kinds("x = `a\nb` + 1", "js"), [
    ["string", "`a\nb`"],
    ["number", "1"],
  ]);
});

test("long hostile input is read in linear time", () => {
  for (const source of [
    "~~a",
    "* ",
    '\\"',
    "/*",
    "`",
    "- a\n  ",
    "https://",
    "> ",
    "| a",
    "a | b\n--- | ---\n",
    "~~~x\n",
    "~~~ ",
    "1. a\n\n",
    "+ ",
    " *a\n",
    "*a ",
    "a* ",
    // One long line, ended by a character that `.` does not match.
    `- ${" ".repeat(120_000)}\u2028`,
    `# ${" ".repeat(120_000)}\u2028`,
  ]) {
    const text = source.length > 100 ? source : source.repeat(60_000);
    const start = performance.now();
    parseArticleMarkdown(strictMarkdown(text), true);
    codeParts(text, "js");
    assert.ok(performance.now() - start < 2000, JSON.stringify(source.slice(0, 20)));
  }
});
