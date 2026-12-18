import { expect, playerStorageKey, readPlayerValue, test } from "./signed-in-player.mjs";

import { startedPlayer } from "../test/playerFixtures.mjs";
import { mockPlayerProgress } from "./signed-in-player.mjs";

test("earned credits buy specific singles with a single debit after storage retry", async ({ page }) => {
  const progress = startedPlayer();
  progress.matches = ["win", "win", "loss"].map((outcome, index) => ({
    id: "match-" + index, outcome, mode: "casual", playerDeckId: "coral-garden", opponentDeckId: "blue-water",
  }));
  await mockPlayerProgress(page, playerStorageKey.split(".").at(-1), progress);
  await page.goto("/#shop");
  const balance = page.locator(".shop-wallet strong");
  await expect(balance).toHaveText("120");
  await page.getByRole("button", { name: "Challenges", exact: true }).click();
  await expect(page.getByText("60 credits earned", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.locator(".shop-item")).toHaveCount(192);
  await expect(page.getByRole("button", { name: /Red Tide|Algae Bloom/ })).toHaveCount(0);
  for (const name of ["Great White, 1500 credits", "Blue Whale, 1500 credits", "Colossal Squid, 1500 credits",
    "Ocean Sunfish, 600 credits", "Basking Shark, 800 credits", "Coelacanth, 1000 credits", "Elkhorn Coral · Stage 2, 600 credits"]) {
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(1);
  }
  await expect(page.getByRole("button", { name: /pack|Grown-ups/i })).toHaveCount(0);
  await page.getByRole("searchbox").fill("French Angelfish");
  await expect(page.locator(".shop-item")).toHaveCount(1);
  await page.getByRole("button", { name: "French Angelfish, 90 credits", exact: true }).click();
  const checkout = page.getByRole("dialog", { name: "French Angelfish", exact: true });
  await page.evaluate(storageKey => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === storageKey) {
        const raw = JSON.parse(value).values["searealm.collection.v1"];
        if (raw && Object.keys(JSON.parse(raw).receipts ?? {}).length > 0) throw new Error("Test device is full");
      }
      return original.call(this, key, value);
    };
    window.enableShopWrites = () => { Storage.prototype.setItem = original; };
  }, playerStorageKey);
  await checkout.getByRole("button", { name: "Buy for 90 credits", exact: true }).click();
  await expect(checkout.getByText("This purchase is waiting to save.")).toBeVisible();
  await expect(checkout.getByText("One copy added to your collection.")).toHaveCount(0);
  await page.evaluate(() => window.enableShopWrites());
  await checkout.getByRole("button", { name: "Retry saving", exact: true }).click();
  await expect(checkout.getByText("One copy added to your collection.")).toBeVisible();
  await checkout.getByRole("button", { name: "Close", exact: true }).click();
  await expect(balance).toHaveText("30");
  await page.reload();
  await expect(balance).toHaveText("30");
  const readCollection = () => readPlayerValue(page, "searealm.collection.v1");
  let saved = await readCollection();
  expect(saved.cards["french-angelfish"]).toBe(3);
  expect(Object.keys(saved.receipts)).toHaveLength(1);

  await page.getByRole("searchbox").fill("Great White");
  await page.getByRole("button", { name: "Great White, 1500 credits" }).click();
  await expect(page.getByRole("button", { name: "Need 1470 more credits" })).toBeDisabled();
});
