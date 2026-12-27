import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { NativeThread } from "@agent-wechat/shared";
import type { Connection } from "./connection.ts";
import { ConversationAvatar } from "./avatars.tsx";
import { ThreadRowMenu } from "./conversation-row-overlays.tsx";
import { t } from "./i18n.ts";
import { Spinner } from "./primitives/spinner.tsx";
import { FoldFeedback } from "./thread-folding.tsx";
import { PinFeedback } from "./thread-pinning.tsx";
import { threadPreview, unreadMark, waitingLabel } from "./thread-preview.ts";
import { ThreadTime, UnreadBadge } from "./thread-row-parts.tsx";
import { UnreadFeedback } from "./thread-unread.tsx";
import { Icon } from "./ui.tsx";
import { useDismissableLayer } from "./use-dismissable-layer.ts";
import { useLongPress } from "./use-long-press.ts";

export function ConversationRow({
  connection,
  account,
  thread,
  name,
  selected,
  select,
  heading,
  divider,
  liveCall,
}: {
  connection: Connection;
  account: string;
  thread: NativeThread;
  name: string;
  selected: boolean;
  select: () => void;
  heading?: boolean;
  divider?: boolean;
  liveCall?: "active" | "invitation";
}) {
  const model = connection.threadPinning(account, thread.id);
  const pin = useSyncExternalStore(model.subscribe, model.snapshot);
  const muteModel = connection.threadMuting(account, thread.id);
  const mute = useSyncExternalStore(muteModel.subscribe, muteModel.snapshot);
  const foldModel = connection.threadFolding(account, thread.id);
  const fold = useSyncExternalStore(foldModel.subscribe, foldModel.snapshot);
  const unreadModel = connection.threadUnread(account, thread.id);
  const unreadState = useSyncExternalStore(unreadModel.subscribe, unreadModel.snapshot);
  const [open, setOpen] = useState(false);
  const [contextPoint, setContextPoint] = useState<{ x: number; y: number } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focused = document.activeElement === trigger.current ? trigger.current : null;
  useLayoutEffect(() => {
    if (focused?.isConnected && document.activeElement === document.body) focused.focus({ preventScroll: true });
  });
  const close = (restore = false) => {
    setOpen(false);
    setContextPoint(null);
    if (restore) trigger.current?.focus({ preventScroll: true });
  };
  useDismissableLayer(open, {
    isInside: (target) => Boolean(menu.current?.contains(target)),
    onDismiss: () => close(false),
    onEscapeDismiss: () => close(true),
  });
  useLayoutEffect(() => {
    if (!open) return;
    const items = menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)');
    (items?.[0] ?? menu.current)?.focus();
    const scrolled = (event: Event) => {
      const target = event.target;
      if (event.type === "resize" || target === document || (target instanceof Element && target.contains(trigger.current))) close(true);
    };
    window.addEventListener("resize", scrolled);
    document.addEventListener("scroll", scrolled, true);
    return () => {
      window.removeEventListener("resize", scrolled);
      document.removeEventListener("scroll", scrolled, true);
    };
  }, [open]);
  const openMenu = (point: { x: number; y: number } | null) => {
    setContextPoint(point);
    setOpen(true);
  };
  useLongPress(trigger, openMenu);
  const anchor = trigger.current?.getBoundingClientRect();
  const displayedPin = pin.preview ?? pin.pinned;
  const label = displayedPin ? t("conversationRow.unpinChat") : t("conversationRow.pinChat");
  const muteLabel = mute.muted ? t("conversationRow.unmuteNotifications") : t("conversationRow.muteNotifications");
  const saving = pin.saving || mute.saving || fold.saving || unreadState.busy;
  const unread = unreadMark(thread);
  const preview = threadPreview(thread);
  const waiting = waitingLabel(thread);
  return (
    <div className="thread-list-item" data-thread-id={thread.id}>
      {heading && <div className="pinned-heading">{t("conversationRow.pinned")}</div>}
      {divider && <div className="pinned-divider" aria-hidden="true" />}
      <button
        type="button"
        ref={trigger}
        className={`chat-row ${selected ? "selected" : ""}`}
        onClick={select}
        aria-current={selected ? "true" : undefined}
        aria-keyshortcuts="Shift+F10 ContextMenu"
        onContextMenu={(event) => {
          event.preventDefault();
          openMenu({ x: event.clientX, y: event.clientY });
        }}
        onKeyDown={(event) => {
          if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
          event.preventDefault();
          openMenu(null);
        }}
      >
        <span className="chat-row-picture">
          <ConversationAvatar connection={connection} account={account} username={thread.id} name={name} members={thread.avatarMembers} />
          {unread && (
            <UnreadBadge
              count={unread.badge}
              label={unread.messages > 0 ? t("conversationRow.unread", { unreadCount: unread.badge ?? unread.messages }) : t("conversationRow.markedUnread")}
            />
          )}
        </span>
        <div className="chat-copy">
          <div className="chat-top">
            <span className="chat-name">{name}</span>
            {liveCall && (
              <span className="thread-call-pill">
                <span className="call-live-dot" aria-hidden="true" />
                {liveCall === "active" ? t("calls.liveBadge") : t("calls.joinBadge")}
              </span>
            )}
            <ThreadTime value={thread.lastMessage?.createdAt} />
          </div>
          <div className="preview-row">
            <span className="preview">
              {unread && unread.badge === undefined && unread.messages > 1 && (
                <span aria-hidden="true">{t("conversationRow.unreadMessages", { count: unread.messages })} </span>
              )}
              {waiting && <span className="preview-waiting">{waiting}</span>}
              {waiting ? preview.slice(waiting.length) : preview}
            </span>
            {saving ? (
              <Spinner size="xs" className="pin-spinner" />
            ) : (
              thread.muted === true && (
                <span className="chat-muted" role="img" aria-label={t("conversationRow.notificationsMuted")}>
                  <Icon name="bell-off" />
                </span>
              )
            )}
          </div>
        </div>
        {thread.pinned === true && <span className="sr-only">{t("conversationRow.pinned2")}</span>}
      </button>
      <PinFeedback model={model} />
      <PinFeedback model={muteModel} kind="notification" />
      <FoldFeedback model={foldModel} />
      <UnreadFeedback model={unreadModel} />
      {open && (
        <ThreadRowMenu
          menu={menu}
          name={name}
          anchor={anchor}
          contextPoint={contextPoint}
          isGroup={thread.id.endsWith("@chatroom")}
          unread={unreadState}
          unreadModel={unreadModel}
          pin={pin}
          pinModel={model}
          pinLabel={label}
          mute={mute}
          muteModel={muteModel}
          muteLabel={muteLabel}
          fold={fold}
          foldModel={foldModel}
          close={close}
        />
      )}
    </div>
  );
}
