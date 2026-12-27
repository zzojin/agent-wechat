import { ACCOUNT, SPARE } from "./accounts.mjs";
import { row, standardWorld } from "./shared.mjs";

/** The standard world, where the account has read Daniel's chat and then marked it unread on its phone. */
async function markedWorld(sim) {
  const world = await standardWorld(sim);
  await sim.markRead(world.daniel);
  await sim.markUnreadElsewhere(world.daniel);
  return world;
}

async function marked({ page, expect }) {
  await expect(row(page, "Daniel Park").locator(".count")).toHaveText("1");
}

/** Follows a link inside the app, as a desktop notification, Back or Forward does. `path` starts at the account. */
async function follow(page, path) {
  await page.evaluate((path) => {
    location.hash = location.hash.replace(/^(#\/[^/]+)\/.*$/, `$1/${path}`);
  }, path);
}

/**
 * Follows links from Favorites, ending at Daniel's chat, and asserts that the newest chat,
 * selected behind Favorites but never shown, is still unread. The list can show a saved count
 * for a moment, so this also checks that the page never asked the hub to mark that chat read.
 */
async function expectNewestChatLeftUnread({ page, expect, world }, ...links) {
  const reads = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/read-state")) reads.push(decodeURIComponent(request.url()));
  });
  for (const link of links) {
    await follow(page, link.path);
    await expect(page.locator(".chat-header").getByRole("heading", { name: link.shows })).toBeVisible();
  }
  await expect(row(page, "Daniel Park").locator(".count")).toHaveCount(0);
  await expect(row(page, "Weekend trip").locator(".count")).toHaveText("3");
  expect(reads.filter((url) => url.includes(`/${ACCOUNT.id}/threads/${world.group}/`))).toEqual([]);
}

const danielsChat = { path: `${ACCOUNT.id}/chats/sim_daniel`, shows: "Daniel Park" };

const favoritesShown = async ({ page, expect }) => {
  await expect(page.getByRole("heading", { name: "No saved favorites yet" })).toBeVisible();
};

const BUSINESS = { category: "business", namespace: "wechat", openIm: null };

const OPEN_CHAT = { id: "sim_mei", name: "Mei Chen", pinned: true, at: "2023-11-14T22:21:00Z", type: 3, text: "Photo" };

/** Unread marks, newest first. The browser clock is Tuesday 14 November 2023, 22:30 UTC. */
const UNREAD_CHATS = [
  OPEN_CHAT,
  { id: "row_group@chatroom", name: "Design review", unread: 12, at: "2023-11-14T22:18:00Z", sender: "Noor", text: "The new icons are in the folder" },
  {
    id: "row_muted@chatroom",
    name: "Riverside neighbours and weekend gardening",
    muted: true,
    unread: 128,
    at: "2023-11-14T21:40:00Z",
    sender: "Omar",
    text: "Does anyone have a ladder I could borrow on Saturday morning?",
  },
  {
    id: "row_transfer",
    name: "Lena Fischer",
    unread: 1,
    at: "2023-11-14T21:10:00Z",
    type: 49,
    text: "[Transfer] ¥25.00 · Pending",
    summary: { kind: "transfer", status: "pending", amountText: "¥25.00", isGroup: false },
  },
  { id: "row_busy", name: "Front desk", unread: 150, at: "2023-11-14T20:05:00Z", text: "Another parcel has arrived for you" },
  { id: "gh_row_library", name: "City Library", unread: 3, at: "2023-11-14T12:05:00Z", business: ["official_account", 0], text: "New events this weekend" },
];

/** Older messages, down to a chat without any. */
const OLDER_CHATS = [
  OPEN_CHAT,
  { id: "gh_row_transit", name: "Metro Alerts", unread: 1, at: "2023-11-13T18:30:00Z", business: ["service_account", 1], text: "Your trip receipt is ready" },
  { id: "row_quiet", name: "Omar Haddad", muted: true, at: "2023-11-10T09:12:00Z", type: 34, text: "Voice message" },
  { id: "sim_daniel", name: "Daniel Park", at: "2023-11-02T16:45:00Z", type: 49, text: "File", direction: "outgoing" },
  { id: "row_card", name: "Tomas Novak", at: "2022-12-20T10:00:00Z", type: 42, text: "Shared contact" },
  { id: "row_new", name: "Ana Silva" },
];

const thread = ({ id, name, pinned = false, muted = false, unread = 0, at, type = 1, text, summary, sender = name, direction = "incoming", business }) => ({
  id,
  peerId: id,
  accountId: ACCOUNT.id,
  displayName: name,
  kind: id.endsWith("@chatroom") ? "group" : "direct",
  unreadCount: unread,
  badgeCount: unread,
  markedUnread: false,
  muted,
  pinned,
  folded: false,
  readStateVersion: "0",
  history: null,
  // A group without a picture of its own shows its members instead of a placeholder.
  ...(id.endsWith("@chatroom") ? { avatarMembers: [{ id: `${id}-member`, displayName: sender }] } : {}),
  ...(business ? { classification: { ...BUSINESS, businessKind: business[0], businessType: business[1] } } : {}),
  lastMessage: at ? { id: `${id}-1`, type, text, senderId: id, senderName: sender, direction, createdAt: at, ...(summary ? { summary } : {}) } : null,
});

/** Replaces the hub's chat list, since the simulator can't put a chat in every one of these states. */
const showing =
  (chats) =>
  async ({ page }) => {
    await page.route(/\/threads(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      await route.fulfill({ response, json: { ...(await response.json()), items: chats.map(thread) } });
    });
    // The open chat is also read on its own.
    await page.route(/\/threads\/sim_mei(?:\?.*)?$/, async (route) => {
      const response = await route.fetch();
      if (!response.ok()) return route.fulfill({ response });
      await route.fulfill({ response, json: { ...(await response.json()), ...thread(OPEN_CHAT) } });
    });
  };

const ready = async ({ page, expect }) => {
  await expect(row(page, "Design review").locator(".count")).toHaveText("12");
  await expect(row(page, "Front desk").locator(".count")).toHaveText("99+");
  await expect(row(page, "Riverside neighbours and weekend gardening").locator(".count.is-dot")).toBeVisible();
  await expect(row(page, "Riverside neighbours and weekend gardening")).toContainText("[128 messages] Omar: ");
  await expect(row(page, "Riverside neighbours and weekend gardening")).toHaveAccessibleName(
    /^128 unread Riverside .* 21:40 Omar: Does anyone have .* Notifications muted$/,
  );
  await expect(row(page, "Mei Chen")).toHaveAccessibleName(/ Pinned$/);
  await expect(row(page, "Lena Fischer").locator(".preview-waiting")).toHaveText("[Transfer]");
  await expect(row(page, "City Library")).toContainText("[3 messages] ");
};

/** Presses a finger on a chat through the browser's own touch input, which also sends the click a real touch would. */
async function longPress({ page, name, drag = 0 }) {
  const box = await row(page, name).boundingBox();
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  await touch("touchStart", [point]);
  for (let moved = 10; moved <= drag; moved += 10) await touch("touchMove", [{ x: point.x, y: point.y - moved }]);
  await page.waitForTimeout(700);
  await touch("touchEnd", []);
}

const base = { route: "chats", setup: standardWorld, target: () => ({ account: ACCOUNT.id }), prepare: showing(UNREAD_CHATS), ready };

export const markedUnreadScenes = [
  {
    name: "chat-unread-link-to-another",
    route: "favorites",
    description: "Following a link from Favorites to one chat leaves the chat that was selected behind Favorites unread.",
    viewports: ["desktop"],
    coveredBy: "chat-list",
    setup: standardWorld,
    target: () => ({ account: ACCOUNT.id }),
    ready: favoritesShown,
    actions: (scene) => expectNewestChatLeftUnread(scene, danielsChat),
  },
  {
    name: "chat-unread-link-to-another-account",
    route: "favorites",
    description: "Following a link from Favorites to another account leaves the chat that was selected behind Favorites unread.",
    viewports: ["desktop"],
    coveredBy: "chat-list",
    setup: async (sim) => {
      const world = await standardWorld(sim);
      await sim.addAccount(SPARE);
      await sim.signIn(SPARE);
      return world;
    },
    target: () => ({ account: ACCOUNT.id }),
    ready: favoritesShown,
    // The other account opens the only chat it has.
    actions: (scene) => expectNewestChatLeftUnread(scene, { path: `${SPARE.id}/chats`, shows: "Mei Chen" }, danielsChat),
  },
  {
    ...base,
    name: "chat-row-states",
    description: "Chat rows with a number, 99+ and a dot on the picture, the count before a quiet chat's preview, and a transfer to accept.",
    viewports: ["desktop", "narrow", "compact"],
  },
  {
    ...base,
    name: "chat-row-times",
    description: "Chat rows from today, yesterday, this week, this year and last year, and one without messages, with message types in brackets.",
    viewports: ["desktop", "narrow", "compact"],
    prepare: showing(OLDER_CHATS),
    ready: async ({ page, expect }) => {
      for (const [name, time, preview] of [
        ["Mei Chen", "22:21", "[Photo]"],
        ["Metro Alerts", "Yesterday 18:30", "Your trip receipt is ready"],
        ["Omar Haddad", "Fri", "[Voice message]"],
        ["Daniel Park", "11/02", "You: [File]"],
        ["Tomas Novak", "12/20/2022", "[Shared contact]"],
      ]) {
        await expect(row(page, name).locator(".chat-time")).toHaveText(time);
        await expect(row(page, name).locator(".preview")).toHaveText(preview);
      }
      await expect(row(page, "Ana Silva").locator(".chat-time")).toHaveCount(0);
    },
  },
  {
    ...base,
    name: "chat-row-hover",
    description: "Resting the pointer on a chat row only shades it, without a card or buttons.",
    viewports: ["desktop"],
    coveredBy: "chat-row-states",
    actions: async ({ page, expect }) => {
      const buttons = await page.getByRole("button").count();
      await row(page, "Design review").hover();
      await page.waitForTimeout(1000);
      await expect(page.getByRole("tooltip")).toHaveCount(0);
      await expect(page.getByRole("button")).toHaveCount(buttons);
    },
  },
  {
    ...base,
    name: "chat-row-long-press",
    description: "Pressing and holding a chat on a touch screen opens its menu without opening the chat, unlike scrolling the list.",
    viewports: ["compact"],
    prepare: undefined,
    ready: async ({ page, expect }) => {
      await expect(row(page, "Daniel Park")).toBeVisible();
    },
    actions: async ({ page, expect }) => {
      await longPress({ page, name: "Daniel Park", drag: 40 });
      await expect(page.getByRole("menu")).toHaveCount(0);
      await longPress({ page, name: "Daniel Park" });
      await expect(page.getByRole("menu", { name: "Actions for Daniel Park" })).toBeVisible();
      await expect(page.locator(".shell")).not.toHaveClass(/mobile-chat/);
    },
  },
  {
    name: "chat-marked-unread",
    route: "chats",
    description: "A chat marked unread on the phone after it was read: its row shows a badge of 1, and opening the chat clears it.",
    viewports: ["desktop"],
    coveredBy: "chat-list",
    setup: markedWorld,
    target: () => ({ account: ACCOUNT.id }),
    ready: marked,
  },
  {
    name: "chat-marked-unread-opened",
    route: "chats",
    description: "Opening a chat marked unread removes the mark and its badge.",
    viewports: ["desktop"],
    coveredBy: "chat-list",
    setup: markedWorld,
    target: () => ({ account: ACCOUNT.id }),
    ready: marked,
    actions: async ({ page, expect }) => {
      await row(page, "Daniel Park").click();
      await expect(row(page, "Daniel Park").locator(".count")).toHaveCount(0);
    },
  },
  {
    name: "chat-row-mark-unread-menu",
    route: "chats",
    description: "Conversation row menu showing Mark as unread at the top above Pin and Mute.",
    viewports: ["desktop", "narrow"],
    setup: async (sim) => {
      const world = await standardWorld(sim);
      await sim.markRead(world.mei);
      return world;
    },
    target: () => ({ account: ACCOUNT.id }),
    ready: async ({ page, expect }) => {
      await expect(row(page, "Mei Chen")).toBeVisible();
      await expect(row(page, "Mei Chen").locator(".count")).toHaveCount(0);
    },
    actions: async ({ page, expect }) => {
      await row(page, "Mei Chen").click({ button: "right" });
      const menu = page.getByRole("menu", { name: "Actions for Mei Chen" });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "Mark as unread", exact: true })).toBeVisible();
    },
  },
  {
    name: "chat-row-mark-unread-toggle",
    route: "chats",
    description: "Marking a read chat unread from the row menu adds its badge and flips the menu action to Mark as read.",
    viewports: ["desktop"],
    coveredBy: "chat-list",
    setup: async (sim) => {
      const world = await standardWorld(sim);
      await sim.markRead(world.mei);
      return world;
    },
    target: () => ({ account: ACCOUNT.id }),
    ready: async ({ page, expect }) => {
      await expect(row(page, "Mei Chen")).toBeVisible();
      await expect(row(page, "Mei Chen").locator(".count")).toHaveCount(0);
    },
    actions: async ({ page, expect }) => {
      await row(page, "Mei Chen").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Mark as unread", exact: true }).click();
      await expect(row(page, "Mei Chen").locator(".count")).toHaveText("1");
      await row(page, "Mei Chen").press("Shift+F10");
      await expect(page.getByRole("menuitem", { name: "Mark as read", exact: true })).toBeVisible();
      await page.getByRole("menuitem", { name: "Mark as read", exact: true }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(row(page, "Mei Chen")).toBeFocused();
      await expect(row(page, "Mei Chen").locator(".count")).toHaveCount(0);
    },
  },
  {
    name: "chat-row-mark-unread-partial",
    route: "chats",
    description: "Partial remote-sync warning with Retry shown under a chat row when marking unread succeeds locally but fails to notify other devices.",
    viewports: ["desktop"],
    setup: async (sim) => {
      const world = await standardWorld(sim);
      await sim.markRead(world.mei);
      return world;
    },
    target: () => ({ account: ACCOUNT.id }),
    prepare: async ({ page }) => {
      await page.route(/\/v1\/accounts\/[^/]+\/threads\/sim_mei\/unread-mark$/, async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        await route.fulfill({ response, json: { ...body, remoteSync: "failed", serviceCode: null } });
      });
    },
    ready: async ({ page, expect }) => {
      await expect(row(page, "Mei Chen")).toBeVisible();
      await expect(row(page, "Mei Chen").locator(".count")).toHaveCount(0);
    },
    actions: async ({ page, expect }) => {
      const meiItem = page.locator('.thread-list-item[data-thread-id="sim_mei"]');
      await row(page, "Mei Chen").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Mark as unread", exact: true }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(row(page, "Mei Chen").locator(".count")).toHaveText("1");
      await expect(meiItem.getByRole("alert")).toContainText("Marked unread here, but could not notify other devices.");
      await expect(meiItem.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
    },
  },
];
