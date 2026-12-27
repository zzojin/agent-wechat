import assert from "node:assert/strict";
import test from "node:test";
import { setLanguagePreference } from "../src/i18n.ts";
import { timeLineDetail, timeLineOpens, timeLines, timeLineText } from "../src/time-lines.ts";

// Local times, so the tests don't depend on the time zone they run in.
const at = (minutes, seconds = 0) => new Date(2026, 9, 14, 9, minutes, seconds).toISOString();
const message = (id, createdAt) => ({ kind: "message", id, message: { id, createdAt } });
/** One message a minute, named after its minute. */
const everyMinute = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => message(`m${from + index}`, at(from + index)));
const lines = (entries, skipped = new Set()) => [...timeLines(entries, skipped)];

test("a time line starts the chat and follows five quiet minutes", () => {
  assert.deepEqual(lines([]), []);
  assert.deepEqual(lines([message("a", at(0)), message("b", at(0, 1)), message("c", at(4, 59))]), ["a"]);
  assert.deepEqual(lines([message("a", at(0)), message("b", at(5))]), ["a", "b"]);
});

test("a chat that never pauses has a time line every five minutes", () => {
  assert.deepEqual(lines(everyMinute(0, 12)), ["m0", "m5", "m10"]);
});

test("a new day has a time line however short the pause", () => {
  assert.deepEqual(lines([message("a", new Date(2026, 9, 14, 23, 59).toISOString()), message("b", new Date(2026, 9, 15, 0, 1).toISOString())]), ["a", "b"]);
});

test("messages without a valid time are passed over", () => {
  assert.deepEqual(lines([message("none", null), message("a", at(0)), message("bad", "soon"), message("b", at(1))]), ["a"]);
});

test("the pause after a set of photos counts from its last one", () => {
  const photos = { kind: "collage", id: "photos", groupId: "g", messages: [{ createdAt: at(0) }, { createdAt: at(4) }] };
  assert.deepEqual(lines([photos, message("a", at(4, 30))]), ["photos"]);
  assert.deepEqual(lines([photos, message("a", at(9))]), ["photos", "a"]);
});

test("loading older messages twice moves no time line below them", () => {
  const skipped = new Set();
  assert.deepEqual(lines(everyMinute(37, 50), skipped), ["m37", "m42", "m47"]);
  assert.deepEqual(lines(everyMinute(37, 50), skipped), ["m37", "m42", "m47"], "drawing again changes nothing");
  // Only m37 changes: it had a time line for being the first message.
  assert.deepEqual(lines(everyMinute(20, 50), skipped), ["m20", "m25", "m30", "m35", "m42", "m47"]);
  assert.deepEqual(lines(everyMinute(8, 50), skipped), ["m8", "m13", "m18", "m25", "m30", "m35", "m42", "m47"]);
});

test("a message that arrives late doesn't leave two time lines together", () => {
  const skipped = new Set();
  const [first, late, last] = [message("first", at(0)), message("late", at(9)), message("last", at(10))];
  assert.deepEqual(lines([first, last], skipped), ["first", "last"]);
  assert.deepEqual(lines([first, late, last], skipped), ["first", "late"]);
});

const today = new Date(2026, 9, 14, 12);
const text = (...parts) => timeLineText(new Date(...parts).toISOString(), today);

test("a time line is worded by how many days ago it was", (t) => {
  t.after(() => setLanguagePreference("system"));
  setLanguagePreference("en");
  assert.equal(text(2026, 9, 14, 0, 5), "00:05");
  assert.equal(text(2026, 9, 14, 15, 45), "15:45");
  assert.equal(text(2026, 9, 13, 23, 59), "Yesterday 23:59");
  assert.equal(text(2026, 9, 12, 13, 58), "Monday 13:58");
  assert.equal(text(2026, 9, 8, 13, 58), "Thursday 13:58");
  assert.equal(text(2026, 9, 7, 19, 47), "October 7 19:47");
  assert.equal(text(2025, 11, 31, 9, 5), "December 31, 2025 09:05");
  assert.equal(text(2026, 9, 15, 9, 5), "October 15 09:05", "a clock that is behind");
  assert.equal(timeLineText(new Date(2025, 11, 31, 23, 50).toISOString(), new Date(2026, 0, 1, 8)), "Yesterday 23:50");
  setLanguagePreference("zh-CN");
  assert.equal(text(2026, 9, 13, 19, 33), "昨天 19:33");
  assert.equal(text(2026, 9, 12, 13, 58), "星期一 13:58");
  assert.equal(text(2026, 9, 1, 19, 47), "10月1日 19:47");
  assert.equal(text(2025, 9, 31, 19, 47), "2025年10月31日 19:47");
});

test("a time line opens to its date and weekday unless it shows its year", (t) => {
  t.after(() => setLanguagePreference("system"));
  setLanguagePreference("en");
  const detail = (...parts) => timeLineDetail(new Date(...parts).toISOString());
  assert.equal(detail(2026, 9, 14, 15, 45), "Wednesday, October 14 15:45");
  assert.equal(detail(2026, 0, 1, 0, 5), "Thursday, January 1 00:05");
  setLanguagePreference("zh-CN");
  assert.equal(detail(2026, 9, 1, 19, 47), "10月1日 星期四 19:47");

  const opens = (...parts) => timeLineOpens(new Date(...parts).toISOString(), today);
  assert.equal(opens(2026, 9, 14, 15, 45), true);
  assert.equal(opens(2026, 0, 1), true);
  assert.equal(opens(2025, 11, 31), false);
  assert.equal(timeLineOpens(new Date(2025, 11, 31, 23, 50).toISOString(), new Date(2026, 0, 1, 8)), true, "yesterday, in another year");
});

test("yesterday is yesterday on a day that is an hour short", (t) => {
  const zone = process.env.TZ;
  t.after(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
    setLanguagePreference("system");
  });
  setLanguagePreference("en");
  process.env.TZ = "Europe/London";
  // The clocks went forward in the night of 29 March 2026.
  assert.equal(timeLineText(new Date(2026, 2, 28, 23, 0).toISOString(), new Date(2026, 2, 29, 12)), "Yesterday 23:00");
  assert.equal(timeLineText(new Date(2026, 2, 29, 0, 30).toISOString(), new Date(2026, 2, 30, 12)), "Yesterday 00:30");
});
