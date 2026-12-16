import { expect, readPlayerValue, test } from "./signed-in-player.mjs";

async function matchState(page) {
  const { hand, rp } = (await readPlayerValue(page, "seapals.simulator-v2.resume.v1")).state;
  return { hand, rp };
}

async function inspectCard(page, card, input) {
  const name = await card.locator(".seapals-mobile-hand-card-name").textContent();
  const src = await card.locator("img").getAttribute("src");
  if (input === "mouse") await card.click();
  else await card.tap();

  const preview = page.getByRole("dialog", { name: `${name} preview`, exact: true });
  await expect(preview).toBeVisible();
  const art = preview.getByRole("img", { name, exact: true });
  await expect(art).toHaveAttribute("src", src);
  await expect.poll(() => art.evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(art).toBeInViewport({ ratio: 0.97 });
  const thumb = await card.boundingBox();
  await expect.poll(() => art.evaluate(img => img.getBoundingClientRect().width)).toBeGreaterThan(thumb.width * 1.5);
  return preview;
}

test("hand cards open a full preview on tap and click; only choosing Play Card starts placement", async ({ page }, testInfo) => {
  await page.goto("/#casual");
  await page.getByRole("button", { name: "Medium", exact: true }).tap();
  await page.getByRole("button", { name: "Play computer", exact: true }).tap();
  await page.getByRole("button", { name: "Match setup", exact: true }).tap();
  await expect(page.getByRole("slider", { name: "Opponent difficulty" })).toHaveAttribute("aria-valuetext", "Medium");
  await page.getByRole("button", { name: /^Start match$/i }).tap();
  await page.getByRole("button", { name: /^Flip the opening coin/ }).tap();
  await page.getByRole("button", { name: "Begin Setup", exact: true }).tap();
  const hand = page.locator("[data-mobile-hand-dock]");
  const playable = hand.locator("button[data-setup-playable=true]").first();
  // The opening deal guarantees a base Coral, and the creature cards cannot
  // be placed during Setup. Wait for the deal to finish before inspecting.
  await expect(playable).toBeVisible({ timeout: 15000 });
  const before = await matchState(page);
  const unavailable = hand.locator("button[data-card-id]:not([data-setup-playable=true])").first();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const lockedPreview = await inspectCard(page, unavailable, "touch");
  const transforms = await lockedPreview.getByRole("img").evaluate(img =>
    img.getAnimations().flatMap(animation => animation.effect.getKeyframes()).filter(frame => frame.transform),
  );
  expect(transforms).toHaveLength(0);
  await expect(lockedPreview.getByRole("button", { name: "Play Card", exact: true })).toBeDisabled();
  await lockedPreview.getByRole("button", { name: "Close preview", exact: true }).tap();
  await expect(lockedPreview).toBeHidden();
  await expect(unavailable).toBeFocused();
  expect(await matchState(page)).toEqual(before);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  const preview = await inspectCard(page, playable, "mouse");
  await expect(preview.getByRole("button", { name: "Play Card", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("hand-preview.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await expect(playable).toBeFocused();
  expect(await matchState(page)).toEqual(before);

  await playable.tap();
  const playButton = await preview.getByRole("button", { name: "Play Card", exact: true }).boundingBox();
  // Hit the button immediately, even if the artwork is still flying past it.
  await page.touchscreen.tap(playButton.x + playButton.width / 2, playButton.y + playButton.height / 2);
  await expect(preview).toBeHidden();
  await page.getByRole("button", { name: "Click to place your Coral", exact: true }).tap();
  await expect.poll(async () => (await matchState(page)).hand.length).toBe(before.hand.length - 1);
});
