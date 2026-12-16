import { expect, test } from "@playwright/test";
import { cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { matchSessions, playMove, startMatch } from "./match-sessions.mjs";

// Move one real Crab Trap into the seeded Blue Water hand. The original four
// Foundation and four Pals split, deck totals and eligible copies stay intact.
function opening(decks) {
  let game = createFriendGame(decks, cardsById, () => .25);
  game.conditions = ["clear-water"];
  const { hand, pals } = game.players[0];
  const from = pals.indexOf("crab-trap");
  const to = hand.findIndex(id => cardsById[id].kind === "support");
  expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
  [hand[to], pals[from]] = [pals[from], hand[to]];
  for (const seat of [0, 1]) {
    game = applyFriendAction(game, seat, { type: "play", cardId: "boulder-star-coral-base" }, cardsById);
    game = applyFriendAction(game, seat, { type: "finishSetup" }, cardsById);
  }
  return game;
}

test("Crab Trap uses the V2 card rail, keeps edits private and spends only on Add Selected", async ({ page, browser, baseURL }) => {
  test.setTimeout(100000);
  const fixture = await friendFixture({ createGame: opening });
  const guest = await browser.newPage({ viewport: page.viewportSize() });
  try {
    const screen = await startMatch(fixture, "blue-water");
    const { connect, views } = matchSessions(fixture, baseURL);
    await Promise.all([connect(page, 0, screen), connect(guest, 1, screen)]);
    for (const tab of [guest, page]) {
      await tab.bringToFront();
      await tab.locator("[data-compact-condition-continue]").click();
      await expect(tab.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 12000 });
    }
    await page.locator('[data-tutorial-draw-add="foundation"]:visible').click();
    const before = await playMove(page, "draw", page.locator('[data-tutorial-target="confirm-draw"]:visible'));
    const player = before.game.players[0];
    const trap = before.game.actions.find(({ action }) => action.type === "play" && action.cardId === "crab-trap");
    expect(trap.search.cardIds).toEqual(["arrow-crab", "arrow-crab", "blue-crab", "blue-crab", "octopus", "octopus", "oysters"]);
    const moves = [];
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/players/matches")) {
        moves.push(request.postDataJSON().move);
      }
    });

    const hand = page.locator("[data-mobile-hand-dock]");
    const support = hand.locator('button[data-card-id="crab-trap"]');
    const picker = page.locator('[data-compact-deck-search="support"]');
    const rail = picker.locator("[data-compact-search-rail]");
    const confirm = picker.getByRole("button", { name: "Add Selected", exact: true });
    const pick = name => rail.getByRole("button", { name, exact: true });
    async function openSearch() {
      await support.click();
      await page.getByRole("dialog", { name: "Crab Trap preview", exact: true })
        .getByRole("button", { name: "Play Card", exact: true }).click();
      await expect(picker.getByRole("heading", { name: /choose up to 2 invertebrates/i })).toBeVisible();
      await expect(rail.locator("[data-search-choice-card]")).toHaveCount(4);
      await expect(page.getByRole("dialog", { name: "Resolve card effect" })).toHaveCount(0);
      await expect(confirm).toBeDisabled();
    }

    await openSearch();
    await pick("Select Arrow Crab").click();
    await expect(confirm).toBeEnabled();
    await picker.getByRole("button", { name: "Close", exact: true }).click();
    await expect(picker).toHaveCount(0);
    await expect(support).toBeVisible();
    await expect(page.locator('[data-rp-bank-target="player"] strong')).toHaveText(String(player.rp));
    expect(moves).toEqual([]);
    expect(views.get(page).revision).toBe(before.revision);

    await openSearch();
    await pick("Inspect Arrow Crab details").click();
    const inspector = page.getByRole("dialog", { name: "Arrow Crab", exact: true });
    await expect(inspector).toContainText("Deck search preview");
    await inspector.getByRole("button", { name: "Close card inspector" }).click();
    await pick("Select Arrow Crab").click();
    await pick("Selected 1/2 Arrow Crab").click();
    await expect(pick("Selected 2/2 Arrow Crab")).toHaveAttribute("aria-pressed", "true");
    await pick("Selected 2/2 Arrow Crab").click();
    await expect(confirm).toBeDisabled();
    await pick("Select Arrow Crab").click();
    await pick("Select Blue Crab").click();
    await expect(picker.getByRole("status")).toHaveText("2/2 selected");

    // Poll from the peer while the picks are still uncommitted.
    await guest.bringToFront();
    await expect.poll(() => views.get(guest).revision, { timeout: 15000 }).toBe(before.revision);
    const other = views.get(guest).game;
    expect(other.search).toBeNull();
    expect(other.actions).toEqual([]);
    expect(other.players[0]).not.toHaveProperty("hand");
    await expect(guest.locator("[data-compact-search-rail]")).toHaveCount(0);
    await page.bringToFront();
    expect(moves).toEqual([]);
    const committed = await playMove(page, "play", confirm);
    const picks = ["arrow-crab", "blue-crab"];
    expect(moves).toEqual([{ type: "play", cardId: "crab-trap", searchCardIds: picks }]);
    expect(committed.revision).toBe(before.revision + 1);
    expect(committed.game.search).toBeNull();
    const after = committed.game.players[0];
    expect(after.hand).toEqual([...player.hand.filter(id => id !== "crab-trap"), ...picks]);
    expect(after.palsCount).toBe(player.palsCount - 2);
    expect(after.discard).toEqual([...player.discard, "crab-trap"]);
    expect(after.rp).toBe(player.rp - trap.cost);
    await expect(picker).toHaveCount(0);
    await expect(support).toHaveCount(0);
    for (const id of picks) await expect(hand.locator(`button[data-card-id="${id}"]`)).toHaveCount(1);
    await guest.bringToFront();
    await expect.poll(() => views.get(guest).revision, { timeout: 15000 }).toBe(committed.revision);
    const revealed = views.get(guest).game;
    expect(revealed.search).toBeNull();
    expect(revealed.players[0]).not.toHaveProperty("hand");
    for (const id of picks) expect(revealed.log).toContain(`Crab Trap · Selected ${cardsById[id].name}.`);
  } finally {
    await guest.close();
    await fixture.db.close();
  }
});
