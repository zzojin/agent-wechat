import "./chat-folders.css";
import { categoryLabel } from "../conversation-filters.ts";
import { t } from "../i18n.ts";
import { ChatFolderIcon } from "./chat-folder-icon.tsx";
import { type ChatFolderEntry, type ChatFolderId, folderPreview } from "./chat-folders.ts";

/** A folder's name. The account folders share their names with the category filters. */
export function chatFolderName(folder: ChatFolderId): string {
  return folder === "notices" ? t("chatFolders.notices") : categoryLabel(folder);
}

export function ChatFolderRow({
  entry,
  latestName,
  selected,
  divider,
  onOpen,
}: {
  entry: ChatFolderEntry;
  latestName: string;
  selected: boolean;
  divider?: boolean;
  onOpen: () => void;
}) {
  // Subscriptions push all day, so they show a dot like in WeChat; the other two show a number.
  const count = entry.folder === "official" ? 0 : entry.unread;
  return (
    <div className="thread-list-item" data-chat-folder={entry.folder}>
      {divider && <div className="pinned-divider" aria-hidden="true" />}
      <button type="button" className={`chat-row ${selected ? "selected" : ""}`} aria-current={selected ? "true" : undefined} onClick={onOpen}>
        <ChatFolderIcon folder={entry.folder} />
        <div className="chat-copy">
          <div className="chat-top">
            <span className="chat-name">{chatFolderName(entry.folder)}</span>
          </div>
          <div className="preview-row">
            <span className="preview">{t("threadFold.latestPreview", { name: latestName, preview: folderPreview(entry.latest) })}</span>
            {count > 0 ? (
              <span className="count">{count > 99 ? "99+" : count}</span>
            ) : (
              entry.unreadChats > 0 && <span className="chat-folder-dot" role="img" aria-label={t("threadFold.unreadChats", { count: entry.unreadChats })} />
            )}
          </div>
        </div>
      </button>
    </div>
  );
}
