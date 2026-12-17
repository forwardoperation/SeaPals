import { test, expect } from "@playwright/test";
import { cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { queueCardEffects } from "../../../src/lib/friendMatchEffects.mjs";
import { matchSessions, playMove, startMatch } from "./match-sessions.mjs";

async function openSceneOptions(page) {
  const dialog=page.getByRole("dialog", {name:"Scene options",exact:true});
  if (!(await dialog.count())) await page.getByRole("button", {name:"Camera and scene options",exact:true}).click();
  await expect(dialog).toBeVisible();
}
async function closeSceneOptions(page) {
  const dialog=page.getByRole("dialog", {name:"Scene options",exact:true});
  if (await dialog.count()) await dialog.getByRole("button", {name:"Close scene options",exact:true}).click();
}


function opening(decks) {
  let game = createFriendGame(decks, cardsById, () => .25);
  game.conditions = ["clear-water"];
  const base = "lettuce-coral-base";
  for (const seat of [0, 1]) {
    const { hand, foundation } = game.players[seat];
    if (!hand.includes(base)) {
      const from = foundation.indexOf(base), to = hand.findIndex(id => cardsById[id].kind === "coral" && id !== base);
      expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
      [hand[to], foundation[from]] = [foundation[from], hand[to]];
    }
    game = applyFriendAction(game, seat, { type: "play", cardId: base }, cardsById);
    game = applyFriendAction(game, seat, { type: "finishSetup" }, cardsById);
  }
  while (game.phase === "Choose") game = applyFriendAction(game, game.turn, { type: "draw", pile: "pals" }, cardsById);
  return game;
}

test("a mandatory online choice restores hidden cards without revealing private cards or submitting scene actions", async ({ page, browser, baseURL }) => {
  test.setTimeout(120000);
  const fixture = await friendFixture({ createGame: opening });
  const guest = await browser.newPage({ viewport: page.viewportSize() });
  try {
    const screen = await startMatch(fixture), id = screen.split("/")[1];
    const { connect, views } = matchSessions(fixture, baseURL);
    await Promise.all([connect(page, 0, screen), connect(guest, 1, screen)]);
    for (const tab of [guest, page]) {
      await tab.bringToFront();
      await tab.emulateMedia({ reducedMotion: "reduce" });
      await tab.locator("[data-compact-condition-continue]").click();
      await expect(tab.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 15000 });
      await expect(tab.locator("[data-living-reef-scene]")).toHaveAttribute("data-reef-status", "ready", { timeout: 20000 });
    }
    await page.bringToFront();
    const before = views.get(page), moves = [];
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/players/matches")) moves.push(request.postDataJSON());
    });
    const scene = page.locator("[data-living-reef-scene]"), gameUI = page.locator("#seapals-game-interface");
    const visibleCreatures = await scene.getAttribute("data-reef-creatures");
    await openSceneOptions(page);
  await page.getByRole("button", { name: "Hide cards and explore your reef" }).click();
    await expect(gameUI).toHaveAttribute("inert", "");
    await expect(gameUI).toBeHidden();
    await expect(page.locator(".online-presence")).toBeVisible();
    await openSceneOptions(page);
    await page.getByRole("combobox", { name: "Underwater arena" }).selectOption("open-ocean");
    expect(moves).toEqual([]);
    expect(views.get(page).revision).toBe(before.revision);

    // Deliver a real engine pending effect while the cards are hidden. The
    // fixture changes only the test database; the client still receives the
    // actual seat-scoped projection and commits through the real handler.
    const { rows: [row] } = await fixture.db.query("select game from player_matches where id=$1", [id]);
    const pending = row.game;
    Object.assign(pending, { turn: 0, phase: "Build", draws: 0, pending: [] });
    pending.players[0].hand = ["explorer-jordan", "blue-whale"];
    pending.players[0].pals = ["recovery", "blue-tang", "fishing", "anemone", "sea-urchin"];
    queueCardEffects(pending, cardsById["explorer-jordan"]);
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2", [JSON.stringify(pending), id]);
    // The canonical app routes inspection effects to its existing V2 picker,
    // rather than the generic OnlineDecision dialog.
    const chooseMain = page.getByRole("button", { name: /Main Deck.*5 cards/i });
    await expect(chooseMain).toBeVisible({ timeout: 20000 });
    await expect(gameUI).toBeVisible();
    await expect(gameUI).not.toHaveAttribute("inert", "");
    await expect(page.getByRole("group", { name: "Underwater scene controls" })).toHaveCount(0);
    await expect(scene).toHaveAttribute("data-reef-creatures", visibleCreatures);
    expect(moves).toEqual([]);
    const committed = await playMove(page, "effect", chooseMain);
    expect(moves).toHaveLength(1);
    expect(committed.game.deckPeek.cardIds).toEqual(pending.players[0].pals);
    await expect(page.locator("[data-online-peek]")).toBeVisible();
    await expect(scene).toHaveAttribute("data-reef-creatures", visibleCreatures);
    await guest.bringToFront();
    await expect.poll(() => views.get(guest).revision, { timeout: 20000 }).toBe(committed.revision);
    expect(views.get(guest).game.deckPeek).toBeNull();
    expect(views.get(guest).game.players[0]).not.toHaveProperty("hand");
    await expect(guest.locator("[data-online-peek]")).toHaveCount(0);
  } finally {
    await guest.close();
    await fixture.db.close();
  }
});

test("online hand-limit decisions restore the game and still commit through the authoritative move handler", async ({ page, baseURL }) => {
  test.setTimeout(90000);
  const fixture = await friendFixture({ createGame: opening });
  try {
    const screen = await startMatch(fixture), id = screen.split("/")[1];
    const { connect } = matchSessions(fixture, baseURL);
    await connect(page, 0, screen);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("[data-compact-condition-continue]").click();
    await expect(page.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 15000 });
    await expect(page.locator("[data-living-reef-scene]")).toHaveAttribute("data-reef-status", "ready", { timeout: 20000 });
    await openSceneOptions(page);
  await page.getByRole("button", { name: "Hide cards and explore your reef" }).click();
    await expect(page.locator("#seapals-game-interface")).toHaveAttribute("inert", "");
    const { rows: [row] } = await fixture.db.query("select game from player_matches where id=$1", [id]);
    const overflow = row.game;
    Object.assign(overflow, { turn: 0, phase: "Build", draws: 0, pending: [], conditionId: "algae-bloom" });
    overflow.players[0].hand = ["blue-whale", "explorer-jordan", "recovery", "blue-tang", "fishing", "anemone", "sea-urchin", "blue-crab"];
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2", [JSON.stringify(overflow), id]);
    const decision = page.getByRole("dialog", { name: "Discard down to the hand limit", exact: true });
    await expect(decision).toBeVisible({ timeout: 20000 });
    await expect(page.locator("#seapals-game-interface")).toBeVisible();
    await expect(page.locator("#seapals-game-interface")).not.toHaveAttribute("inert", "");
    await expect(page.getByRole("group", { name: "Underwater scene controls" })).toHaveCount(0);
    const result = await playMove(page, "discardExcess", decision.getByRole("button", { name: /^Discard Blue Whale for/ }));
    expect(result.game.players[0].hand).toHaveLength(7);
    expect(result.game.players[0].discard).toContain("blue-whale");
    await expect(decision).toHaveCount(0);
    await expect(page.locator("[data-living-reef-scene]")).toHaveAttribute("data-reef-creatures", "0");
  } finally { await fixture.db.close(); }
});
