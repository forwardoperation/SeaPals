import { expect, test } from "@playwright/test";
import { accounts, cardsById, friendFixture, names } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { MOBILE_STORAGE_KEY } from "../src/storage.mjs";
import { queueCardEffects } from "../../../src/lib/friendMatchEffects.mjs";

import { matchSessions, playMove } from "./match-sessions.mjs";

const shell = (tab, kind) => tab.locator(`.seapals-game-shell[data-online-match="${kind}"]`);
const hand = tab => tab.locator("[data-mobile-hand-dock] button[data-card-id]");
const menu = tab => tab.locator("[data-simulator-menu-control] > summary");

async function expectBoard(tab, kind, views, { toss = false } = {}) {
  await tab.bringToFront();
  await expect(shell(tab, kind)).toBeVisible({ timeout: 15000 });
  const { seat, game } = views.get(tab);
  const coin = tab.locator("[data-opening-coin-layer]");
  if (toss) {
    expect(game.phase).toBe("Setup");
    expect(game.turn).toBe(seat);
    expect(game.setupDone).toEqual([false, false]);
    await coin.locator("[data-flip-opening-coin]").click();
    const side = game.first === 0 ? "Reef Fish" : "blank";
    await expect(coin.getByRole("img", { name: `Coin landed ${side} side` })).toBeVisible();
    await coin.getByRole("button", { name: "Begin Setup" }).click();
  }
  await expect(coin).toHaveCount(0);
  await expect(tab.locator(`[data-online-turn="${game.turn === seat ? "mine" : "theirs"}"]`)).toBeVisible();
  const rival = game.players[1 - seat];
  expect(rival).not.toHaveProperty("hand");
  for (const player of game.players) {
    expect(player).not.toHaveProperty("foundation");
    expect(player).not.toHaveProperty("pals");
  }
  await expect.poll(() => hand(tab).evaluateAll(cards => cards.map(card => card.dataset.cardId)),
    { timeout: 12000 }).toEqual(game.players[seat].hand);
}

async function expectNoCheckpoint(tab, index) {
  const checkpoint = await tab.evaluate(storageKey => {
    const key = "seapals.simulator-v2.resume.v1";
    return JSON.parse(localStorage.getItem(storageKey))?.values?.[key] ?? localStorage.getItem(key);
  }, `${MOBILE_STORAGE_KEY}.player.${accounts[index]}`);
  expect(checkpoint).toBeNull();
}

const setupPlacement = tab => tab.getByRole("button", { name: /^Click to place your (Coral|Creature School)$/ });
const finishButton = tab => tab.locator("[data-mobile-turn-control]:visible");

async function previewOpeningFoundation(tab, id) {
  await tab.bringToFront();
  await expect(tab.locator('[data-online-turn="mine"]')).toBeVisible({ timeout: 15000 });
  const card = tab.locator(`[data-mobile-hand-dock] button[data-setup-playable=true][data-card-id="${id}"]`).first();
  await expect(card).toBeVisible({ timeout: 12000 });
  await card.click();
  const preview = tab.getByRole("dialog", { name: `${cardsById[id].name} preview`, exact: true });
  await expect(preview).toBeVisible();
  return preview;
}

async function selectOpeningFoundation(tab, id, openPreview) {
  const preview = openPreview ?? await previewOpeningFoundation(tab, id);
  await preview.getByRole("button", { name: "Play Card", exact: true }).click();
  await expect(setupPlacement(tab)).toBeVisible();
}

async function placeSelectedFoundation(tab, cardId, count, remainingRp) {
  const placed = await playMove(tab, "play", setupPlacement(tab), count - 1);
  expect(placed.game).toMatchObject({ phase: "Setup", round: 0, turn: placed.seat });
  const player = placed.game.players[placed.seat];
  expect(player.board).toHaveLength(count);
  expect(player.board.at(-1)).toMatchObject({ cardId });
  expect(player.rp).toBe(remainingRp);
  expect(placed.game.actions.some(item => item.action.type === "finishSetup")).toBe(true);
  await expect(tab.locator(`#simulator-player-reef [data-card-id="${cardId}"]`)).toBeVisible();
  await expect(hand(tab)).toHaveCount(8 - count);
  const finish = finishButton(tab);
  await expect(finish).toHaveText(/finish setup/i);
  await expect(finish).toBeEnabled();
  return placed;
}

async function finishOpeningReef(tab, openPreview) {
  await selectOpeningFoundation(tab, "lettuce-coral-base", openPreview);
  await placeSelectedFoundation(tab, "lettuce-coral-base", 2, 0);
  await expect(tab.locator('[data-mobile-hand-dock] button[data-setup-playable="true"]')).toHaveCount(0);
  return playMove(tab, "finishSetup", finishButton(tab), 2);
}

// Arrange a 2 + 1 RP opening at deal time. No out-of-band revision can
// invalidate the first placement while a player is looking at their cards.
function openingDeal(decks, toss) {
  let initial = true;
  const game = createFriendGame(decks, cardsById, () => {
    if (!initial) return .42;
    initial = false;
    return toss;
  });
  for (const player of game.players) {
    for (const id of ["mustard-hill-coral-base", "lettuce-coral-base"]) {
      if (player.hand.includes(id)) continue;
      const from = player.foundation.indexOf(id);
      const to = player.hand.findIndex(cardId => cardsById[cardId].kind === "coral" &&
        !["mustard-hill-coral-base", "lettuce-coral-base"].includes(cardId));
      expect(from).toBeGreaterThanOrEqual(0);
      expect(to).toBeGreaterThanOrEqual(0);
      [player.foundation[from], player.hand[to]] = [player.hand[to], player.foundation[from]];
    }
  }
  game.conditions = ["sardine-run", "coral-disease"];
  return game;
}

async function expectCondition(tab, number, id) {
  await tab.bringToFront();
  const card = cardsById[id];
  const reader = tab.locator('[data-compact-turn-banner="condition"]');
  await expect(reader).toBeVisible({ timeout: 15000 });
  await expect(reader).toContainText(`Round ${number} condition`);
  await expect(reader.locator("strong")).toHaveText(card.name);
  await expect(reader.locator("p")).toHaveText(card.text);
  await expect.poll(() => reader.locator("img").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await expect(tab.locator("[data-v2-condition-name]")).toHaveText(card.name);
  await expect(tab.locator(".online-round")).toHaveText(`Round ${number}`);
  await expect(tab.locator('[data-tutorial-draw-add="pals"]:visible')).toHaveCount(0);
  return reader.locator("[data-compact-condition-continue]");
}

async function openFirstRound(a, b, views) {
  const { game, seat, kind } = views.get(a);
  const [first, next] = game.first === seat ? [a, b] : [b, a];
  // The toss determines the first normal turn, independently of setup order.
  const [earlier, later] = kind === "friend" ? [next, first] : [first, next];
  for (const tab of [a, b]) {
    const view = views.get(tab);
    expect(view.game).toMatchObject({ first: game.first, turn: view.seat, setupDone: [false, false] });
    expect(view.game.actions.some(item => item.action.type === "play")).toBe(true);
    await expect(finishButton(tab)).toBeDisabled();
  }

  // A placement in progress must survive a poll reporting the peer's move.
  const base = "mustard-hill-coral-base";
  await selectOpeningFoundation(later, base);
  await selectOpeningFoundation(earlier, base);
  const opening = await placeSelectedFoundation(earlier, base, 1, 1);
  await later.bringToFront();
  await expect.poll(() => views.get(later).revision, { timeout: 15000 }).toBe(opening.revision);
  const hidden = views.get(later).game.players[opening.seat];
  expect(hidden).toMatchObject({ board: [], handCount: 8, rp: 3 });
  await expect(later.locator("#simulator-opponent-reef [data-card-id]")).toHaveCount(0);
  await expect(setupPlacement(later)).toBeVisible();
  // A face-up hand preview must survive the peer placing a card, too.
  const preview = await previewOpeningFoundation(earlier, "lettuce-coral-base");
  await later.bringToFront();
  const active = await placeSelectedFoundation(later, base, 1, 1);
  expect(active.game.setupDone).toEqual([false, false]);

  await earlier.bringToFront();
  await expect.poll(() => views.get(earlier).revision, { timeout: 15000 }).toBe(active.revision);
  await expect(preview).toBeVisible();
  const passedSetup = await finishOpeningReef(earlier, preview);
  const done = [false, false];
  done[opening.seat] = true;
  expect(passedSetup.game).toMatchObject({ phase: "Setup", round: 0, turn: active.seat, setupDone: done });
  expect(passedSetup.game.actions).toEqual([]);
  expect(passedSetup.game.players[active.seat]).toMatchObject({ board: [], handCount: 8, rp: 3 });
  await expect(earlier.locator('[data-online-turn="theirs"]')).toBeVisible();
  await expect(finishButton(earlier)).toBeDisabled();

  // The remaining player can reconnect and spend the last RP without a reroll.
  await later.bringToFront();
  await later.reload();
  await expectBoard(later, kind, views);
  const restored = views.get(later);
  expect(restored.revision).toBe(passedSetup.revision);
  expect(restored.game.setupDone).toEqual(done);
  expect(restored.game.players[active.seat]).toMatchObject({ rp: 1, board: [{ cardId: base }] });
  expect(restored.game.players[opening.seat]).toMatchObject({ board: [], handCount: 8, rp: 3 });
  await expect(finishButton(later)).toBeEnabled();
  await expect(later.locator("#simulator-opponent-reef [data-card-id]")).toHaveCount(0);
  const round = await finishOpeningReef(later);
  expect(round.game).toMatchObject({ phase: "Choose", round: 1, turn: game.first });
  expect(round.game.players.map(player => player.board.length)).toEqual([2, 2]);
  const banner = later.locator('[data-compact-turn-banner="turn"]');
  await expect(banner).toContainText(later === first ? "Your Turn" : "Opponent's Turn");
  await expect(banner).toContainText("Round 1");
  // Both seats see the same card. Leave the second player's reader open
  // while the starter collects, draws and ends the turn.
  const otherContinue = await expectCondition(next, 1, "sardine-run");
  await first.bringToFront();
  await expect(first.locator('[data-online-turn="mine"]')).toBeVisible({ timeout: 15000 });
  const proceed = await expectCondition(first, 1, "sardine-run");
  const bank = first.locator('[data-rp-bank-target="player"] strong');
  await expect(bank).toHaveText(String(round.game.turnIncome.rpBefore));
  await proceed.click();
  await expect(first.locator("[data-compact-rp-flight]").first()).toBeVisible();
  const add = first.locator('[data-tutorial-draw-add="pals"]:visible');
  await expect(add).toBeVisible({ timeout: 12000 });
  await expect(bank).toHaveText(String(round.game.turnIncome.rpAfter));
  await add.click();
  const result = await playMove(first, "draw", first.locator('[data-tutorial-target="confirm-draw"]:visible'));
  expect(result.game.phase).toBe("Build");
  expect(result.game.players[result.seat].hand).toHaveLength(7);
  await expect(hand(first)).toHaveCount(7);
  const end = first.locator("[data-mobile-turn-control]:visible");
  await expect(end).toHaveText(/end turn/i);
  const passed = await playMove(first, "endTurn", end);
  expect(passed.game.turn).toBe(1 - passed.seat);
  expect(passed.game.actions).toEqual([]);
  await expect(first.locator('[data-online-turn="theirs"]')).toBeVisible();
  await next.bringToFront();
  await expect(next.locator('[data-online-turn="mine"]')).toBeVisible({ timeout: 15000 });
  await expect(otherContinue).toBeVisible();
  await otherContinue.click();
  await expect(next.locator('[data-compact-turn-banner="turn"]')).toContainText("Your Turn");
  await expect(next.locator('[data-tutorial-draw-add="pals"]:visible')).toBeVisible({ timeout: 12000 });
  await expect(next.locator('[data-compact-turn-banner="condition"]')).toHaveCount(0);

  if (kind === "friend") {
    // Acknowledged conditions don't repeat on reconnect. The next round
    // reveals its new rule and keeps the previous persistent card inspectable.
    await next.reload();
    await expect(next.locator('[data-tutorial-draw-add="pals"]:visible')).toBeVisible({ timeout: 12000 });
    await next.locator('[data-tutorial-draw-add="pals"]:visible').click();
    await playMove(next, "draw", next.locator('[data-tutorial-target="confirm-draw"]:visible'));
    const second = await playMove(next, "endTurn", finishButton(next));
    expect(second.game).toMatchObject({ round: 2, conditionId: "coral-disease", persistent: ["sardine-run"] });
    await (await expectCondition(next, 2, "coral-disease")).click();
    const condition = next.locator("[data-v2-condition-control]");
    await expect(condition).toContainText("+1");
    await condition.click();
    const details = next.locator("[data-v2-condition-details]");
    await expect(details).toContainText(cardsById["coral-disease"].text);
    await details.getByRole("button", { name: "Sardine Run!" }).click();
    await expect(details).toContainText(cardsById["sardine-run"].text);
    await expect(details).toContainText("Your discount available");
    await first.bringToFront();
    await first.reload();
    await (await expectCondition(first, 2, "coral-disease")).click();
    await expect(add).toBeVisible({ timeout: 12000 });
    await add.click();
    const draw = await playMove(first, "draw", first.locator('[data-tutorial-target="confirm-draw"]:visible'));
    await next.bringToFront();
    await expect.poll(() => views.get(next).revision, { timeout: 15000 }).toBe(draw.revision);
    await expect(details).toBeVisible();
    await details.getByRole("button", { name: "Close", exact: true }).click();
    await expect(details).toHaveCount(0);
    await expect(condition).toBeFocused();
  }
}

async function openPlay(page, mode) {
  await page.bringToFront();
  await page.getByRole("button", { name: mode, exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
}

test("friends can use a custom deck, resolve an attack while the defender is away, and return to its result", async ({ browser, page, baseURL }) => {
  test.setTimeout(140000);
  const fixture = await friendFixture({ createGame: decks => openingDeal(decks, .25) });
  const second = await browser.newContext({ viewport: page.viewportSize() });
  const { connect, views } = matchSessions(fixture, baseURL);
  try {
    let guest = await second.newPage();
    await Promise.all([connect(page,0,"home"),connect(guest,1)]);
    await openPlay(page, "Casual");
    await page.getByRole("button", { name: "Play a friend", exact: true }).click();
    await expect(page).toHaveURL(/#friends$/);
    await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(0);
    await page.getByRole("button",{ name:"Challenge",exact:true }).click();
    await expect(page.getByRole("heading",{name:"Invitation sent"})).toBeVisible();
    const id = new URL(page.url()).hash.split("/")[1];
    await page.getByRole("link", { name: /← Friends/ }).click();
    await expect(page.getByRole("link", { name: /Invitation sent.*Lagoon/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Challenge", exact: true })).toHaveCount(0);
    await guest.bringToFront();
    await guest.reload();
    await guest.getByRole("link",{name:/Match invitation.*Reef/}).click();
    await guest.getByRole("button",{name:"Accept challenge"}).click();
    await expect(guest.getByRole("heading",{name:"Choose your deck"})).toBeVisible();
    await page.bringToFront();
    await page.getByRole("button", { name: "SeaRealm home", exact: true }).click();
    await page.getByRole("link", { name: /Deck selection/ }).click();
    await page.getByRole("combobox",{name:"Your deck",exact:true}).selectOption("custom-reef");
    await page.getByRole("button",{name:"Ready to play"}).click();
    await expect(page.getByRole("heading",{name:"My Coral Garden"})).toBeVisible();
    await guest.bringToFront();
    await guest.getByRole("combobox",{name:"Your deck",exact:true}).selectOption("blue-water");
    await guest.getByRole("button",{name:"Ready to play"}).click();
    await expectBoard(guest, "friend", views, { toss: true });
    await expectBoard(page, "friend", views, { toss: true });
    await page.locator("[data-simulator-back-control]").click();
    await expect(page).toHaveURL(/#friends$/);
    await page.getByRole("link", { name: /Resume match/ }).click();
    await expectBoard(page, "friend", views);
    await page.reload();
    await expectBoard(page, "friend", views);
    await openFirstRound(page, guest, views);
    await expectNoCheckpoint(page, 0);
    await expectNoCheckpoint(guest, 1);

    const { rows: [peekRow] } = await fixture.db.query("select game from player_matches where id=$1", [id]);
    const survey = peekRow.game;
    Object.assign(survey, { turn: 0, round: 2, phase: "Build", draws: 0 });
    survey.players[0].hand = ["explorer-jordan"];
    survey.players[0].pals = ["recovery", "blue-tang", "fishing", "anemone", "sea-urchin"];
    queueCardEffects(survey, cardsById["explorer-jordan"]);
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2", [JSON.stringify(survey), id]);
    await page.bringToFront();
    const peek = page.locator("[data-online-peek]");
    const explorer = tab => tab.locator('[data-compact-deck-search="choose-explorer-card"]');
    const looked = await playMove(page, "effect", page.getByRole("button", { name: /Main Deck.*5 cards/i }));
    await expect(peek).toBeVisible();
    expect(looked.game.deckPeek).toEqual({ pile: "pals", cardIds: survey.players[0].pals });
    await peek.getByRole("button", { name: /Recovery/i }).click();
    await page.getByRole("dialog", { name: /Recovery/i }).getByRole("button", { name: /Close (card inspector|preview)/i }).click();
    await guest.bringToFront();
    await guest.reload();
    await expectBoard(guest, "friend", views);
    expect(views.get(guest).game.deckPeek).toBeNull();
    await expect(guest.locator("[data-online-peek]")).toHaveCount(0);
    await expect(explorer(guest)).toHaveCount(0);
    await page.bringToFront();
    await playMove(page, "effect", explorer(page).getByRole("button", { name: "Add to Hand Blue Tang" }));
    await expect(peek).toHaveCount(0);

    // Set up a reproducible Build turn. The missing defender has no active
    // page or poll during the placement, card ability or attack.
    await guest.close();
    const { rows: [row] } = await fixture.db.query("select game from player_matches where id=$1", [id]);
    const game = row.game;
    Object.assign(game, { phase: "Build", turn: 0, round: 2, serial: 4, pending: [] });
    const coral = id => ({ id, cardId: "brain-coral-base", health: 10, maxHealth: 10, under: [], entered: 0 });
    Object.assign(game.players[0], { rp: 5, hand: ["emerald-crab"], pals: ["sea-urchin", "blue-tang"] });
    game.players[0].board = [coral("3"), { id: "1", cardId: "spanish-hogfish", host: "3", slot: 0, under: [], entered: 1 }];
    game.players[1].board = [coral("4"), { id: "2", cardId: "blue-crab", host: "4", slot: 1, under: [], entered: 1 }];
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2", [JSON.stringify(game), id]);

    // Use the normal hand preview and the coral's only legal empty slot.
    await page.locator('[data-mobile-hand-dock] button[data-card-id="emerald-crab"]').click();
    await page.getByRole("dialog", { name: "Emerald Crab preview" }).getByRole("button", { name: "Play Card" }).click();
    const reef = page.locator("#simulator-player-reef");
    const built = await playMove(page, "play", reef.getByRole("button", { name: /^Place creature in .* slot on Brain Coral$/i }));
    const crab = built.game.players[0].board.find(entry => entry.cardId === "emerald-crab");
    expect(crab).toMatchObject({ host: "3", slot: 1 });
    expect(built.game.players[0].rp).toBe(4);
    await expect(hand(page)).toHaveCount(0);

    // Scavenge must come from the newly placed instance. The server charges
    // its cost once and offers the draw split, then returns to the same turn.
    await reef.locator('[data-card-id="emerald-crab"]').click();
    const inspector = page.getByRole("dialog", { name: "Emerald Crab", exact: true });
    const ability = await playMove(page, "ability", inspector.getByRole("button", { name: /Scavenge.*ready to use/i }));
    expect(ability.game.players[0].rp).toBe(2);
    expect(ability.game.actions.every(item => item.action.type === "effect" && item.sourceId === crab.id)).toBe(true);
    const addPal = page.locator('[data-tutorial-draw-add="pals"]:visible');
    await addPal.click();
    await addPal.click();
    const resolved = await playMove(page, "effect", page.locator('[data-tutorial-target="confirm-draw"]:visible'));
    expect(resolved.game.players[0]).toMatchObject({ rp: 2, hand: ["sea-urchin", "blue-tang"] });
    expect(resolved.game.actions.some(item => item.action.type === "ability" && item.sourceId === crab.id)).toBe(false);
    await expect.poll(() => hand(page).evaluateAll(cards => cards.map(card => card.dataset.cardId))).toEqual(["sea-urchin", "blue-tang"]);

    const attacker = page.locator('#simulator-player-reef [data-card-id="spanish-hogfish"]');
    const defender = page.locator('#simulator-opponent-reef [data-card-id="blue-crab"]');
    await expect(attacker).toBeVisible({ timeout: 15000 });
    await expect(defender).toBeVisible();
    await expect(defender).not.toHaveAttribute("data-attack-target", "true");
    await attacker.click();
    await page.locator('[data-card-action-proxy][data-card-action-state="ready"]').click();
    await expect(defender).toHaveAttribute("data-attack-target", "true");
    await expect(menu(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(defender).not.toHaveAttribute("data-attack-target", "true");
    await expect(menu(page)).toBeVisible();
    await attacker.click();
    await page.locator('[data-card-action-proxy][data-card-action-state="ready"]').click();
    await defender.click();
    const attacked = await playMove(page, "attack", page.locator("[data-board-faceoff] [data-stop-combat-roll]"));
    const roll = attacked.game.lastRoll;
    expect(roll).toMatchObject({ attackerId: "spanish-hogfish", targetId: "blue-crab", attackerSeat: 0 });
    await page.locator("[data-combat-result-continue]").click();
    await menu(page).click();
    await expect(page.getByLabel("Last attack", { exact: true })).toContainText(cardsById["blue-crab"].name);
    await page.getByRole("button", { name: "Concede match", exact: true }).click();
    await page.getByRole("button", { name: "Confirm concession", exact: true }).click();
    const defeat = page.locator("[data-defeat-presentation]");
    await expect(defeat.getByRole("heading", { name: /^defeat$/i })).toBeVisible();
    await defeat.getByRole("button", { name: /back to friends/i }).click();
    await expect(page).toHaveURL(/#friends$/);
    await expectNoCheckpoint(page, 0);

    guest = await second.newPage();
    await connect(guest, 1);
    await guest.getByRole("link", { name: /Victory.*Reef/ }).click();
    const victory = guest.locator("[data-victory-celebration]");
    await expect(victory.getByRole("heading", { name: /^victory$/i })).toBeVisible();
    expect(views.get(guest).game.lastRoll).toEqual(roll);
    await expect(guest.getByRole("region", { name: "Match rewards" })).toContainText("+20");
    await guest.getByRole("button", { name: "Edit Deck", exact: true }).click();
    await expect(guest).toHaveURL(/#deck\/copy\/blue-water$/);
  } finally { await second.close(); await fixture.db.close(); }
});

test("ranked pairs an offline player, resumes both decks and rates a timeout after both players move", async ({ browser, page, baseURL }) => {
  test.setTimeout(140000);
  const fixture = await friendFixture({ createGame: decks => openingDeal(decks, .75) });
  const guest = await browser.newPage({ viewport: page.viewportSize() });
  const returning = await browser.newPage({ viewport: page.viewportSize() });
  const { connect, saved, views } = matchSessions(fixture, baseURL);
  try {
    // The fixture only connects players 0 and 1 as friends. Player 2 has no friends.
    await connect(page, 0, "home");
    await openPlay(page, "Ranked");
    await page.getByRole("combobox", { name: "Your deck" }).selectOption("custom-reef");
    await page.getByRole("button", { name: "Find opponent", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Finding an opponent" })).toBeVisible();
    await expect(page.locator(".ranked-ticket")).toContainText("My Coral Garden");
    await page.close();

    await connect(guest, 2, "home");
    await openPlay(guest, "Ranked");
    await guest.getByRole("combobox", { name: "Your deck" }).selectOption("blue-water");
    await guest.getByRole("button", { name: "Find opponent", exact: true }).click();
    await expect(guest).toHaveURL(/#friend-match\/[0-9a-f-]+$/);
    const matchId = new URL(guest.url()).hash.split("/")[1];
    await expectBoard(guest, "ranked", views, { toss: true });
    await expect(guest.getByText("My Coral Garden", { exact: true })).toHaveCount(0);

    // A fresh session can find the game without any local checkpoint or invite.
    await returning.bringToFront();
    await connect(returning, 0, "ranked");
    await expect(returning.locator(".ranked-game-deck")).toHaveText("My Coral Garden");
    await returning.getByRole("link", { name: /Open match/ }).click();
    await expect(returning).toHaveURL(guest.url());
    for (const [current, opponent] of [[returning, 2], [guest, 0]]) {
      await expectBoard(current, "ranked", views, { toss: current === returning });
      const match = views.get(current);
      expect(match.names[1 - match.seat]).not.toBe(names[opponent]);
      await expect(shell(current, "ranked").getByText(names[opponent], { exact: true })).toHaveCount(0);
      await expect(current.getByRole("timer")).toContainText(/4[78]h \d+m/);
      await expect(current.getByRole("combobox", { name: "Your deck" })).toHaveCount(0);
      await expect(hand(current)).toHaveCount(8);
    }
    // The live board must choose the starting seat. Both players make a move,
    // then a real draw and End Turn hand control to the opponent.
    await openFirstRound(guest, returning, views);
    await expectNoCheckpoint(guest, 2);
    await expectNoCheckpoint(returning, 0);
    // Advance only this disposable database clock. A normal poll must settle both results.
    const { rows: [expired] } = await fixture.db.query(
      `update player_matches set deadline=now()-interval '1 second' where id=$1 and kind='ranked'
       returning case when active_seat=0 then host_id else guest_id end as loser`, [matchId]);
    for (const [current, index] of [[guest, 2], [returning, 0]]) {
      await current.bringToFront();
      const lost = expired.loser === accounts[index];
      const result = current.locator(lost ? "[data-defeat-presentation]" : "[data-victory-celebration]");
      await expect(result.getByRole("heading", { name: lost ? /^defeat$/i : /^victory$/i })).toBeVisible({ timeout: 15000 });
      await expect(result).toContainText(lost ? /you ran out of time/i : /your opponent ran out of time/i);
      await expect(result).toContainText(lost ? /rating\s*[-−]16/i : /rating\s*\+16/i);
      await expect(current.getByRole("region", { name: "Match rewards" })).toContainText("Dive Pack");
      expect(views.get(current).ratingChange).toBe(lost ? -16 : 16);
      await current.reload();
      await result.getByRole("button", { name: /back to ranked/i }).click();
      await expect(current).toHaveURL(/#ranked$/);
      await expectNoCheckpoint(current, index);
      await current.getByRole("button", { name: "SeaRealm home", exact: true }).click();
      await openPlay(current, "Casual");
      await current.getByRole("button", { name: "Play a friend", exact: true }).click();
      await current.getByRole("link", { name: "Manage friends" }).click();
      await expect(current.getByLabel("Your friend code", { exact: true })).toBeVisible();
      await expect(current.locator(".destination-points")).toHaveText(lost ? "984 rating" : "1016 rating");
      await expect(current.locator(".destination-record dd")).toHaveText([String(fixture.progress.matches.length + 1), lost ? "0" : "1", lost ? "0" : "1"]);
      await expect(current.getByRole("region", { name: "Friend matches" })).toHaveCount(0);
      expect(saved[index].matches.filter(m => m.mode === "online")).toHaveLength(1);
    }
    expect((await fixture.db.query("select rating, wins, losses from player_rankings order by rating")).rows).toEqual([
      { rating: 984, wins: 0, losses: 1 }, { rating: 1016, wins: 1, losses: 0 },
    ]);
  } finally { await returning.close(); await guest.close(); await fixture.db.close(); }
});
