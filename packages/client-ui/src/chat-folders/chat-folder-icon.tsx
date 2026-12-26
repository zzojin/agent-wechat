import type { ReactNode } from "react";
import "./chat-folder-icon.css";
import type { ChatFolderId } from "./chat-folders.ts";

/**
 * WeChat's mark for each folder, redrawn as vectors on a 48-unit square. A mark has no
 * tile, size or corners of its own: the tile is the shared `.avatar`, so folder icons
 * always match the avatars around them. If WeChat changes a mark, replace it here and
 * its colour in `chat-folder-icon.css`.
 */
const FOLDER_MARKS: Record<ChatFolderId, ReactNode> = {
  official: (
    <>
      <path d="M12.2 14.4c0-.7.7-1.1 1.3-.8l5 2.3c2.8 1.3 4.6 4.1 4.6 7.2v9.9c0 .7-.7 1.1-1.3.8l-5-2.3c-2.8-1.3-4.6-4.1-4.6-7.2z" />
      <path d="M35.9 14.4c0-.7-.7-1.1-1.3-.8l-5 2.3c-2.8 1.3-4.6 4.1-4.6 7.2v9.9c0 .7.7 1.1 1.3.8l5-2.3c2.8-1.3 4.6-4.1 4.6-7.2z" />
    </>
  ),
  service: (
    <>
      <path d="M15.9 14.1c.7-1.2 2.5-1.2 3.2 0l4.9 9v1.8l-4.9 9c-.7 1.2-2.5 1.2-3.2 0l-4.7-8.5c-.5-.9-.5-1.9 0-2.8z" />
      <path d="M32.1 14.1c-.7-1.2-2.5-1.2-3.2 0l-4.9 9v1.8l4.9 9c.7 1.2 2.5 1.2 3.2 0l4.7-8.5c.5-.9.5-1.9 0-2.8z" />
    </>
  ),
  notices: (
    <>
      <path d="M10.8 21c0-.7.5-1.2 1.2-1.2h.3c.4 0 .8.3.8.7v7c0 .4-.4.7-.8.7H12c-.7 0-1.2-.5-1.2-1.2zM13.8 20.5l22.1-7.2c.8-.3 1.5.2 1.5 1v19.5c0 .8-.7 1.3-1.5 1L13.8 27.6z" />
      <path d="M17.9 29.4c-.2 1.5.4 2.5 1.7 2.9l4.2 1.4c1.2.4 2.1 0 2.7-1.3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>
  ),
};

/** A folder's icon, in the same frame as a conversation's avatar. */
export function ChatFolderIcon({ folder }: { folder: ChatFolderId }) {
  return (
    <span className="conversation-avatar" aria-hidden="true">
      <span className={`avatar chat-folder-icon is-${folder}`}>
        <svg viewBox="0 0 48 48" fill="currentColor" aria-hidden="true">
          {FOLDER_MARKS[folder]}
        </svg>
      </span>
    </span>
  );
}
