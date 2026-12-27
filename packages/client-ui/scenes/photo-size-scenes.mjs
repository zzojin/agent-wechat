import { WECHAT_MESSAGE_TYPE } from "@agent-wechat/shared";
import { ACCOUNT } from "./accounts.mjs";
import { standardWorld } from "./shared.mjs";

/** Picture sizes and the size each is shown at in the chat. */
const PHOTOS = [
  { name: "landscape", width: 1440, height: 1080, shown: [213, 160] },
  { name: "phone", width: 1080, height: 2400, shown: [111, 246] },
  // The cropped ones come last, where the screenshot shows them.
  { name: "wide", width: 3500, height: 1000, shown: [246, 82] },
  { name: "long", width: 1080, height: 6000, shown: [82, 246] },
];

/** Ten numbered bands along the long side, so a crop is visible. */
function bands({ width, height }) {
  const tall = height > width;
  const band = (index) => {
    const [x, y, w, h] = tall ? [0, (index * height) / 10, width, height / 10] : [(index * width) / 10, 0, width / 10, height];
    const fill = index % 2 ? "#cddef5" : "#f6f0de";
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/><text x="${x + w / 2}" y="${y + h / 2}" font-family="sans-serif" font-size="110" text-anchor="middle" dominant-baseline="central" fill="#283c64">${index}</text>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${Array.from({ length: 10 }, (_, index) => band(index)).join("")}</svg>`;
}

async function seedPhotoSizes(sim) {
  const world = await standardWorld(sim);
  const initial = await sim.messages(world.mei);
  for (const kind of ["sticker", ...PHOTOS.map(() => "image")]) {
    await sim.advance(20);
    await sim.media(world.mei, kind);
  }
  await sim.settled(world.mei, initial.length + PHOTOS.length + 1);
  const known = new Set(initial.map((message) => message.id));
  const added = (await sim.messages(world.mei)).filter((message) => !known.has(message.id));
  const photos = added.filter((message) => message.type === WECHAT_MESSAGE_TYPE.IMAGE).map((message) => message.id);
  const sticker = added.find((message) => message.type === WECHAT_MESSAGE_TYPE.STICKER).id;
  await sim.warmPhotos(world.mei);
  await sim.autoDownloaded([...photos, sticker]);
  const assets = [];
  for (const [index, id] of photos.entries()) {
    const { items } = await sim.client.mediaAssets(ACCOUNT.id, id);
    for (const asset of items) assets.push([asset.id, index]);
  }
  return { ...world, photos, sticker, assets };
}

/** Checks a chat picture's size. A narrow window may shrink it to fit, but not change its shape. */
export async function expectPhotoSize({ page, expect }, picture, [width, height], message) {
  const fitted = async () => {
    const box = await picture.boundingBox();
    if (!box) return "not shown";
    const narrow = page.viewportSize().width < 640 && box.width > 200 && box.width < width;
    const scale = narrow ? box.width / width : 1;
    return Math.abs(box.width - width * scale) < 1 && Math.abs(box.height - height * scale) < 1 ? "as expected" : `${box.width}x${box.height}`;
  };
  await expect.poll(fitted, { message: `${message} at ${width}x${height}` }).toBe("as expected");
}

export const photoSizeScenes = [
  {
    name: "chat-photo-sizes",
    route: "chat",
    description: "A sticker, a landscape photo, a phone screenshot, and a wide and a long picture cropped to their middle, at the official client's sizes.",
    viewports: ["desktop", "narrow"],
    setup: (sim) => sim.snapshot("chat-photo-sizes", seedPhotoSizes),
    target: (world) => ({ account: ACCOUNT.id, thread: world.mei }),
    prepare: async ({ page, world }) => {
      const byAsset = new Map(world.assets);
      await page.route(/\/media\/[^/]+\/content(?:\?.*)?$/, (route) => {
        const id = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-2));
        const index = byAsset.get(id);
        return index === undefined ? route.continue() : route.fulfill({ body: bands(PHOTOS[index]), contentType: "image/svg+xml" });
      });
    },
    ready: async ({ page, expect, world }) => {
      // Pictures load once their bubble is in view, so scroll to the bubble, not the picture.
      const sticker = page.locator(`article[data-message-id="${world.sticker}"] .sticker-card`);
      await sticker.scrollIntoViewIfNeeded();
      await expectPhotoSize({ page, expect }, sticker.locator("img"), [144, 144], "sticker");
      for (const [index, id] of world.photos.entries()) {
        const { name, shown } = PHOTOS[index];
        const card = page.locator(`article[data-message-id="${id}"] .visual-media`);
        const picture = card.locator("img.media-preview");
        await card.scrollIntoViewIfNeeded();
        await expectPhotoSize({ page, expect }, picture, shown, name);
        // Cropped, not squashed.
        await expect(picture, name).toHaveCSS("object-fit", "cover");
        // The bubble is as wide as the picture: no empty strip beside it.
        expect((await card.boundingBox()).width, name).toBeCloseTo((await picture.boundingBox()).width, 0);
      }
    },
  },
];
