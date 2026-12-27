import { ACCOUNT } from "./accounts.mjs";
import { row, standardWorld } from "./shared.mjs";

const width = (locator) => locator.evaluate((element) => element.getBoundingClientRect().width);

export const sidebarScenes = [
  {
    name: "sidebar-wide",
    route: "chat",
    description: "The sidebar dragged as wide as it goes, showing more of each preview, beside a group chat with its details open.",
    viewports: ["desktop"],
    setup: async (sim) => {
      const world = await standardWorld(sim);
      await sim.advance(60);
      await sim.inbound("sim_daniel", "I can meet you at the station at noon and we walk to the park from there");
      await sim.settled("sim_daniel", 3);
      return world;
    },
    target: (world) => ({ account: ACCOUNT.id, thread: world.group }),
    ready: async ({ page, expect }) => {
      await expect(row(page, "Daniel Park")).toContainText("we walk to the park from there");
      await expect(page.getByRole("region", { name: "Conversation" }).getByText("Who is driving on Saturday?")).toBeVisible();
    },
    actions: async ({ page, expect }) => {
      const sidebar = page.locator(".sidebar");
      const preview = row(page, "Daniel Park").locator(".preview");
      const before = await width(preview);
      const handle = page.getByRole("separator", { name: "Resize sidebar" });
      const box = await handle.boundingBox();
      await page.mouse.move(box.x + 2, 300);
      await page.mouse.down();
      await page.mouse.move(box.x + 60, 320);
      await page.mouse.move(box.x + 600, 340);
      await page.mouse.up();
      expect(await width(sidebar)).toBe(460);
      expect(await width(preview), "more of the preview shows").toBeGreaterThanOrEqual(before + 140);
      expect(await page.evaluate(() => getSelection().toString()), "dragging selects no text").toBe("");

      await page.reload();
      await expect(row(page, "Daniel Park")).toBeVisible();
      expect(await width(sidebar), "the width after a reload").toBe(460);

      for (const [button, heading] of [
        ["Contacts", "Contacts"],
        ["Favorites", "Favorites"],
        ["Official", "Official Accounts"],
      ]) {
        await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: button, exact: true }).click();
        await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
        expect(await width(sidebar), `the sidebar's width in ${heading}`).toBe(460);
      }
      await page.goBack();
      await page.goBack();
      await page.goBack();
      await page.getByRole("button", { name: "Conversation details" }).click();
      const details = page.locator(".detail-panel");
      await expect(details).toBeVisible();
      expect((await width(page.locator(".workspace"))) - (await width(details)), "room for the chat").toBeGreaterThanOrEqual(300);
      await page.mouse.move(box.x + 300, 700);
    },
  },
  {
    name: "sidebar-single-pane",
    route: "chats",
    description: "In a window with one pane, the list fills it whatever width the sidebar was given in a wider one.",
    viewports: ["narrow"],
    coveredBy: "chat-list",
    setup: standardWorld,
    target: () => ({ account: ACCOUNT.id }),
    prepare: ({ page }) => page.addInitScript(() => localStorage.setItem("agentwechat-sidebar-width", "460")),
    ready: async ({ page, expect }) => {
      await expect(row(page, "Daniel Park")).toBeVisible();
      expect(await width(page.locator(".sidebar"))).toBe(390 - 59);
      await expect(page.getByRole("separator", { name: "Resize sidebar" })).toBeHidden();
    },
  },
];
