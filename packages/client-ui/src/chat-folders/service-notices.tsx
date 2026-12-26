import { memo, useEffect, useMemo, useSyncExternalStore } from "react";
import type { NativeMessage, NativeThread } from "@agent-wechat/shared";
import "./service-notices.css";
import { HubAvatar } from "../avatars.tsx";
import type { Connection } from "../connection.ts";
import { formatLocale, t, useLanguage } from "../i18n.ts";
import { MessageSummaryCard } from "../message-summary.tsx";
import { messageDate } from "../message-time.ts";
import { router } from "../router.ts";
import type { Route } from "../routes.ts";
import { messageSummary } from "../thread-preview.ts";
import { Button, Notice, NoticeAction, NoticeDescription } from "../ui.tsx";
import { ChatFolderIcon } from "./chat-folder-icon.tsx";
import { chatFolderName } from "./chat-folder-row.tsx";
import { chatFolderThreads, noticeSenderName } from "./chat-folders.ts";
import { ServiceNotices } from "./service-notices-store.ts";
import { useNoticeReading } from "./use-notice-reading.ts";

export const NoticeCard = memo(function NoticeCard({
  message,
  senderName,
  connection,
  account,
}: {
  message: NativeMessage;
  senderName: string;
  connection: Connection;
  account: string;
}) {
  useLanguage();
  return (
    <article data-notice-id={message.id}>
      <p className="service-notice-time">
        {messageDate(message.createdAt).toLocaleString(formatLocale(), { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      </p>
      <div className="service-notice-card">
        <div className="service-notice-sender">
          <HubAvatar connection={connection} account={account} username={message.threadId} name={senderName} />
          <span>{senderName}</span>
        </div>
        {message.summary && !message.recall ? (
          <MessageSummaryCard summary={message.summary} direction={message.direction} connection={connection} account={account} messageId={message.id} />
        ) : (
          <p className="service-notice-text">{messageSummary(message, null).text}</p>
        )}
      </div>
    </article>
  );
});

/** Every service notification, from Mini Programs and Service Accounts you don't follow, in one timeline. */
export function ServiceNoticesWorkspace({
  connection,
  account,
  threads: allThreads,
  name,
  listRoute,
}: {
  connection: Connection;
  account: string;
  threads: NativeThread[];
  name: (id: string) => string;
  listRoute: Route;
}) {
  const threads = useMemo(() => chatFolderThreads(allThreads, "notices"), [allThreads]);
  const senders = useMemo(() => new Map(threads.map((thread) => [thread.id, thread])), [threads]);
  const { session } = connection;
  const notices = useMemo(() => new ServiceNotices(session, account), [session, account]);
  useEffect(() => notices.start(), [notices]);
  useEffect(() => notices.update(threads), [notices, threads]);
  const state = useSyncExternalStore(notices.subscribe, notices.snapshot);
  const { items, hasOlder, loading, loadingOlder, error } = state;
  const { scroller, onScroll } = useNoticeReading(notices, state);

  return (
    <main className="workspace">
      <header className="chat-header">
        <Button icon="back" label={t("main.backConversations")} className="back-btn" onClick={() => router.up(listRoute)} />
        <ChatFolderIcon folder="notices" />
        <div className="chat-heading">
          <h2>
            <span>{chatFolderName("notices")}</span>
          </h2>
        </div>
      </header>
      <div ref={scroller} className="service-notices" onScroll={onScroll}>
        <div className="service-notices-list">
          {error && (
            <Notice tone="error">
              <NoticeDescription>{error}</NoticeDescription>
              <NoticeAction>
                <button type="button" onClick={() => notices.retry()}>
                  {t("media.retry")}
                </button>
              </NoticeAction>
            </Notice>
          )}
          {hasOlder && (
            <button type="button" className="load-history" disabled={loadingOlder} onClick={() => void notices.loadOlder()}>
              {t("conversationScroll.loadOlderMessages")}
            </button>
          )}
          {items.length === 0 && !error && (
            <p className="service-notices-state">{loading ? t("conversationScroll.loadingMessages") : t("chatFolders.noNotices")}</p>
          )}
          {items.map((message) => {
            const sender = senders.get(message.threadId);
            const card = message.summary?.kind === "template_notification" ? message.summary.accountName?.trim() : undefined;
            const senderName = card || (sender ? noticeSenderName(sender, name(sender.id)) : name(message.threadId));
            return <NoticeCard key={message.id} message={message} senderName={senderName} connection={connection} account={account} />;
          })}
        </div>
      </div>
    </main>
  );
}
