import { Children, createContext, createElement, type FunctionComponent, Fragment, type ReactNode, useContext, useMemo, useState } from "react";
import { type Block, type Inline, parseArticleMarkdown } from "./article-markdown.ts";
import { t } from "./i18n.ts";
import { Icon } from "./ui.tsx";

/**
 * An article body drawn from the daemon's Markdown. Every element here is built from the
 * parsed tree: nothing from the article is inserted as HTML.
 */
export function ArticleMarkdown({ markdown }: { markdown: string }) {
  const blocks = useMemo(() => parseArticleMarkdown(markdown), [markdown]);
  return el("div", { className: "article-body" }, blocks.map(block));
}

/**
 * An element with these children. The tree never changes after it is parsed, so its nodes
 * take their position as key. Passed one by one, 125,000 of them would overflow the stack.
 */
export function el(tag: string, props: Record<string, unknown> | null, children: ReactNode[]): ReactNode {
  return createElement(tag, props, Children.toArray(children));
}

/** The dialog's own headings take the first levels, so the article's start below them. */
const HEADINGS = ["h4", "h4", "h5", "h6", "h6", "h6"];

export type CodeProps = { language: string; text: string };

/** What draws a code block. An article shows its text alone; a chat message replaces this. */
export const CodeView = createContext<FunctionComponent<CodeProps>>(({ text }) => (
  <pre>
    <code>{text}</code>
  </pre>
));

function Code(props: CodeProps) {
  return createElement(useContext(CodeView), props);
}

export function block(node: Block): ReactNode {
  switch (node.kind) {
    case "heading":
      return el(
        HEADINGS[node.level - 1] ?? "h6",
        { className: `article-heading level-${node.level}` },
        node.children.map((child) => inline(child, false)),
      );
    case "paragraph":
      return el(
        "p",
        null,
        node.children.map((child) => inline(child, false)),
      );
    case "rule":
      return <hr />;
    case "code":
      return <Code language={node.language} text={node.text} />;
    case "quote":
      return el("blockquote", null, node.children.map(block));
    case "list":
      return el(
        node.ordered ? "ol" : "ul",
        node.ordered ? { start: node.start } : null,
        node.items.map((item) => el("li", null, item.map(block))),
      );
    case "table": {
      const row = (tag: string, props: Record<string, unknown> | null, cells: Inline[][]) =>
        el(
          "tr",
          null,
          cells.map((cell) =>
            el(
              tag,
              props,
              cell.map((child) => inline(child, false)),
            ),
          ),
        );
      return (
        <div className="article-table">
          <table>
            <thead>{row("th", { scope: "col" }, node.head)}</thead>
            {el(
              "tbody",
              null,
              node.rows.map((cells) => row("td", null, cells)),
            )}
          </table>
        </div>
      );
    }
  }
}

function inline(node: Inline, insideLink: boolean): ReactNode {
  switch (node.kind) {
    case "text":
      return node.text;
    case "break":
      return <br />;
    case "code":
      return <code>{node.text}</code>;
    case "strong":
      return el(
        "strong",
        null,
        node.children.map((child) => inline(child, insideLink)),
      );
    case "emphasis":
    case "strike":
      return el(
        node.kind === "strike" ? "del" : "em",
        null,
        node.children.map((child) => inline(child, insideLink)),
      );
    case "link": {
      const children = node.children.map((child) => inline(child, true));
      if (insideLink) return createElement(Fragment, null, Children.toArray(children));
      return el("a", { href: node.href, target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" }, children);
    }
    case "image":
      return <ArticleImage src={node.src} alt={node.alt} linked={insideLink} />;
  }
}

/**
 * A picture the article names by address, loaded by the browser without a referrer. One
 * that does not load leaves a link to it in its place (or a label when already inside a link).
 */
function ArticleImage({ src, alt, linked }: { src: string; alt: string; linked: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = failedSrc === src;
  if (failed) {
    if (linked)
      return (
        <span className="article-image-missing">
          <Icon name="image-off" />
          <span>{alt || t("articleReader.imageNotShown")}</span>
        </span>
      );
    return (
      <a className="article-image-missing" href={src} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <Icon name="image-off" />
        <span>{alt || t("articleReader.imageNotShown")}</span>
        <span className="article-image-open">{t("articleReader.openImage")}</span>
      </a>
    );
  }
  return <img className="article-image" src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />;
}
