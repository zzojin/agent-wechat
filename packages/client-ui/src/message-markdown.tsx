import { createElement, useMemo } from "react";
import { isClawBotChat, type NativeMessage } from "@agent-wechat/shared";
import { type Block, ESCAPED_TILDE, type Inline, parseArticleMarkdown, webAddress } from "./article-markdown.ts";
import { block, CodeView } from "./article-markdown-view.tsx";
import { strictMarkdown } from "./chat-markdown.ts";
import { emojiText } from "./emoji-text.ts";
import { MessageCode } from "./message-code.tsx";
import { messagePresentation } from "./message-presentation.ts";
import "./message-markdown.css";

/** Whether a message is drawn as Markdown: the texts a ClawBot answers with, never what people type. */
export function showsMarkdown(message: NativeMessage): boolean {
  return message.direction === "incoming" && isClawBotChat(message.threadId) && messagePresentation(message) === "text";
}

const text = (value: string): Inline => ({ kind: "text", text: value.replaceAll(ESCAPED_TILDE, "~") });

/** `~~struck~~`, also around other formatting. One tilde, as in 周一~周三, or three stay text. */
function struck(nodes: Inline[]): Inline[] {
  const out: Inline[] = [];
  let open = -1;
  for (const node of nodes) {
    if (node.kind !== "text") {
      out.push(node);
      continue;
    }
    let end = 0;
    for (const match of node.text.matchAll(/~+/g)) {
      const after = match.index + match[0].length;
      const opens = open < 0 && !/\s/.test(node.text.charAt(after));
      const closes = open >= 0 && !/\s/.test(node.text.charAt(match.index - 1));
      if (match[0].length !== 2 || !(opens || closes)) continue;
      if (match.index > end) out.push(text(node.text.slice(end, match.index)));
      end = after;
      if (opens) open = out.length;
      else {
        out.push({ kind: "strike", children: out.splice(open) });
        open = -1;
      }
    }
    if (end < node.text.length) out.push(text(node.text.slice(end)));
  }
  if (open >= 0) out.splice(open, 0, text("~~"));
  return out;
}

/** A web address in running text. It ends at Chinese text, dashes and full-width punctuation. */
const ADDRESS = /https?:\/\/[^\s<>"'`|\\^{}\u2014-\u201d\u2026\u3000-\u9fff\uff00-\uffef]+/gi;

/** The address without what belongs to the sentence: punctuation at its end, and a bracket with no partner in it. */
function addressOnly(found: string): string {
  const count = (char: string) => found.split(char).length - 1;
  /** How many more closing brackets than opening ones there are. */
  const extra = { ")": count(")") - count("("), "]": count("]") - count("[") };
  let end = found.length;
  for (; end > 0; end -= 1) {
    const last = found[end - 1];
    if (last === "(") extra[")"] += 1;
    else if (last === "[") extra["]"] += 1;
    else if (last === ")" || last === "]") {
      if (extra[last] <= 0) break;
      extra[last] -= 1;
    } else if (!".,;:!?*~".includes(last)) break;
  }
  return found.slice(0, end);
}

/** Text with its addresses as links and emoji aliases as emoji. */
function linked(value: string): Inline[] {
  const out: Inline[] = [];
  let end = 0;
  for (const match of value.matchAll(ADDRESS)) {
    const address = addressOnly(match[0]);
    const href = webAddress(address);
    if (!href) continue;
    if (match.index > end) out.push(text(emojiText(value.slice(end, match.index))));
    out.push({ kind: "link", href, children: [text(address)] });
    end = match.index + address.length;
  }
  if (end < value.length) out.push(text(emojiText(value.slice(end))));
  return out;
}

/** Emoji aliases stay as written in code, and a picture becomes a link: a message never loads one by itself. */
function chatInline(nodes: Inline[], insideLink = false): Inline[] {
  return struck(nodes).flatMap((node): Inline[] => {
    switch (node.kind) {
      case "text":
        return insideLink ? [text(emojiText(node.text))] : linked(node.text);
      case "image":
        return [{ kind: "link", href: node.src, children: [text(node.alt || node.src)] }];
      case "strong":
      case "emphasis":
      case "strike":
        return [{ ...node, children: chatInline(node.children, insideLink) }];
      case "link":
        return [{ ...node, children: chatInline(node.children, true) }];
      default:
        return [node];
    }
  });
}

function chatBlock(node: Block): Block {
  switch (node.kind) {
    case "heading":
    case "paragraph":
      return { ...node, children: chatInline(node.children) };
    case "quote":
      return { ...node, children: node.children.map(chatBlock) };
    case "list":
      return { ...node, items: node.items.map((item) => item.map(chatBlock)) };
    case "table":
      return { ...node, head: node.head.map((cell) => chatInline(cell)), rows: node.rows.map((row) => row.map((cell) => chatInline(cell))) };
    default:
      return node;
  }
}

/** A message drawn from its Markdown with the article reader's parser: no HTML from it is ever inserted. */
export function MessageMarkdown({ text }: { text: string }) {
  const blocks = useMemo(() => parseArticleMarkdown(strictMarkdown(text), true).map(chatBlock), [text]);
  return <CodeView value={MessageCode}>{createElement("div", { className: "message-markdown" }, ...blocks.map(block))}</CodeView>;
}
