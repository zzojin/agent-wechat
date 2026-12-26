// Colors for code in a chat bubble: comments, strings, numbers and common keywords. It is a
// reading aid, not a parser, and code in a language it doesn't know stays one color.

export type CodePart = { text: string; kind?: "comment" | "string" | "number" | "keyword" | "key" };

type Family = { comment: string; words: Set<string>; keys?: boolean };

const words = (list: string) => new Set(list.split(" "));
const HASH = String.raw`(?<!\S)#[^\n]*`;
const SLASH = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`;

const PYTHON: Family = {
  comment: HASH,
  words: words(
    "and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return True False try while with yield",
  ),
};
const SHELL: Family = { comment: HASH, words: words("if then else elif fi for in do done while case esac function return export local") };
const CONFIG: Family = { comment: HASH, words: words("true false null") };
const JSON_LIKE: Family = { comment: SLASH, words: words("true false null"), keys: true };
const C_LIKE: Family = {
  comment: SLASH,
  words: words(
    "abstract as async await bool boolean break case catch char class const continue default defer delete do double else enum export extends extern false final finally float fn for from func function go if impl implements import in instanceof int interface let long match mod mut new nil null package private protected public pub return self short static string struct super switch this throw trait true try type typeof undefined use using val var void when where while yield",
  ),
};
const SQL: Family = {
  comment: String.raw`--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`,
  words: words(
    "all alter and as asc between by case create delete desc distinct drop else end exists from group having in index inner insert into is join left like limit not null offset on or order outer primary key references right select set table then union unique update values view when where with",
  ),
};

const FAMILIES: [Family, string][] = [
  [PYTHON, "python py"],
  [SHELL, "bash sh shell zsh"],
  [CONFIG, "yaml yml toml"],
  [JSON_LIKE, "json jsonc json5"],
  [C_LIKE, "javascript js jsx typescript ts tsx java kotlin kt c cpp c++ cs csharp c# go rust rs swift php dart scala"],
  [SQL, "sql mysql postgresql sqlite"],
];
const LANGUAGES = new Map(FAMILIES.flatMap(([family, names]) => names.split(" ").map((name) => [name, family] as const)));

// A string left open runs to the end of its line, so no quote is ever scanned twice.
const STRING = String.raw`"""[\s\S]*?(?:"""|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|\x60(?:[^\x60\\]|\\[\s\S])*\x60?`;

/** The code split into parts that join back to exactly the same text. */
export function codeParts(code: string, language: string): CodePart[] {
  const family = LANGUAGES.get(language.toLowerCase());
  if (!family) return [{ text: code }];
  const pattern = new RegExp(`(?<comment>${family.comment})|(?<string>${STRING})|(?<word>[\\p{L}_$][\\p{L}\\p{N}_$]*)|(?<number>\\d[\\w.]*)`, "gu");
  const parts: CodePart[] = [];
  let end = 0;
  for (const match of code.matchAll(pattern)) {
    const text = match[0];
    const { comment, string, word } = match.groups ?? {};
    const after = match.index + text.length;
    let kind: CodePart["kind"];
    if (comment) kind = "comment";
    else if (string) kind = family.keys && /^\s*:/.test(code.slice(after, after + 20)) ? "key" : "string";
    else if (!word) kind = "number";
    else if (family.words.has(family === SQL ? word.toLowerCase() : word)) kind = "keyword";
    if (!kind) continue;
    if (match.index > end) parts.push({ text: code.slice(end, match.index) });
    parts.push({ text, kind });
    end = after;
  }
  if (end < code.length) parts.push({ text: code.slice(end) });
  return parts;
}
