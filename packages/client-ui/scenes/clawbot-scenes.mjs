// WeChat ClawBot (@weclaw) chat view on desktop and mobile viewports.
import { ACCOUNT } from "./accounts.mjs";
import { row, standardWorld } from "./shared.mjs";

const CLAWBOT_ID = "sim_clawbot@weclaw";
const CLAWBOT_NAME = "ClawBot Helper";
const QUESTION_TEXT = "Can you summarize the weekend trail checklist?";
const ANSWER_EXCERPT = "Here is a short checklist: water, shell jacket, headlamp";

/** Standard chats plus one synthetic ClawBot conversation. */
async function clawbotWorld(sim) {
  const world = await standardWorld(sim);
  await sim.seedClawBot();
  await sim.warmAvatars([CLAWBOT_ID], ["CH"]);
  return { ...world, clawbot: CLAWBOT_ID };
}

/** Assert the ClawBot chat keeps its contact name across every surface (header, sender, composer, list). */
async function expectClawBotName({ page, expect }) {
  await expect(page.locator(".chat-header")).toContainText(CLAWBOT_NAME);
  await expect(page.locator(".chat-header")).not.toContainText("Alex Morgan");
  await expect(page.locator(".messages .message-meta b")).toHaveText(CLAWBOT_NAME);
  await expect(page.locator(".composer textarea")).toHaveAttribute("placeholder", new RegExp(CLAWBOT_NAME));
  if ((page.viewportSize()?.width ?? 1280) > 720) {
    const clawbotRow = row(page, CLAWBOT_NAME);
    await expect(clawbotRow).toBeVisible();
    await expect(clawbotRow).toContainText("Here is a short checklist");
    await expect(row(page, "Alex Morgan")).toHaveCount(0);
  }
}

// What a WeChat ClawBot answers, drawn from its Markdown. The simulator's ClawBot only sends one plain
// answer, so these texts come from Daniel, and the thread routes give his chat a ClawBot's ID on their way to the UI.
const PEER = "sim_daniel";

const HOTELS = `## A hotel near the station

It has **breakfast** and costs *less* than last week:

Hotel | Price | Rating
--- | --- | ---
Harbor View | ~~$140~~ $96 | 5* superior

1. Book by Friday
   - Ask for a quiet room

2. Compare on https://example.com/hotels (no sign-in)`;

const SCRIPT = `> Prices change daily, so this checks them again.

\`\`\`python
print("Total:", 96 * 3)  # 3 nights
\`\`\``;

async function seedAnswersWorld(sim) {
  await sim.addAccount(ACCOUNT);
  await sim.signIn(ACCOUNT);
  await sim.warmAvatars(["sim_mei"], ["MC"]);
  await sim.advance(120);
  await sim.inbound("sim_mei", "Are we still on for lunch tomorrow?");
  await sim.settled("sim_mei", 1);
  await sim.advance(30);
  await sim.inbound(PEER, "Find **one** hotel near the station", { self: true });
  await sim.advance(20);
  await sim.inbound(PEER, HOTELS);
  await sim.advance(20);
  await sim.inbound(PEER, SCRIPT);
  await sim.settled(PEER, 3);
  // Read already: opening the chat would otherwise bring an event that names Daniel's chat.
  await sim.markRead(PEER);
  return {};
}

const answersWorld = (sim) => sim.snapshot("clawbot-answers", seedAnswersWorld);

/** Asks the hub for Daniel's chat where the UI asks for the ClawBot's, and names it in the answer as the hub names a ClawBot. */
async function routeAnswers(page) {
  await page.route(/\/v1\/accounts\/[^/]+\/threads(?:[/?]|$)/, async (route) => {
    const response = await route.fetch({ url: route.request().url().replace(encodeURIComponent(CLAWBOT_ID), PEER) });
    const body = JSON.parse((await response.text()).replaceAll(PEER, CLAWBOT_ID));
    for (const thread of [body, ...(body.items ?? [])]) if (thread.id === CLAWBOT_ID) thread.displayName = null;
    await route.fulfill({ response, json: body });
  });
}

async function answersReady({ page, expect }) {
  await expect(page.locator(".chat-row")).toHaveCount(2);
  const answers = page.locator(".message-markdown");
  await expect(answers).toHaveCount(2);
  await expect(answers.getByRole("heading", { name: "A hotel near the station" })).toBeVisible();
  await expect(answers.getByRole("cell", { name: "5* superior" })).toBeVisible();
  await expect(answers.getByRole("button", { name: "Copy" })).toBeVisible();
  // What you send stays as written.
  await expect(page.locator("article.own").getByText("Find **one** hotel near the station")).toBeVisible();
}

export const clawbotScenes = [
  {
    name: "clawbot-chat",
    route: "chat",
    description: "WeChat ClawBot chat showing a plain-text exchange with unsupported call and composer actions hidden.",
    viewports: ["desktop", "narrow"],
    setup: clawbotWorld,
    target: (world) => ({ account: ACCOUNT.id, thread: world.clawbot }),
    ready: async ({ page, expect }) => {
      await expectClawBotName({ page, expect });
      await expect(page.locator(".messages").getByText(QUESTION_TEXT)).toBeVisible();
      await expect(page.locator(".messages").getByText(ANSWER_EXCERPT)).toBeVisible();
      await expect(page.getByRole("button", { name: "Attach file" })).toBeVisible();
      // Unsupported actions are hidden rather than explained.
      await expect(page.getByRole("button", { name: "Stickers" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Share contact card" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Send location" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Voice call" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Video call" })).toHaveCount(0);
    },
    verify: async ({ page, expect }) => {
      await expectClawBotName({ page, expect });
    },
  },
  {
    name: "clawbot-answer",
    route: "chat",
    description:
      "A ClawBot chat whose answers show their Markdown as headings, a table, lists, a quote, a link and colored code, below your own text as written.",
    viewports: ["desktop", "narrow"],
    setup: answersWorld,
    target: () => ({ account: ACCOUNT.id, thread: CLAWBOT_ID }),
    prepare: ({ page }) => routeAnswers(page),
    ready: answersReady,
  },
  {
    name: "clawbot-answer-dark",
    route: "chat",
    description: "The same ClawBot answers in the dark theme, with its own link and code colors.",
    viewports: ["desktop"],
    setup: answersWorld,
    target: () => ({ account: ACCOUNT.id, thread: CLAWBOT_ID }),
    prepare: async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("agentwechat-theme", "dark"));
      await routeAnswers(page);
    },
    ready: answersReady,
  },
];
