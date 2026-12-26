import test from "node:test";
import assert from "node:assert/strict";
import { chatFolder, folderPreview, noticeSenderName, withChatFolders } from "../src/chat-folders/chat-folders.ts";
import { chatListRoute, useSidebarFolder } from "../src/chat-folders/use-sidebar-folder.ts";
import { buildChatSidebarItems } from "../src/minimized-groups.ts";
import { mountHook } from "./fixtures/react-dom-harness.mjs";

const business = (businessKind) => ({ category: "business", namespace: "wechat", businessKind, businessType: null, openIm: null });
const unknown = { category: "unknown", namespace: "wechat", businessKind: null, businessType: null, openIm: null };
const chat = (id, seconds, over = {}) => ({
  id,
  displayName: id,
  classification: unknown,
  muted: false,
  pinned: false,
  folded: false,
  badgeCount: 0,
  lastMessage: { id: `m-${id}`, createdAt: String(seconds) },
  ...over,
});

test("each kind of account goes to its folder and everyone else keeps a row", () => {
  assert.equal(chatFolder(chat("gh_a", 1, { classification: business("official_account") })), "official");
  assert.equal(chatFolder(chat("gh_b", 1, { classification: business("service_account") })), "service");
  assert.equal(chatFolder(chat("gh_c", 1, { classification: business("enterprise_child") })), "service");
  assert.equal(chatFolder(chat("gh_d", 1, { classification: business("service_account"), muted: null })), "notices");
  assert.equal(chatFolder(chat("gh_e@app", 1, { muted: null })), "notices");
  assert.equal(chatFolder(chat("notifymessage", 1, { muted: null })), "notices");
  assert.equal(chatFolder(chat("gh_245d55d57927", 1, { muted: null })), "notices");
  // An Official Account keeps its place after you unfollow it.
  assert.equal(chatFolder(chat("gh_u", 1, { classification: business("official_account"), muted: null })), "official");
  // WeChat Pay stands alone however it is classified.
  assert.equal(chatFolder(chat("gh_3dfda90e39d6", 1, { classification: business("service_account") })), null);
  assert.equal(chatFolder(chat("gh_f", 1, { classification: business("official_account"), pinned: true })), null);
  assert.equal(chatFolder(chat("wxid_friend", 1)), null);
  assert.equal(chatFolder(chat("bot@weclaw", 1)), null);
  assert.equal(chatFolder(chat("gh_unsynced", 1, { muted: null })), null);
});

test("a folder sits at its newest chat's time, below pinned chats, and leaves muted chats out of its number", () => {
  const official = { classification: business("official_account") };
  const service = { classification: business("service_account") };
  const items = withChatFolders(
    buildChatSidebarItems([
      chat("pinned", 1, { pinned: true }),
      chat("gh_o1", 90, { ...official, badgeCount: 2 }),
      chat("friend", 80),
      chat("gh_s1", 70, { ...service, badgeCount: 3 }),
      chat("gh_s2", 60, { ...service, muted: true, badgeCount: 5 }),
      chat("old", 50),
      chat("gh_o2", 40, official),
    ]),
  );
  assert.deepEqual(
    items.map((item) => (item.kind === "folder" ? item.folder : item.thread.id)),
    ["pinned", "official", "friend", "service", "old"],
  );
  assert.deepEqual([items[1].threads.length, items[1].latest.id], [2, "gh_o1"]);
  assert.deepEqual([items[3].unread, items[3].unreadChats], [3, 2]);
});

test("a Mini Program is named by its card, and the folder preview leaves the name out", () => {
  const summary = { kind: "template_notification", accountName: "Parcel Box", title: "Ready to collect", fields: [] };
  const thread = chat("gh_box@app", 1, { lastMessage: { id: "m", createdAt: "1", text: "x", summary } });
  assert.equal(noticeSenderName(thread, thread.id), "Parcel Box");
  assert.equal(noticeSenderName(thread, "Saved name"), "Saved name");
  assert.equal(folderPreview(thread), "Ready to collect");
});

test("a chat without a last message doesn't pull a folder above newer chats", () => {
  const items = withChatFolders(
    buildChatSidebarItems([
      chat("a", 100),
      { ...chat("empty", 0), lastMessage: null },
      chat("b", 80),
      chat("gh_o", 50, { classification: business("official_account") }),
      chat("c", 40),
    ]),
  );
  assert.deepEqual(
    items.map((item) => (item.kind === "folder" ? item.folder : item.thread.id)),
    ["a", "empty", "b", "official", "c"],
  );
});

test("Back from an account's chat leads to its folder, or to the flat list while a filter is on", () => {
  const here = { server: "s", account: "a" };
  const list = { name: "chats", ...here };
  const official = chat("gh_o", 1, { classification: business("official_account") });
  assert.deepEqual(chatListRoute(official, here, list, false), { name: "chat-folder", ...here, folder: "official" });
  assert.equal(chatListRoute(official, here, list, true), list);
  // A notice sender's chat isn't opened from the timeline.
  assert.equal(chatListRoute(chat("gh_n@app", 1, { muted: null }), here, list, false), list);
  assert.equal(chatListRoute(chat("friend", 1), here, list, false), list);
  assert.equal(chatListRoute(undefined, here, list, false), list);
});

test("the sidebar keeps a folder open while its chats are read, and never lists the timeline's senders", async () => {
  const here = { server: "s", account: "a" };
  const threads = [chat("gh_o", 1, { classification: business("official_account") }), chat("friend", 2)];
  const hook = await mountHook((route) => useSidebarFolder(threads, route), { name: "chat-folder", ...here, folder: "official" });
  const steps = [
    [{ name: "chat", ...here, thread: "gh_o" }, "official"],
    [{ name: "chat", ...here, thread: "friend" }, null],
    [{ name: "chat-folder", ...here, folder: "service" }, "service"],
    [{ name: "chats", ...here }, null],
    [{ name: "chat-folder", ...here, folder: "notices" }, null],
  ];
  assert.equal(hook.current(), "official");
  for (const [route, folder] of steps) {
    await hook.rerender(route);
    assert.equal(hook.current(), folder, JSON.stringify(route));
  }
  await hook.unmount();
});
