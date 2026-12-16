import { test, expect } from "@playwright/test";
import { cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { matchSessions, playMove, startMatch } from "./match-sessions.mjs";

const base = "lettuce-coral-base";
const upgrade = cardsById[base].upgrade.nextCardId;

// Seed a reproducible deal, then use the real engine for both setup turns.
function opening(decks) {
  let game = createFriendGame(decks, cardsById, () => .25);
  game.conditions = ["clear-water", "abundant-sunlight"];
  for (const seat of [0, 1]) {
    const { hand, foundation } = game.players[seat];
    for (const id of [base, upgrade]) {
      if (hand.includes(id)) continue;
      const from = foundation.indexOf(id);
      const to = hand.findIndex(card => cardsById[card].kind === "coral" && ![base, upgrade].includes(card));
      expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
      [hand[to], foundation[from]] = [foundation[from], hand[to]];
    }
    game = applyFriendAction(game, seat, { type: "play", cardId: base }, cardsById);
    game = applyFriendAction(game, seat, { type: "finishSetup" }, cardsById);
  }
  return game;
}

async function draw(tab) {
  await tab.bringToFront();
  await tab.locator('[data-tutorial-draw-add="pals"]:visible').click();
  return playMove(tab, "draw", tab.locator('[data-tutorial-target="confirm-draw"]:visible'));
}

async function previewUpgrade(tab) {
  await tab.locator(`[data-mobile-hand-dock] button[data-card-id="${upgrade}"]`).first().click();
  return tab.getByRole("dialog", { name: `${cardsById[upgrade].name} preview`, exact: true });
}

const endTurn = tab => playMove(tab, "endTurn", tab.locator("[data-mobile-turn-control]:visible"));
const reveal = async tab => {
  await tab.bringToFront();
  await tab.locator("[data-compact-condition-continue]").click();
  await expect(tab.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 12000 });
};

test("a setup coral waits a full turn, then celebrates its single upgrade on both reefs", async ({ page, browser, baseURL }) => {
  test.setTimeout(120000);
  const fixture = await friendFixture({ createGame: opening });
  const guest = await browser.newPage({ viewport: page.viewportSize() });
  try {
    const screen = await startMatch(fixture);
    const { connect, views } = matchSessions(fixture, baseURL);
    await Promise.all([connect(page, 0, screen), connect(guest, 1, screen)]);
    await reveal(guest);
    await reveal(page);

    for (const tab of [page, guest]) {
      const { game, seat } = await draw(tab);
      expect(game.round).toBe(1);
      expect(game.players[seat].rp).toBeGreaterThanOrEqual(cardsById[base].upgrade.cost.rp);
      expect(game.actions.some(({ action }) => action.cardId === upgrade)).toBe(false);
      const preview = await previewUpgrade(tab);
      await expect(preview.getByRole("button", { name: "Play Card" })).toBeDisabled();
      await expect(preview.getByRole("alert")).toContainText(/full turn/i);
      await preview.getByRole("button", { name: "Close preview" }).click();
      await endTurn(tab);
    }

    await reveal(guest);
    await reveal(page);
    const { game } = await draw(page);
    expect(game.round).toBe(2);
    const host = game.players[0].board[0].id;
    const preview = await previewUpgrade(page);
    await preview.getByRole("button", { name: "Play Card" }).click();
    const target = page.locator(`[data-upgrade-target="true"][data-hand-drop-coral-id="${host}"]`);
    const seats = [[page, "player"], [guest, "opponent"]];
    // Watch before clicking so even a fast, reduced-motion animation counts.
    const [committed] = await Promise.all([
      playMove(page, "play", target).then(async match => { await guest.bringToFront(); return match; }),
      ...seats.map(([tab, owner]) => expect(tab.locator(
        `[data-coral-upgrade-celebration][data-coral-upgrade-owner="${owner}"][data-coral-upgrade-instance="foundation:${host}"]`,
      )).toBeVisible({ timeout: 15000 })),
    ]);
    expect(committed.game.players[0].board[0]).toMatchObject({ id: host, cardId: upgrade });
    expect(committed.game.players[0].rp).toBe(game.players[0].rp - cardsById[base].upgrade.cost.rp);
    for (const [tab, owner] of seats) {
      await tab.bringToFront();
      await expect(tab.locator(`#simulator-${owner}-reef [data-card-id="${upgrade}"]`)).toBeVisible();
      await expect(tab.locator("[data-coral-upgrade-celebration]")).toHaveCount(0);
    }
    await page.bringToFront();
    const passed = await endTurn(page);
    await guest.bringToFront();
    await expect.poll(() => views.get(guest).revision, { timeout: 15000 }).toBe(passed.revision);
    await expect(guest.locator('[data-online-turn="mine"]')).toBeVisible();
    for (const [tab] of seats) await expect(tab.locator("[data-coral-upgrade-celebration]")).toHaveCount(0);
  } finally {
    await guest.close();
    await fixture.db.close();
  }
});
