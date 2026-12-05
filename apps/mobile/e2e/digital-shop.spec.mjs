import { expect, test } from "@playwright/test";

test("earned credits buy usable cards and packs with a single debit after storage retry", async ({ page }) => {
  // A returning player with two wins and one loss qualifies for the 60-credit
  // three-match challenge as well as 40 win credits.
  await page.addInitScript(() => {
    if (localStorage.getItem("searealm.mobile.v1")) return;
    const results = ["win", "win", "loss"].map((outcome, index) => ({
      id: `match-${index}`, outcome, mode: "casual", playerDeckId: "coral-garden", opponentDeckId: "blue-water",
    }));
    localStorage.setItem("searealm.mobile.v1", JSON.stringify({ version: 1, values: { "searealm.match-results.v1": JSON.stringify(results) } }));
  });
  await page.goto("/#shop");
  const balance = page.locator(".shop-wallet strong");
  await expect(balance).toHaveText("100");
  await page.getByRole("button", { name: "Challenges", exact: true }).click();
  await expect(page.getByText("60 credits earned", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Digital items", exact: true }).click();
  await page.getByRole("button", { name: "Great White, 60 credits", exact: true }).click();
  const checkout = page.getByRole("dialog", { name: "Great White", exact: true });
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === "searealm.mobile.v1") {
        const raw = JSON.parse(value).values["searealm.collection.v1"];
        if (raw && Object.keys(JSON.parse(raw).receipts ?? {}).length > 0) throw new Error("Test device is full");
      }
      return original.call(this, key, value);
    };
    window.enableShopWrites = () => { Storage.prototype.setItem = original; };
  });
  await checkout.getByRole("button", { name: "Buy for 60 credits", exact: true }).click();
  await expect(checkout.getByText("This purchase is waiting to save.")).toBeVisible();
  await expect(checkout.getByText("One copy added to your collection.")).toHaveCount(0);
  await page.evaluate(() => window.enableShopWrites());
  await checkout.getByRole("button", { name: "Retry saving", exact: true }).click();
  await expect(checkout.getByText("One copy added to your collection.")).toBeVisible();
  await checkout.getByRole("button", { name: "Close", exact: true }).click();
  await expect(balance).toHaveText("40");
  await page.reload();
  await expect(balance).toHaveText("40");
  const readCollection = () => page.evaluate(() =>
    JSON.parse(JSON.parse(localStorage.getItem("searealm.mobile.v1")).values["searealm.collection.v1"]));
  let saved = await readCollection();
  expect(saved.cards["great-white"]).toBe(1);
  expect(Object.keys(saved.receipts)).toHaveLength(1);

  await page.getByRole("button", { name: "Discovery pack, 40 credits" }).click();
  const packDialog = page.getByRole("dialog", { name: "Discovery pack", exact: true });
  await packDialog.getByRole("button", { name: "Buy for 40 credits" }).click();
  await expect(packDialog.getByText("Your pack is ready to open.")).toBeVisible();
  await packDialog.getByRole("button", { name: "Go to Collect" }).click();
  await expect(page.getByRole("heading", { name: "Collect", exact: true })).toBeVisible();
  saved = await readCollection();
  expect(Object.keys(saved.receipts)).toHaveLength(2);
  const grant = Object.keys(saved.packs).find((id) => id.startsWith("shop:"));
  expect(saved.packs[grant]).toEqual({ label: "Discovery pack", cardIds: null });
  await page.getByRole("button", { name: /Open a pack/ }).click();
  await expect(page.getByRole("dialog", { name: "Your discovery pack" })).toBeVisible();
  saved = await readCollection();
  expect(saved.packs[grant].cardIds).toHaveLength(3);
  expect(saved.packs.welcome.cardIds).toBeNull();
  await page.goto("/#shop");
  await expect(balance).toHaveText("0");
  await page.getByRole("button", { name: "French Angelfish, 20 credits" }).click();
  await expect(page.getByRole("button", { name: "Need 20 more credits" })).toBeDisabled();
});
