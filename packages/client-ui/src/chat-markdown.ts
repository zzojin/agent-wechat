// Rewrites the Markdown people and bots write into the form `article-markdown.ts` reads. That
// parser covers only what the daemon's article converter writes: `-` bullets, `1.` numbers with
// no blank lines between the items, `---` rules, bare fences, tables with outer bars, and nested
// text indented exactly to its item.
import { cells, MAX_BLOCK_DEPTH } from "./article-markdown.ts";

const FENCE = /^ *(?:(`{3,})([^`]*)|(~{3,}) *([A-Za-z0-9+#-]*))$/;
const RULE = /^ *(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/;
const ITEM = /^ *(?:[-*+]|(\d{1,9})[.)]) +(.*)$/;
const QUOTE = /^[ \t]*>/;
const HEADING = /^ *#{1,6} /;
/** A line of tildes alone, which closes a fence of tildes. */
const TILDES = /^\s*~{3,}\s*$/;
/** A table with more cells than this is shown as written: one wide row would make every row as wide. */
const MAX_TABLE_CELLS = 2000;

/** An open list item: where its marker was, where its text is written now, and its number as written and as shown. */
type Item = { from: number; body: number; written: number | null; shown: number };

const indentOf = (line: string) => line.length - line.trimStart().length;

/** Takes up to `columns` of indent off a line of code and keeps the rest, tabs included. */
function unindent(line: string, columns: number): string {
  let at = 0;
  for (let left = columns; left > 0; at += 1) {
    const width = line[at] === " " ? 1 : line[at] === "\t" ? 4 : columns + 1;
    if (width > left) break;
    left -= width;
  }
  return line.slice(at);
}

/** A table row with its outer bars. A bar inside code is part of the code. */
function row(line: string): string {
  const text = line.trim().replace(/`[^`]+`/g, (code) => code.replace(/\\?\|/g, "\\|"));
  const ends = /(?:^|[^\\])(?:\\\\)*\|$/.test(text);
  return `${text.startsWith("|") ? "" : "| "}${text}${ends ? "" : " |"}`;
}

function isDivider(line: string | undefined): boolean {
  if (!line?.includes("|")) return false;
  const found = cells(row(line));
  return found.length > 0 && found.every((cell) => /^:?-+:?$/.test(cell));
}

const isRow = (line: string | undefined) => !!line?.includes("|") && !ITEM.test(line) && !QUOTE.test(line) && !HEADING.test(line);

/** The code after the fence at `at`, up to a closing one or the end, and the line it ends at. */
function fenced(lines: string[], at: number, mark: string, indent: number) {
  const code: string[] = [];
  let longest = 2;
  let end = at + 1;
  for (; end < lines.length; end += 1) {
    const text = lines[end].trim();
    if (text.length >= mark.length && text === mark[0].repeat(text.length)) break;
    longest = Math.max(longest, /^`*/.exec(text)?.[0].length ?? 0);
    code.push(unindent(lines[end], indent));
  }
  // The parser ends code at the first line equal to its fence, so the fence is longer than any in it.
  return { code, ticks: "`".repeat(longest + 1), end };
}

/** The table whose head is at `at`, and its last line. */
function table(lines: string[], at: number) {
  const head = row(lines[at]);
  const rows: string[] = [];
  let end = at + 1;
  for (; isRow(lines[end + 1]); end += 1) rows.push(row(lines[end + 1]));
  // The parser drops the cells a row has beyond the head, so the head is made as wide as the widest row.
  const named = cells(head).length;
  const width = rows.reduce((most, text) => Math.max(most, cells(text).length), named);
  if (rows.length * width > MAX_TABLE_CELLS) return { text: ["```", ...lines.slice(at, end + 1), "```"], end };
  return { text: [head + " |".repeat(width - named), `|${" --- |".repeat(width)}`, ...rows], end };
}

function rewrite(source: string[], depth: number): string[] {
  const lines = [...source];
  const lastTildes = lines.reduce((last, line, at) => (TILDES.test(line) ? at : last), -1);
  const out: string[] = [];
  let open: Item[] = [];
  /** Markers whose text comes next: it is read as a line of its own, as it may start code or a table. */
  let lead = "";
  /** Writes a block, already indented to its item, after the markers that wait for it. */
  const write = (block: string[]) => {
    for (const text of block) {
      out.push(lead + text.slice(lead.length));
      lead = "";
    }
  };
  /** Closes the items a line at this indent is not part of, and returns where its text goes. */
  const place = (indent: number) => {
    open = open.filter((item) => item.from < indent);
    return " ".repeat(open.at(-1)?.body ?? 0);
  };
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at].replace(/^[ \t]+/, (space) => space.replaceAll("\t", "    "));
    const indent = indentOf(line);
    if (!line.trim()) {
      out.push("");
      continue;
    }
    if (depth < MAX_BLOCK_DEPTH && QUOTE.test(line)) {
      const quoted: string[] = [];
      for (; at < lines.length && QUOTE.test(lines[at]); at += 1) quoted.push(lines[at].replace(/^[ \t]*> ?/, ""));
      at -= 1;
      const pad = place(indent);
      write(rewrite(quoted, depth + 1).map((text) => `${pad}> ${text}`));
      continue;
    }
    const code = FENCE.exec(line.trimEnd());
    const item = ITEM.exec(line);
    // Tildes that nothing closes are decoration, as in 哈哈~~~, and not the start of code.
    if (code && (code[1] || at < lastTildes)) {
      const pad = place(indent);
      const block = fenced(lines, at, code[1] ?? code[3], indent);
      const info = (code[2] ?? code[4]).trim();
      const language = /^[A-Za-z0-9+#-]+(?=$|[\s:,{])/.exec(info)?.[0] ?? "";
      // Words after a fence that name no language, such as a file name, stay as a line above the code.
      const above = info && !language ? [info] : [];
      write([...above, block.ticks + language, ...block.code, block.ticks].map((text) => pad + text));
      at = block.end;
    } else if (RULE.test(line)) {
      write([`${place(indent)}---`]);
    } else if (item) {
      const before = open;
      // One more space than the item above is a slip; two or more make a list inside it.
      const pad = place(indent - 1);
      const written = item[1] ? Number(item[1]) : null;
      const previous = before[open.length];
      let shown = written ?? 0;
      if (previous && (previous.written === null) === (written === null)) {
        // `1. 1. 1.` counts up. Any other number that does not follow starts a list of its own, to keep it.
        const follows = written === null || written === previous.shown + 1 || written === previous.written;
        if (follows) {
          shown = previous.shown + 1;
          while (out.at(-1) === "") out.pop();
        } else out.push("");
      }
      const marker = written === null ? "- " : `${item[1]}. `;
      open.push({ from: indent, body: pad.length + marker.length, written, shown });
      if (item[2] && open.length <= MAX_BLOCK_DEPTH) {
        // Read the rest of this line again, as a line of its own inside the item.
        lead = (lead || pad) + marker;
        lines[at] = " ".repeat(line.length - item[2].length) + item[2];
        at -= 1;
      } else write([pad + marker + item[2]]);
    } else if (isRow(line) && isDivider(lines[at + 1])) {
      const pad = place(indent);
      const block = table(lines, at);
      write(block.text.map((text) => pad + text));
      at = block.end;
    } else {
      const pad = place(indent);
      write([open.length ? pad + line.trimStart() : line]);
    }
  }
  return out;
}

/** The same text with its lists, rules, fences and tables written the way the parser reads them. */
export function strictMarkdown(text: string): string {
  return rewrite(text.replace(/\r\n?/g, "\n").split("\n"), 0).join("\n");
}
