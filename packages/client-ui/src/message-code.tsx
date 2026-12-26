import { createElement, useEffect, useMemo, useState } from "react";
import { type CodeProps, el } from "./article-markdown-view.tsx";
import { codeParts } from "./code-colors.ts";
import { t } from "./i18n.ts";
import "./message-code.css";

/** A code block in a message: its language, a button that copies it, and its text in colors. */
export function MessageCode({ language, text }: CodeProps) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const parts = useMemo(() => codeParts(text, language), [text, language]);
  useEffect(() => {
    if (copy === "idle") return;
    const timer = setTimeout(() => setCopy("idle"), 2000);
    return () => clearTimeout(timer);
  }, [copy]);
  return (
    <div className="message-code">
      <div className="message-code-head">
        <span>{language}</span>
        <button
          type="button"
          onClick={() => {
            if (!navigator.clipboard?.writeText) {
              setCopy("failed");
              return;
            }
            void navigator.clipboard
              .writeText(text)
              .then(() => setCopy("copied"))
              .catch(() => setCopy("failed"));
          }}
        >
          {copy === "copied" ? t("voiceTranscript.copied") : copy === "failed" ? t("voiceTranscript.copyFailed") : t("voiceTranscript.copy")}
        </button>
      </div>
      <pre>
        {el(
          "code",
          null,
          parts.map((part) => (part.kind ? createElement("span", { className: `code-${part.kind}` }, part.text) : part.text)),
        )}
      </pre>
    </div>
  );
}
