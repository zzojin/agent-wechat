import test from "node:test";
import assert from "node:assert/strict";
import i18next from "i18next";
import { conversationName, messageSummary, threadMessage, threadPreview, orderThreads, unreadMark, waitingLabel } from "../src/thread-preview.ts";

test("unnamed group titles use up to three known members besides the signed-in user", () => {
  const id = "12345678@chatroom";
  const members = [
    { id: "self", displayName: "Alex" },
    { id: "unknown", displayName: "unknown" },
    { id: "a", displayName: "Alice" },
    { id: "b", displayName: "Bob" },
    { id: "c", displayName: "Carol" },
    { id: "d", displayName: "Daniel" },
  ];
  assert.equal(conversationName(id, id, members, "self"), "Group chat · Alice, Bob, Carol");
  assert.equal(conversationName(id, "Book club", members, "self"), "Book club");
  assert.equal(conversationName(id, null, members.slice(0, 2), "self"), "Group chat · …5678");
  assert.equal(conversationName("filehelper", null), "File Transfer");
});

test("thread previews distinguish incoming, own, group and system messages", () => {
  const message = {
    type: 1,
    text: "See you\n  tomorrow",
    direction: "incoming",
    senderName: "Mei Chen",
  };
  const thread = { id: "mei", kind: "direct", lastMessage: message };
  assert.equal(threadPreview(thread), "See you tomorrow");
  assert.equal(
    threadPreview({
      ...thread,
      lastMessage: { ...message, direction: "outgoing" },
    }),
    "You: See you tomorrow",
  );
  assert.equal(threadPreview({ ...thread, kind: "group" }), "Mei Chen: See you tomorrow");
  assert.equal(
    threadPreview({
      ...thread,
      kind: "group",
      lastMessage: { ...message, type: 47, text: "Sticker" },
    }),
    "Mei Chen: [Sticker]",
  );
  assert.equal(
    threadPreview({
      ...thread,
      kind: "group",
      lastMessage: { ...message, type: 10000, text: "Message recalled" },
    }),
    "Message recalled",
  );
});

test("missing history and missing member names have honest fallbacks", () => {
  assert.equal(threadPreview({ lastMessage: null }), "No messages yet");
  assert.equal(threadPreview({}), "Preview unavailable");
  assert.equal(
    threadPreview({
      id: "room@chatroom",
      lastMessage: { type: 1, text: "Hi", senderName: null },
    }),
    "Member: Hi",
  );
});

test("reply and thread excerpts for stickers and location pins never expose transport XML", () => {
  const raw = "<msg>transport metadata</msg>";
  for (const message of [{ type: 47 }, { type: 49, appMessageType: 8 }]) assert.equal(messageSummary({ ...message, body: raw }, "Peer").text, "Sticker");
  for (const [location, expected] of [
    [{ name: "Park", address: "Main Street" }, "Park"],
    [{ name: null, address: "Main Street" }, "Main Street"],
    [{ name: null, address: null }, "Location"],
  ]) {
    assert.equal(messageSummary({ type: 48, body: raw, location }, "Peer").text, expected);
  }
  assert.equal(messageSummary({ type: 48, body: raw }, "Peer").text, "Location");
  assert.equal(messageSummary({ type: 42, body: raw }, "Peer").text, "Shared contact");
  assert.equal(
    messageSummary(
      {
        type: 66,
        body: "[Shared contact]\nChen",
        summary: { kind: "contact_card", cardKind: "wecom", nickname: "Chen" },
      },
      "Peer",
    ).text,
    "[WeCom contact card] Chen",
  );
  assert.equal(
    threadPreview({
      id: "peer",
      kind: "direct",
      lastMessage: {
        id: "t1",
        type: 49,
        direction: "incoming",
        text: "Transfer",
        summary: { kind: "transfer", status: "pending", amountText: "¥0.01", isGroup: false },
      },
    }),
    "[Transfer] ¥0.01 · Pending confirmation",
  );
  assert.equal(
    threadPreview({
      id: "peer",
      kind: "direct",
      lastMessage: {
        id: "c1",
        type: 50,
        direction: "incoming",
        text: "Video call",
        summary: { kind: "call", media: "video", outcome: "connected", durationSeconds: 95 },
      },
    }),
    "[Video call]",
  );
  assert.equal(messageSummary({ type: 49, appMessageType: 19, body: null }, "Peer").text, "Forwarded messages");
  assert.equal(
    messageSummary({ type: 49, appMessageType: 19, body: "[Forwarded messages]\nShared summary" }, "Peer").text,
    "[Forwarded messages] Shared summary",
  );
});

test("chat previews name the message type in brackets, the same from the hub as from a message that just arrived", () => {
  const preview = (lastMessage) => threadPreview({ id: "peer", kind: "direct", lastMessage: { direction: "incoming", ...lastMessage } });
  for (const [type, appMessageType, text, expected, extra] of [
    [3, undefined, "Photo", "[Photo]"],
    [34, undefined, "Voice message", "[Voice message]"],
    [42, undefined, "Shared contact", "[Shared contact]"],
    [43, undefined, "Video", "[Video]"],
    [62, undefined, "Video", "[Video]"],
    [47, undefined, "Sticker", "[Sticker]"],
    [48, undefined, "Location", "[Location]", { body: "Park", location: { name: "Park" } }],
    [50, undefined, "Call", "[Call]"],
    [49, 6, "File", "[File]"],
    [49, 8, "Sticker", "[Sticker]"],
    [49, 19, "Chat history", "[Forwarded messages]", { body: "[Chat History] Team" }],
    [49, 5, "Shared link", "[Shared link]", { link: { title: "" } }],
    [49, 5, "Harbour walks", "Harbour walks", { link: { title: "Harbour walks" } }],
    [49, 2002, "Shared content", "[Shared content]"],
    [49, 57, "File it under Friday", "File it under Friday", { body: "File it under Friday" }],
    [1, undefined, "Photo", "Photo", { body: "Photo" }],
    [10000, undefined, "Message recalled", "Message recalled", { recall: {} }],
  ]) {
    assert.equal(preview({ type, text }), expected, `${type}/${appMessageType} from the hub`);
    assert.equal(preview(threadMessage({ type, appMessageType, direction: "incoming", ...extra }, null)), expected, `${type}/${appMessageType} on arrival`);
  }
  // Quotes, forwarding and recall keep their wording.
  assert.equal(messageSummary({ type: 49, appMessageType: 6 }, null).text, "Attachment");
});

test("an account's own row doesn't repeat its name before an article or a notification", () => {
  const thread = (displayName, summary) => ({
    id: "gh_club",
    displayName,
    lastMessage: { type: 49, text: "", summary: { accountName: "Harbour Club", ...summary } },
  });
  const articles = { kind: "official_account_articles", items: [{ title: "Five quiet trails" }] };
  assert.equal(threadPreview(thread("Harbour Club", articles)), "[Official Account] Five quiet trails");
  assert.equal(threadPreview(thread("Service notifications", articles)), "[Harbour Club] Five quiet trails");
  const notice = { kind: "template_notification", title: "Ferry delayed", fields: [] };
  assert.equal(threadPreview(thread("Harbour Club", notice)), "[Notification] Ferry delayed");
  assert.equal(threadPreview(thread("Service notifications", notice)), "[Harbour Club] Ferry delayed");
});

test("a transfer or red packet you haven't accepted is a reminder while it is the last message", () => {
  const label = (summary, message = {}, id = "peer") => waitingLabel({ id, lastMessage: { type: 49, direction: "incoming", summary, ...message } });
  const transfer = { kind: "transfer", status: "pending", isGroup: false };
  assert.equal(label(transfer), "[Transfer]");
  assert.equal(label({ ...transfer, status: "pending_delayed" }), "[Transfer]");
  assert.equal(label({ ...transfer, status: "accepted" }), undefined);
  assert.equal(label(transfer, { direction: "outgoing" }), undefined);
  assert.equal(label({ ...transfer, isGroup: true }), undefined);
  const packet = { kind: "red_packet", scene: "ordinary", status: "unknown" };
  assert.equal(label(packet), "[Red Packet]");
  assert.equal(label({ ...packet, status: "opened" }), undefined);
  assert.equal(label({ ...packet, status: "expired" }), undefined);
  assert.equal(label({ ...packet, scene: "group" }), undefined);
  assert.equal(label(packet, {}, "room@chatroom"), undefined);
  assert.equal(label(packet, {}, "room@im.chatroom"), undefined);
  assert.equal(label({ kind: "call", media: "video" }), undefined);
  assert.equal(waitingLabel({ id: "peer", lastMessage: null }), undefined);
});

test("a type label that is also an emoji code stays a label", async () => {
  // In Chinese the red packet label, [红包], is also the code of an emoji.
  const thread = {
    id: "peer",
    lastMessage: { type: 49, direction: "incoming", summary: { kind: "red_packet", scene: "ordinary", status: "unknown", greeting: "[Smile]" } },
  };
  await i18next.changeLanguage("zh-CN");
  try {
    assert.equal(waitingLabel(thread), "[红包]");
    assert.equal(threadPreview(thread), "[红包] 🙂");
  } finally {
    await i18next.changeLanguage("en");
  }
});

test("chats that notify have an unread number and quiet ones a dot", () => {
  const mark = (thread) => unreadMark({ id: "peer", unreadCount: 4, ...thread });
  assert.equal(mark({ unreadCount: 0 }), null);
  assert.equal(mark({ unreadCount: null }), null);
  assert.deepEqual(mark({}), { badge: 4, messages: 4 });
  assert.deepEqual(mark({ id: "room@chatroom", muted: false }), { badge: 4, messages: 4 });
  assert.deepEqual(mark({ muted: null }), { badge: 4, messages: 4 }, "an unknown setting still counts");
  assert.deepEqual(mark({ classification: { category: "system" } }), { badge: 4, messages: 4 });
  assert.deepEqual(mark({ badgeCount: 5, markedUnread: true }), { badge: 5, messages: 4 });
  assert.deepEqual(mark({ unreadCount: 0, badgeCount: 1 }), { badge: 1, messages: 0 });
  assert.deepEqual(mark({ muted: true }), { messages: 4 });
  assert.deepEqual(mark({ muted: true, badgeCount: 5 }), { messages: 4 }, "a mark made by hand isn't a message");
  assert.deepEqual(mark({ muted: true, unreadCount: 0, badgeCount: 1 }), { messages: 0 });
  assert.deepEqual(mark({ classification: { category: "business", businessKind: "service_account" } }), { messages: 4 });
  for (const id of ["brandsessionholder", "brandservicesessionholder", "notifymessage", "notification_messages"])
    assert.deepEqual(mark({ id }), { messages: 4 });
});

test("system-notice previews keep supplied wording without a transport-peer author", () => {
  const message = { id: "system", type: 10000, senderId: "peer", direction: "incoming", body: "Location sharing has ended." };
  const lastMessage = messageSummary(message, "Peer name");
  assert.equal(lastMessage.text, message.body);
  assert.equal(lastMessage.senderId, null);
  assert.equal(lastMessage.senderName, null);
  assert.equal(lastMessage.direction, null);
  assert.equal(threadPreview({ id: "example@chatroom", kind: "group", lastMessage }), message.body);
});

test("pat previews show the sentence with no sender prefix in groups or for our own pat", () => {
  // The preview shows the stored sentence; the template isn't read here.
  const summary = { kind: "pat", fromId: "wxid_mei", pattedId: "self", targetsSelf: true, template: "template" };
  const incoming = { type: 49, text: '"Mei" tickled me', direction: "incoming", senderName: "Mei Chen", summary };
  assert.equal(threadPreview({ id: "room@chatroom", kind: "group", lastMessage: incoming }), '"Mei" tickled me');
  const own = {
    type: 49,
    text: "I tickled Mei",
    direction: "outgoing",
    senderName: null,
    summary: { ...summary, fromId: "self", pattedId: "wxid_mei", targetsSelf: false },
  };
  assert.equal(threadPreview({ id: "wxid_mei", kind: "direct", lastMessage: own }), "I tickled Mei");
});

test("recalled thread previews show the replacement notice without an inferred sender prefix", () => {
  assert.equal(messageSummary({ type: 49, appMessageType: 8 }, "Bot").text, "Sticker");
  for (const direction of ["incoming", "outgoing", null]) {
    const message = {
      id: "recalled",
      type: 10000,
      direction,
      senderId: direction === "outgoing" ? "self" : "bot",
      body: "Original text must stay hidden",
      recall: { replacementText: "Nick Bot recalled\n a message" },
    };
    const lastMessage = messageSummary(message, "Bot");
    assert.equal(lastMessage.text, "Nick Bot recalled a message");
    assert.equal(lastMessage.direction, direction);
    assert.equal(threadPreview({ id: "room@chatroom", kind: "group", lastMessage }), "Nick Bot recalled a message");
    assert.equal(messageSummary({ ...message, recall: {} }, "Bot").text, "Message recalled");
  }
});

test("chat order preserves server ranking even when activity times disagree", () => {
  const thread = (id, time, direction = "incoming") => ({
    id,
    lastMessage: { id: `message-${id}`, createdAt: time, direction },
  });
  const threads = [thread("old", "10"), thread("new", "30", "outgoing"), thread("middle", "1970-01-01T00:00:20Z")];
  assert.deepEqual(
    orderThreads(threads).map((t) => t.id),
    ["old", "new", "middle"],
  );
  assert.deepEqual(
    threads.map((t) => t.id),
    ["old", "new", "middle"],
  );
  assert.deepEqual(
    orderThreads([
      {
        ...threads[0],
        lastMessage: { ...threads[0].lastMessage, createdAt: "40" },
      },
      ...threads.slice(1),
    ]).map((t) => t.id),
    ["old", "new", "middle"],
  );
});

test("equal and unknown activity times keep their existing relative order", () => {
  const threads = [
    { id: "missing" },
    { id: "first", lastMessage: { createdAt: "10" } },
    { id: "invalid", lastMessage: { createdAt: "invalid" } },
    { id: "second", lastMessage: { createdAt: "10" } },
    { id: "empty", lastMessage: null },
  ];
  assert.deepEqual(
    orderThreads(threads).map((t) => t.id),
    ["missing", "first", "invalid", "second", "empty"],
  );
});

test("old pinned conversations stay above newer unpinned chats in server order", () => {
  const rows = [
    { id: "pin-second", pinned: true, lastMessage: { createdAt: "2" } },
    { id: "pin-first", pinned: true, lastMessage: { createdAt: "1" } },
    { id: "new", pinned: false, lastMessage: { createdAt: "900" } },
    { id: "unknown", pinned: null, lastMessage: { createdAt: "999" } },
  ];
  assert.deepEqual(orderThreads(rows), rows);
  assert.notEqual(orderThreads(rows), rows);
});

test("Channels cards preview as a Channels video with the post description", () => {
  const card = {
    type: 49,
    appMessageType: 51,
    body: "[Channels video] Publisher: Post (1:36)",
    link: { title: null, description: "Post", url: null, sourceName: "Publisher", durationSeconds: 96 },
  };
  assert.equal(messageSummary(card, "Peer").text, "Channels video: Post");
  assert.equal(messageSummary({ ...card, link: { ...card.link, description: null } }, "Peer").text, "Channels video");
  const article = { type: 49, appMessageType: 5, body: "[Link] Title", link: { title: "Title", description: null, url: null, sourceName: null } };
  assert.equal(messageSummary(article, "Peer").text, "Title");
});
