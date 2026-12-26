import { useEffect, useRef, useState } from "react";
import type { NativeThread } from "@agent-wechat/shared";
import type { Route } from "../routes.ts";
import { chatFolder, type ChatFolderId, isChatFolderId } from "./chat-folders.ts";

/** The folder the address names, if any. */
export function routeChatFolder(route: Route | null): ChatFolderId | null {
  return route?.name === "chat-folder" && isChatFolderId(route.folder) ? route.folder : null;
}

/** The folder whose accounts the sidebar lists. It stays open while its chats are read, and closes when another chat opens. */
export function useSidebarFolder(threads: readonly NativeThread[], route: Route | null): ChatFolderId | null {
  const routed = routeChatFolder(route);
  const [open, setOpen] = useState(routed);
  const list = route?.name === "chats" || route?.name === "contacts";
  const chat = route && "thread" in route ? route.thread : null;
  const known = useRef(threads);
  known.current = threads;
  useEffect(() => {
    if (routed || list) setOpen(routed);
    else if (chat) {
      const thread = known.current.find((item) => item.id === chat);
      if (thread) setOpen((folder) => (chatFolder(thread) === folder ? folder : null));
    }
  }, [routed, list, chat]);
  const folder = routed ?? (list ? null : open);
  return folder === "notices" ? null : folder;
}

/** Where Back leads from a chat: the account folder that lists it, or the chat list, which a category filter keeps flat. */
export function chatListRoute(thread: NativeThread | undefined, here: { server: string; account: string }, listRoute: Route, filtered: boolean): Route {
  const folder = thread && !filtered ? chatFolder(thread) : null;
  return folder && folder !== "notices" ? { name: "chat-folder", ...here, folder } : listRoute;
}
