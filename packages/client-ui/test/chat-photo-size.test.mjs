import assert from "node:assert/strict";
import test from "node:test";
import { chatPhotoSize } from "../src/chat-photo-size.ts";

// Measured in the official Mac client on 2026-12-27, one picture per message in File Transfer.
const official = [
  ["phone screenshot 9:20", 1080, 2400, 111, 246],
  ["portrait 3:4", 1080, 1440, 160, 213],
  ["landscape 4:3", 1440, 1080, 213, 160],
  ["landscape 16:9", 1920, 1080, 246, 138],
  ["square", 1200, 1200, 160, 160],
  ["tall 1:2.5, shown whole", 1000, 2500, 98, 246],
  ["wide 2.5:1, shown whole", 2500, 1000, 246, 98],
  ["tall 1:3.5, cropped", 1000, 3500, 82, 246],
  ["wide 3.5:1, cropped", 3500, 1000, 246, 82],
  ["small picture, enlarged", 150, 100, 240, 160],
];

for (const [name, width, height, shownWidth, shownHeight] of official) {
  test(`chatPhotoSize matches the official client: ${name}`, () => {
    assert.deepEqual(chatPhotoSize({ width, height }), { width: shownWidth, height: shownHeight });
  });
}

test("chatPhotoSize keeps the whole picture up to 3:1 and stops narrowing past it", () => {
  assert.deepEqual(chatPhotoSize({ width: 3000, height: 1000 }), { width: 246, height: 82 });
  assert.deepEqual(chatPhotoSize({ width: 1080, height: 60_000 }), { width: 82, height: 246 });
});
