import { test, expect, playerStorageKey } from "./signed-in-player.mjs";
import { completePlayer } from "../test/playerFixtures.mjs";
import { prebuiltDecks } from "../../../src/data/decks/prebuiltDecks.js";
import { SHOP_BY_ID } from "../src/digitalShop.mjs";
import { normalizeProgress } from "../src/accountProgress.mjs";

test("new account chooses a starter, faces an unowned deck and opens nine free cards", async ({ page }, info) => {
  const accountId = playerStorageKey.split(".").at(-1);
  const saved = { accountId, revision: 0, progress: null };
  await page.route("**/api/players/progress", route => {
    if (route.request().method() === "POST") {
      saved.progress = normalizeProgress(route.request().postDataJSON().progress);
      saved.revision++;
    }
    return route.fulfill({ json: saved });
  });
  await page.goto("/#decks");
  const choices = page.getByRole("group", { name: "Starting decks" });
  await expect(choices.getByRole("button")).toHaveCount(3);
  await choices.getByRole("button", { name: /Open Ocean/ }).click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("starter.png"), fullPage: true });
  await page.getByRole("button", { name: "Keep Open Ocean" }).click();
  await expect(page.getByRole("button", { name: "Use Open Ocean" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: /View template for/ })).toHaveCount(6);
  await expect.poll(() => saved.progress?.collection.starterId).toBe("open-ocean-hunt");
  await page.reload();
  await expect(choices).toHaveCount(0);
  await page.getByRole("button", { name: "View template for Coral Garden" }).click();
  await expect(page.getByRole("heading", { name: "Still needed" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("template.png") });
  await page.getByRole("button", { name: "Collect for this deck" }).click();
  const goal = page.getByRole("combobox", { name: "Collect for" });
  await expect(goal).toHaveValue("coral-garden");
  await expect(goal.getByRole("option")).toHaveCount(6);
  await goal.selectOption("darkness-shroud");
  await page.reload();
  await expect(goal).toHaveValue("darkness-shroud");
  await page.screenshot({ path: info.outputPath("goal.png") });
  await page.goto("/#template/coral-garden");
  await page.getByRole("button", { name: "Play against it" }).click();
  await expect(page.locator("#lobby-deck")).toHaveText("Coral Garden");
  await expect(page.locator(".opponent-row")).toContainText("Open Ocean");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "My decks" }).getByRole("option", { name: "Coral Garden" })).toHaveCount(0);
  await page.getByRole("button", { name: "Match setup" }).click();
  await expect(page.getByRole("combobox", { name: "Your deck" }).getByRole("option")).toHaveCount(1);
  await expect(page.getByRole("combobox", { name: "Opponent deck" }).getByRole("option")).toHaveCount(7);
  await page.goto("/#ranked");
  await expect(page.getByRole("combobox", { name: "Your deck" }).getByRole("option")).toHaveCount(1);
  await page.goto("/#collect");
  await page.getByRole("button", { name: /Open a pack/ }).click();
  await expect(page.locator(".pack-reveal-cards button")).toHaveCount(9);
  await expect.poll(() => saved.progress.collection.packs.welcome.cardIds?.length).toBe(9);
  await expect(page.locator(".pack-modal")).toContainText("Darkness Shroud ·");
  await page.screenshot({ path: info.outputPath("dive.png") });
  await page.getByRole("button", { name: "Keep exploring" }).click();
  await page.goto("/#profile");
  await expect(page.locator(".badge-shelf")).toContainText("1 / 9 earned");
  await expect(page.locator(".badge-shelf")).toContainText("Completionist");
  await expect(page.locator(".badge-shelf")).toContainText("Deck Master");
  await page.locator(".badge-shelf").screenshot({ path: info.outputPath("badges.png") });
  await page.getByRole("link", { name: /Deep Set/ }).click();
  await expect(page.getByRole("combobox", { name: "Card set" })).toHaveValue("collection/deep-set");
  await expect(page.locator(".collection-card")).toHaveCount(44);
  const owned = await page.getByRole("progressbar", { name: "Collection progress" }).evaluate(bar => bar.value);
  await page.getByRole("button", { name: "Missing", exact: true }).click();
  await expect(page.locator(".collection-card")).toHaveCount(44 - owned);
  await page.getByRole("button", { name: "All cards", exact: true }).click();
  await page.getByRole("combobox", { name: "Card set" }).selectOption("collection");
  await expect(page.locator(".collection-card")).toHaveCount(192);
  await expect(page.getByRole("button", { name: /Inspect Red Tide|Inspect Algae Bloom/ })).toHaveCount(0);
});

test("a player can finish a template with earned credits and immediately use it", async ({ page }, info) => {
  const progress = completePlayer();
  const deck = prebuiltDecks[1];
  const target = deck.cards.find(entry => entry.quantity === 4 && SHOP_BY_ID.get(entry.cardId).price === 20);
  const grants = Object.values(progress.collection.packs).filter(pack => pack.cardIds?.includes(target.cardId));
  const count = progress.collection.cards[target.cardId] - 3;
  for (const pack of grants.slice(0, count)) {
    const replacement = Object.keys(progress.collection.cards).find(id => !pack.cardIds.includes(id));
    pack.cardIds[pack.cardIds.indexOf(target.cardId)] = replacement;
  }
  const saved = { accountId: playerStorageKey.split(".").at(-1), revision: 1, progress: normalizeProgress(progress) };
  await page.route("**/api/players/progress", route => {
    if (route.request().method() === "POST") {
      saved.progress = normalizeProgress(route.request().postDataJSON().progress);
      saved.revision++;
    }
    return route.fulfill({ json: saved });
  });
  await page.goto("/#decks");
  await page.getByRole("button", { name: "View template for Drop Off" }).click();
  await expect(page.getByText("59 / 60 cards")).toBeVisible();
  await page.locator(".template-pieces button").click();
  await page.getByRole("button", { name: "Buy for 20 credits" }).click();
  await expect(page.getByText("One copy added to your collection.")).toBeVisible();
  await page.getByRole("link", { name: "Back to deck" }).click();
  await expect(page.getByText("60 / 60 cards")).toBeVisible();
  await page.getByRole("button", { name: "Use this deck" }).click();
  await expect(page.locator("#lobby-deck")).toHaveText("Drop Off");
  await page.goto("/#shop");
  await expect(page.locator(".shop-item")).toHaveCount(192);
  await page.screenshot({ path: info.outputPath("shop.png") });
  await page.goto("/#decks");
  await page.getByRole("button", { name: "Use Drop Off" }).click();
  await expect(page.locator("#lobby-deck")).toHaveText("Drop Off");
  await page.goto("/#profile");
  await expect(page.getByRole("link", { name: /Completionist/ })).toHaveAttribute("data-earned","true");
  await expect(page.getByRole("link", { name: /Deck Master/ })).toHaveAttribute("data-earned","true");
});
