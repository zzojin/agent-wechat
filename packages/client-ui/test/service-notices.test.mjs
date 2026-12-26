import assert from "node:assert/strict";
import test from "node:test";
import { NativeApiError } from "@agent-wechat/shared";
import { addNewestPage, addOlderPage, noticeTimeline } from "../src/chat-folders/service-notices.ts";
import { ServiceNotices } from "../src/chat-folders/service-notices-store.ts";

const row = (id, seconds, threadId = "a") => ({ id, threadId, createdAt: String(seconds) });
const ids = (items) => items.map((item) => item.id);
/** Lets every request the fake hub can answer finish. */
const settled = async () => {
  for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done));
};

/** A hub like the real one: every write to the profile changes the read version of every chat. */
function fakeHub(histories, { limitViews = Number.POSITIVE_INFINITY } = {}) {
  const calls = { messages: 0, thread: 0, markRead: 0, conflict: 0, refresh: 0 };
  const unread = {};
  const fail = { messages: new Set(), markRead: new Set() };
  const views = [];
  const events = new Set();
  const gaps = new Set();
  let version = 1;
  const apiError = (status, code) => new NativeApiError(status, code, code);
  const thread = (id) => ({ id, lastMessage: histories[id][0] ?? null, badgeCount: unread[id] ?? 0, readStateVersion: `${id}:${version}` });
  const client = {
    async messages(_account, id, { cursor, limit }) {
      calls.messages++;
      if (fail.messages.has(id)) throw apiError(503, "unavailable");
      let from = 0;
      if (cursor) {
        const view = views.find((item) => item.cursor === cursor);
        if (!view) throw apiError(410, "pagination_cursor_expired");
        from = view.from;
      }
      const items = histories[id].slice(from, from + limit);
      let nextCursor = null;
      if (from + limit < histories[id].length) {
        nextCursor = `${id}@${from + limit}#${calls.messages}`;
        views.push({ cursor: nextCursor, from: from + limit });
        if (views.length > limitViews) views.shift();
      }
      return { items, nextCursor };
    },
    async thread(_account, id) {
      calls.thread++;
      return thread(id);
    },
    async message(_account, id) {
      return Object.values(histories)
        .flat()
        .find((item) => item.id === id);
    },
    async markRead(_account, id, expected) {
      if (fail.markRead.has(id)) throw apiError(503, "unavailable");
      if (expected !== `${id}:${version}`) {
        calls.conflict++;
        throw apiError(409, "read_state_conflict");
      }
      calls.markRead++;
      unread[id] = 0;
      version++;
    },
  };
  const hub = { calls, unread, fail, views, histories, client, threads: () => Object.keys(histories).map(thread) };
  hub.write = () => version++;
  hub.emit = (kind, data, account = "main") => {
    for (const listener of events) listener({ kind, data }, account);
  };
  hub.gap = (account = "main") => {
    for (const listener of gaps) listener(account);
  };
  /** Holds the next answer of a client method until the returned function is called. */
  hub.hold = (method, when = () => true) => {
    const call = client[method];
    let release;
    const held = new Promise((done) => {
      release = done;
    });
    client[method] = async (...args) => {
      if (!when(...args)) return call(...args);
      client[method] = call;
      const answer = await call(...args);
      await held;
      return answer;
    };
    return release;
  };
  hub.open = () => {
    const notices = new ServiceNotices(
      {
        client,
        onEvent(listener) {
          events.add(listener);
          return () => events.delete(listener);
        },
        onEventGap(listener) {
          gaps.add(listener);
          return () => gaps.delete(listener);
        },
        async refreshConversations() {
          calls.refresh++;
          notices.update(hub.threads());
        },
      },
      "main",
    );
    hub.stop = notices.start();
    notices.update(hub.threads());
    return notices;
  };
  return hub;
}
const many = (prefix, count, newest, threadId) => Array.from({ length: count }, (_, i) => row(`${prefix}${count - i}`, newest - i, threadId));

test("the timeline holds back notices that an unread page could still precede", () => {
  const sources = new Map([
    ["a", addNewestPage(undefined, { items: [row("a3", 30), row("a2", 20)], nextCursor: "more" })],
    ["b", addNewestPage(undefined, { items: [row("b2", 25), row("b1", 10)], nextCursor: null })],
  ]);
  const first = noticeTimeline(sources);
  assert.deepEqual([ids(first.items), first.next], [["a2", "b2", "a3"], "a"]);
  sources.set("a", addOlderPage(sources.get("a"), { items: [row("a1", 5)], nextCursor: null }));
  const all = noticeTimeline(sources);
  assert.deepEqual([ids(all.items), all.next], [["a1", "b1", "a2", "b2", "a3"], null]);
});

test("a newest page keeps older rows, drops deleted ones and starts over across a gap", () => {
  const source = { items: [row("a1", 5), row("a2", 20), row("a3", 30)], nextCursor: "old" };
  const added = addNewestPage(source, { items: [row("a4", 40), row("a2", 20)], nextCursor: "new" });
  assert.deepEqual([ids(added.items), added.nextCursor], [["a1", "a2", "a4"], "old"]);
  const restarted = addNewestPage(source, { items: [row("a9", 90)], nextCursor: "new" });
  assert.deepEqual([ids(restarted.items), restarted.nextCursor], [["a9"], "new"]);
});

test("many unread senders are each cleared once, without conflicts or reloading the others", async () => {
  const histories = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [`s${i}`, [row(`m${i}`, 100 + i, `s${i}`)]]));
  const hub = fakeHub(histories);
  for (const id of Object.keys(histories)) hub.unread[id] = 1;
  const notices = hub.open();
  await settled();
  await notices.acknowledge(() => true);
  await settled();
  assert.deepEqual(hub.calls, { messages: 27, thread: 27, markRead: 27, conflict: 0, refresh: 1 });

  // A message in some other chat changes every version but no sender's latest message.
  hub.write();
  notices.update(hub.threads());
  await settled();
  assert.equal(hub.calls.messages, 27);
});

test("a write between reading a version and using it is retried", async () => {
  const hub = fakeHub({ a: [row("a1", 10)] });
  hub.unread.a = 1;
  const notices = hub.open();
  await settled();
  const read = hub.client.thread;
  let raced = false;
  hub.client.thread = async (...args) => {
    const thread = await read(...args);
    if (!raced) hub.write();
    raced = true;
    return thread;
  };
  await notices.acknowledge(() => true);
  assert.deepEqual([hub.calls.conflict, hub.unread.a, notices.snapshot().error], [1, 0, ""]);
});

test("only what the timeline shows, on a visible pane, is cleared", async () => {
  // The quiet sender's old notice is held back behind the busy sender's unread pages.
  const hub = fakeHub({ busy: many("b", 60, 1000, "busy"), quiet: [row("q1", 5, "quiet")] });
  hub.unread.quiet = 1;
  hub.unread.busy = 2;
  const notices = hub.open();
  await settled();
  await notices.acknowledge(() => false);
  assert.equal(hub.calls.thread, 0);
  await notices.acknowledge(() => true);
  assert.deepEqual([hub.unread.busy, hub.unread.quiet], [0, 1]);

  // One that arrives after the timeline was loaded stays unread too.
  hub.unread.busy = 1;
  notices.update(hub.threads());
  await settled();
  hub.histories.busy.unshift(row("b61", 1001, "busy"));
  const reads = hub.calls.thread;
  await notices.acknowledge(() => true);
  assert.deepEqual([hub.calls.thread, hub.unread.busy], [reads + 1, 1]);

  await notices.loadOlder();
  assert.equal(notices.snapshot().items[0].id, "q1");
  await notices.acknowledge(() => true);
  assert.equal(hub.unread.quiet, 0);
});

test("loading older notices survives an expired view and always reveals something", async () => {
  const hub = fakeHub({ a: many("a", 100, 1000, "a"), b: many("b", 100, 1000, "b") }, { limitViews: 3 });
  const notices = hub.open();
  await settled();
  hub.views.length = 0;
  let before = notices.snapshot().items.length;
  while (notices.snapshot().hasOlder) {
    await notices.loadOlder();
    assert.equal(notices.snapshot().error, "");
    assert.ok(notices.snapshot().items.length > before, "a click shows more");
    before = notices.snapshot().items.length;
  }
  assert.equal(new Set(ids(notices.snapshot().items)).size, 200);
});

test("a failed sender stays reported until it loads, and a failed read is not repeated on its own", async () => {
  const hub = fakeHub({ a: [row("a1", 10)], b: [row("b1", 20, "b")] });
  hub.unread.b = 1;
  hub.fail.messages.add("a");
  hub.fail.markRead.add("b");
  const notices = hub.open();
  await settled();
  assert.deepEqual([ids(notices.snapshot().items), notices.snapshot().loading, notices.snapshot().error !== ""], [["b1"], false, true]);
  await notices.acknowledge(() => true);
  const tried = hub.calls.thread;
  await notices.acknowledge(() => true);
  assert.equal(hub.calls.thread, tried);

  hub.fail.messages.clear();
  hub.fail.markRead.clear();
  notices.retry();
  await settled();
  await notices.acknowledge(() => true);
  assert.deepEqual([ids(notices.snapshot().items), notices.snapshot().error, hub.unread.b], [["a1", "b1"], "", 0]);
});

test("recalls, edits and senders that leave are followed", async () => {
  const hub = fakeHub({ a: [row("a2", 20), row("a1", 10)], b: [row("b1", 15, "b")] });
  const notices = hub.open();
  await settled();
  hub.histories.a[1] = { ...hub.histories.a[1], recall: { by: "a" } };
  hub.emit("message.recalled", { messageId: "a1" });
  await settled();
  assert.ok(notices.snapshot().items[0].recall);
  hub.emit("message.recalled", { messageId: "a2", removed: true });
  await settled();
  assert.deepEqual(ids(notices.snapshot().items), ["a1", "b1"]);
  notices.update(hub.threads().filter((thread) => thread.id !== "b"));
  assert.deepEqual(ids(notices.snapshot().items), ["a1"]);
  hub.stop();
});

test("a sender whose page lands while others are being cleared is cleared too", async () => {
  // The slow one comes first, so its turn passes before its page lands.
  const hub = fakeHub({ slow: [row("s1", 20, "slow")], fast: [row("f1", 10, "fast")] });
  hub.unread.fast = 1;
  hub.unread.slow = 1;
  const read = hub.client.messages;
  let release;
  const held = new Promise((done) => {
    release = done;
  });
  hub.client.messages = async (...args) => {
    if (args[1] === "slow") await held;
    return read(...args);
  };
  const notices = hub.open();
  // The pane acknowledges whenever the notices change.
  notices.subscribe(() => void notices.acknowledge(() => true));
  const mark = hub.client.markRead;
  hub.client.markRead = async (...args) => {
    release();
    await new Promise((done) => setImmediate(done));
    return mark(...args);
  };
  await settled();
  assert.deepEqual([hub.unread.fast, hub.unread.slow], [0, 0]);
});

test("a recall wins over a page that was read before it, and a deleted or unreadable message is not left as it was", async () => {
  const hub = fakeHub({ a: [row("a2", 20), row("a1", 10)] });
  const read = hub.client.messages;
  let release;
  hub.client.messages = async (...args) => {
    const page = await read(...args);
    if (!release)
      await new Promise((done) => {
        release = done;
      });
    return page;
  };
  const notices = hub.open();
  await settled();
  hub.histories.a[0] = { ...hub.histories.a[0], recall: { by: "a" } };
  hub.emit("message.recalled", { messageId: "a2" });
  await settled();
  release();
  await settled();
  assert.ok(notices.snapshot().items[1].recall);

  hub.client.message = async () => {
    throw new NativeApiError(503, "unavailable", "unavailable");
  };
  hub.emit("message.updated", { messageId: "a1" });
  await settled();
  assert.notEqual(notices.snapshot().error, "");
  notices.retry();
  await settled();
  hub.client.message = async () => {
    throw new NativeApiError(404, "not_found", "not_found");
  };
  hub.emit("message.updated", { messageId: "a1" });
  await settled();
  assert.deepEqual([ids(notices.snapshot().items), notices.snapshot().error], [["a2"], ""]);
});

test("a notice that arrives with an older time is loaded, and leaving stops the reads", async () => {
  const hub = fakeHub({ a: [row("a2", 20)], b: [row("b1", 30, "b")] });
  const notices = hub.open();
  await settled();
  hub.histories.a.push(row("a1", 10));
  hub.unread.a = 1;
  notices.update(hub.threads());
  await settled();
  assert.deepEqual(ids(notices.snapshot().items), ["a1", "a2", "b1"]);

  hub.unread.b = 1;
  notices.update(hub.threads());
  await settled();
  const running = notices.acknowledge(() => true);
  hub.stop();
  await running;
  assert.deepEqual([hub.calls.thread, hub.calls.markRead], [1, 0]);
});

test("a sender isn't read while its page loads, or once the pane is hidden", async () => {
  const hub = fakeHub({ a: [row("a1", 10)] });
  const notices = hub.open();
  await settled();
  hub.unread.a = 1;
  const release = hub.hold("messages");
  notices.update(hub.threads());
  await notices.acknowledge(() => true);
  assert.equal(hub.calls.thread, 0);
  release();
  await settled();

  // Hidden between reading the version and using it.
  let looks = 0;
  await notices.acknowledge(() => ++looks === 1);
  assert.deepEqual([hub.calls.thread, hub.unread.a], [1, 1]);
});

test("a recall while older notices load isn't lost", async () => {
  for (const expired of [false, true]) {
    const hub = fakeHub({ a: many("a", 60, 1000, "a") });
    const notices = hub.open();
    await settled();
    if (expired) hub.views.length = 0;
    const release = hub.hold("messages", (_account, _id, { cursor }) => Boolean(cursor) !== expired);
    const loading = notices.loadOlder();
    await settled();
    const recalled = hub.histories.a.findIndex((item) => item.id === "a10");
    hub.histories.a[recalled] = { ...hub.histories.a[recalled], recall: { by: "a" } };
    hub.emit("message.recalled", { messageId: "a10", threadId: "a" });
    release();
    await loading;
    assert.ok(notices.snapshot().items.find((item) => item.id === "a10").recall);
  }
});

test("an older page that no longer adjoins is dropped", async () => {
  const other = fakeHub({ a: many("a", 60, 1000, "a") });
  const restarted = other.open();
  await settled();
  const release = other.hold("messages", (_account, _id, { cursor }) => Boolean(cursor));
  const loading = restarted.loadOlder();
  await settled();
  other.histories.a.unshift(...many("n", 50, 2000, "a"));
  restarted.update(other.threads());
  await settled();
  other.stop();
  release();
  await loading;
  assert.equal(restarted.snapshot().items[0].id, "n11");
});

test("missed events and a failed update start a sender over, so older notices are current again", async () => {
  for (const way of ["gap", "retry"]) {
    const hub = fakeHub({ a: many("a", 60, 1000, "a") });
    const notices = hub.open();
    await settled();
    await notices.loadOlder();
    assert.equal(notices.snapshot().items[0].id, "a1");
    hub.histories.a = hub.histories.a.filter((item) => item.id !== "a5");
    if (way === "gap") {
      hub.gap("other");
      await settled();
      assert.equal(notices.snapshot().items.length, 60);
      hub.gap();
    } else {
      const read = hub.client.message;
      hub.client.message = async () => {
        throw new NativeApiError(503, "unavailable", "unavailable");
      };
      hub.emit("message.updated", { messageId: "a5" }, "other");
      await settled();
      assert.equal(notices.snapshot().error, "");
      hub.emit("message.updated", { messageId: "a5" });
      await settled();
      assert.notEqual(notices.snapshot().error, "");
      hub.client.message = read;
      notices.retry();
    }
    await settled();
    await notices.loadOlder();
    assert.deepEqual([notices.snapshot().items.length, notices.snapshot().items.some((item) => item.id === "a5")], [59, false], way);
  }
});

test("leaving the timeline stops paging and doesn't refresh the chat list", async () => {
  for (const expired of [false, true]) {
    const hub = fakeHub({ a: many("a", 400, 1000, "a"), b: many("b", 400, 1000, "b") });
    const notices = hub.open();
    await settled();
    if (expired) hub.views.length = 0;
    const read = hub.client.messages;
    hub.client.messages = async (...args) => {
      const page = await read(...args);
      hub.stop();
      // Nothing new to show, so only leaving ends the search.
      return { ...page, items: [] };
    };
    const before = hub.calls.messages;
    await notices.loadOlder();
    assert.equal(hub.calls.messages - before, expired ? 2 : 1);
  }
  const hub = fakeHub({ a: [row("a1", 10)] });
  hub.unread.a = 1;
  const notices = hub.open();
  await settled();
  const release = hub.hold("markRead");
  const running = notices.acknowledge(() => true);
  await settled();
  hub.stop();
  release();
  await running;
  assert.deepEqual([hub.unread.a, hub.calls.refresh], [0, 0]);
});

test("a chat list update that changes no notice keeps the same rows", async () => {
  const hub = fakeHub({ a: many("a", 3, 100, "a") });
  const notices = hub.open();
  await settled();
  const { items } = notices.snapshot();
  hub.write();
  notices.update(hub.threads());
  assert.equal(notices.snapshot().items, items);
});

test("an edit in one chat doesn't reload another sender, and a restarted sender keeps its older notices afterwards", async () => {
  const hub = fakeHub({ a: many("a", 60, 1000, "a"), b: [row("b1", 2000, "b")] });
  const notices = hub.open();
  await settled();
  hub.unread.b = 1;
  const release = hub.hold("messages");
  notices.update(hub.threads());
  await settled();
  let asked = hub.calls.messages;
  hub.emit("message.updated", { messageId: "x", threadId: "friend" });
  await settled();
  assert.equal(hub.calls.messages, asked);
  release();
  await settled();

  hub.gap();
  await settled();
  await notices.loadOlder();
  asked = notices.snapshot().items.length;
  hub.histories.a.unshift(row("a61", 1001, "a"));
  notices.update(hub.threads());
  await settled();
  assert.deepEqual([asked, notices.snapshot().items.length], [61, 62]);
});

test("a notice deleted while events were missed doesn't come back from an expired page being read again", async () => {
  const hub = fakeHub({ a: many("a", 60, 1000, "a") });
  const notices = hub.open();
  await settled();
  hub.views.length = 0;
  const release = hub.hold("messages", (_account, _id, { cursor }) => !cursor);
  const loading = notices.loadOlder();
  await settled();
  hub.histories.a = hub.histories.a.filter((item) => item.id !== "a10");
  hub.gap();
  await settled();
  release();
  await loading;
  assert.ok(!notices.snapshot().items.some((item) => item.id === "a10"));
});
