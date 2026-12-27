// The centred times between messages: their wording by age, and that they hold still while older messages load.
import { ACCOUNT } from "./accounts.mjs";
import { standardWorld } from "./shared.mjs";

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Moves the simulator clock by more than the hour one call allows. */
async function advance(sim, seconds) {
  for (let left = seconds; left > 0; left -= HOUR) await sim.advance(Math.min(left, HOUR));
}

/** A chat with messages from eight days ago, two days ago, yesterday and today. */
async function daysWorld(sim) {
  const world = await standardWorld(sim);
  await advance(sim, 5 * DAY + 20 * HOUR);
  await sim.inbound(world.mei, "How was the trip?");
  await advance(sim, DAY);
  await sim.inbound(world.mei, "Great! I'll send you the photos tomorrow", { self: true });
  await sim.advance(40);
  await sim.inbound(world.mei, "Can't wait");
  await advance(sim, 14 * HOUR);
  await sim.inbound(world.mei, "Here you go", { self: true });
  await sim.settled(world.mei, 9);
  return world;
}

/**
 * A group that never pauses: a message a minute. The chat opens with the last 40, whose first is
 * not a multiple of five minutes after the first of all, so counting again from there would move the times.
 */
async function busyWorld(sim) {
  const world = await standardWorld(sim);
  await advance(sim, 10 * HOUR);
  for (let index = 1; index <= 73; index++) {
    await sim.inbound(world.group, `Packing list item ${index}`, { sender: index % 2 ? world.mei : world.daniel });
    await sim.advance(60);
  }
  await sim.settled(world.group, 77);
  return world;
}

export const timeLineScenes = [
  {
    name: "chat-time-lines",
    route: "chat",
    description: "The times between messages from last week, this week, yesterday and today, with one pressed to show its date and weekday.",
    viewports: ["desktop", "narrow"],
    setup: daysWorld,
    target: (world) => ({ account: ACCOUNT.id, thread: world.mei }),
    prepare: ({ page }) => page.clock.setFixedTime("2023-11-22T12:00:00Z"),
    ready: async ({ page, expect }) => {
      await expect(page.locator(".messages").getByText("Here you go")).toBeVisible();
      await expect(page.locator(".time-line")).toHaveText(["November 14 22:13", "Monday 18:23", "Yesterday 18:23", "08:23"]);
    },
    actions: async ({ page, expect }) => {
      await page.getByRole("button", { name: "Yesterday 18:23" }).click();
      await expect(page.getByRole("button", { name: "Tuesday, November 21 18:23" })).toBeVisible();
    },
  },
  {
    name: "chat-time-lines-older",
    route: "chat",
    description: "Loading older messages in a group that never pauses leaves the messages and times on screen where they were.",
    viewports: ["desktop"],
    setup: busyWorld,
    target: (world) => ({ account: ACCOUNT.id, thread: world.group }),
    prepare: ({ page }) => page.clock.setFixedTime("2023-11-15T12:00:00Z"),
    ready: async ({ page, expect }) => {
      await expect(page.locator(".messages").getByText("Packing list item 73", { exact: true })).toBeVisible();
    },
    actions: async ({ page, expect }) => {
      const chat = page.locator(".messages");
      const times = () => chat.locator(".time-line").allTextContents();
      const top = () => chat.getByText("Packing list item 36", { exact: true }).evaluate((element) => element.getBoundingClientRect().top);
      // Scrolling up loads older messages by itself; hold them until the rows on screen are recorded.
      let release;
      const held = new Promise((resolve) => {
        release = resolve;
      });
      await page.route(/\/messages\?.*cursor=/, async (route) => {
        await held;
        await route.continue();
      });
      await chat.hover();
      await expect
        .poll(async () => {
          await page.mouse.wheel(0, -2000);
          return chat.evaluate((element) => element.scrollTop);
        })
        .toBe(0);
      const topBefore = await top();
      // The first message has a time only until the messages before it are loaded.
      const [, ...timesBefore] = await times();
      expect(timesBefore.length).toBeGreaterThan(3);
      release();
      await expect(chat.getByText("Packing list item 1", { exact: true })).toBeAttached();
      expect((await times()).slice(-timesBefore.length)).toEqual(timesBefore);
      expect(Math.abs((await top()) - topBefore)).toBeLessThanOrEqual(1);
    },
  },
];
