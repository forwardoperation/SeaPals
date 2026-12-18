import { test, expect } from "@playwright/test";
import { accounts, cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame, projectFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { matchSessions, playMove, startMatch } from "./match-sessions.mjs";

const CARD = "reef-shark", TARGET = "arrival-defender";

function opening(decks) {
  let game = createFriendGame(decks, cardsById, () => .25);
  game.conditions = ["clear-water"];
  for (const seat of [0, 1]) {
    const base = game.players[seat].hand.find(id => cardsById[id]?.kind === "coral" && id.endsWith("-base"));
    expect(base).toBeTruthy();
    game = applyFriendAction(game, seat, { type: "play", cardId: base }, cardsById);
    game = applyFriendAction(game, seat, { type: "finishSetup" }, cardsById);
  }
  while (game.phase === "Choose") game = applyFriendAction(game, game.turn, { type: "draw", pile: "pals" }, cardsById);
  Object.assign(game, { turn: 0, phase: "Build", draws: 0, pending: [], lastRoll: null });
  // Seed only the starting board. The shark play below must still validate
  // against the engine's offered actions and create its real pending attack.
  for (const seat of [0, 1]) {
    game.players[seat].board = [{ id: `arrival-host-${seat}`, cardId: "pillar-coral-base", entered: game.round, health: 40, maxHealth: 40, under: [] }];
    game.players[seat].rp = 8;
  }
  game.players[0].hand = [CARD];
  game.players[1].board.push({ id: TARGET, cardId: "clownfish", host: "arrival-host-1", slot: 0, entered: game.round, health: 20, maxHealth: 20 });
  return game;
}

async function openFixture(page, baseURL, seat = 0, reducedMotion = false) {
  const origin = new URL(baseURL);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(origin.hostname);
  const fixture = await friendFixture({ createGame: opening });
  try {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return ["http:", "https:"].includes(url.protocol) && url.origin !== origin.origin
        ? route.abort("blockedbyclient") : route.fallback();
    });
    const errors = [], moves = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/players/matches")) moves.push(request.postDataJSON());
    });
    await page.emulateMedia({ reducedMotion: reducedMotion ? "reduce" : "no-preference" });
    const screen = await startMatch(fixture), id = screen.split("/")[1];
    const { connect, views } = matchSessions(fixture, baseURL);
    await connect(page, seat, screen);
    await page.locator("[data-compact-condition-continue]").click();
    await expect(page.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 20000 });
    const scene = page.locator("[data-living-reef-scene]"), board = page.locator("#seapals-game-interface");
    await expect(scene).toHaveAttribute("data-reef-status", "ready", { timeout: 30000 });
    await expect(board).toBeVisible();
    await expect(scene).not.toHaveAttribute("data-entry-active", "true");
    const read = async () => (await fixture.db.query("select game,revision from player_matches where id=$1", [id])).rows[0];
    return { fixture, id, scene, board, read, views, errors, moves };
  } catch (error) { await fixture.db.close(); throw error; }
}

async function observeEntry(page) {
  await page.evaluate(() => {
    const scene = document.querySelector("[data-living-reef-scene]");
    const history = window.__arrivalHistory = { changes: [], overlaps: [], frames: 0 };
    const controls = '[data-attack-target="true"], [data-board-faceoff], .online-decision-layer, [data-compact-deck-search]';
    const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden" && getComputedStyle(element).display !== "none";
    let running = true;
    function sample() {
      const active = scene.getAttribute("data-entry-active") === "true", time = performance.now();
      if (history.changes.at(-1)?.active !== active) history.changes.push({ active, time });
      if (active) {
        history.frames++;
        const exposed = [...document.querySelectorAll(controls)].filter(visible);
        if (exposed.length) history.overlaps.push({ time, exposed: exposed.map(el => el.getAttribute("data-card-id") || el.className) });
      }
    }
    const observer = new MutationObserver(sample);
    observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    function frame() { if (running) { sample(); requestAnimationFrame(frame); } }
    requestAnimationFrame(frame);
    window.__stopArrivalObserver = () => { running = false; observer.disconnect(); };
    sample();
  });
}

async function playOwnShark(page) {
  const card = page.locator(`[data-mobile-hand-dock] button[data-card-id="${CARD}"]`);
  await expect(card).toBeEnabled();
  await card.click();
  await page.getByRole("dialog", { name: `${cardsById[CARD].name} preview`, exact: true })
    .getByRole("button", { name: "Play Card", exact: true }).click();
  const slot = page.locator('#simulator-player-reef [data-slot-drag-handle][data-hand-drop-valid="true"] button').first();
  return playMove(page, "play", slot);
}

async function commitOpponentShark(context) {
  const { game, revision } = await context.read();
  const offered = projectFriendGame(game, 0, cardsById).actions.find(item => item.action.type === "play" && item.action.cardId === CARD);
  expect(offered, "The engine must offer the shark play").toBeTruthy();
  const response = await context.fixture.handler(accounts[0])(new Request("https://match.example/api/players/matches", {
    method: "POST", headers: { Origin: "https://match.example", "X-SeaRealm-Player": accounts[0] },
    body: JSON.stringify({ action: "move", id: context.id, revision, move: offered.action }),
  }));
  const payload = await response.json();
  expect(response.status, payload.error).toBe(200);
  return payload.match;
}

async function expectEntrance(page, context, info, name) {
  await expect(context.scene).toHaveAttribute("data-entry-active", "true", { timeout: 20000 });
  await expect(page.getByRole("button", { name: "Skip entrance", exact: true })).toBeVisible();
  await expect(page.locator('[data-attack-target="true"]:visible')).toHaveCount(0);
  await expect(page.locator("[data-board-faceoff]:visible")).toHaveCount(0);
  await expect(page.locator(".online-decision-layer:visible")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath(`${name}-entrance.png`) });
}

async function assertTimeline(page, info, expectedStarts) {
  const history = await page.evaluate(() => window.__arrivalHistory);
  expect(history.changes.filter(item => item.active)).toHaveLength(expectedStarts);
  expect(history.overlaps, "On-play controls must never appear over the entrance").toEqual([]);
  if (expectedStarts) expect(history.frames).toBeGreaterThan(0);
  await info.attach("entry-presentation-timeline", { body: JSON.stringify(history, null, 2), contentType: "application/json" });
}

test("a real online on-play attack waits for its entrance, and Skip releases the same pending attack once", async ({ page, baseURL }, info) => {
  test.setTimeout(120000);
  const context = await openFixture(page, baseURL);
  try {
    await observeEntry(page);
    const committed = await playOwnShark(page);
    const authoritative = await context.read();
    expect(authoritative.game.pending.length).toBeGreaterThan(0);
    expect(committed.game.actions.some(item => item.action.type === "effect" && item.attackDice)).toBe(true);
    await expectEntrance(page, context, info, "player");
    expect(context.moves).toHaveLength(1);
    await page.getByRole("button", { name: "Skip entrance", exact: true }).click();
    await expect(context.scene).not.toHaveAttribute("data-entry-active", "true");
    const target = page.locator(`#simulator-opponent-reef [data-card-instance-id="${TARGET}"]`);
    await expect(target).toHaveAttribute("data-attack-target", "true");
    await expect(target).toBeVisible();
    await expect(context.board).not.toHaveAttribute("inert", "");
    await page.screenshot({ path: info.outputPath("player-on-play-target.png") });
    await target.click();
    await expect(page.locator("[data-board-faceoff]")).toBeVisible();
    await expect(page.locator("[data-board-faceoff] [data-stop-combat-roll]")).toBeEnabled();
    // Choosing a target opens the existing dice UI; only rolling commits an
    // effect. Skip is presentation-only and must neither roll nor replay play.
    expect(context.moves).toHaveLength(1);
    expect(context.moves[0].move).toMatchObject({ type: "play", cardId: CARD });
    expect(await context.read()).toEqual(authoritative);
    await assertTimeline(page, info, 1);
    expect(context.errors).toEqual([]);
    await page.screenshot({ path: info.outputPath("player-on-play-dice.png") });
  } finally {
    await page.evaluate(() => window.__stopArrivalObserver?.()).catch(() => {});
    await context.fixture.db.close();
  }
});

test("an opponent on-play arrival finishes naturally and restores the board without exposing their choices", async ({ page, baseURL }, info) => {
  test.setTimeout(120000);
  const context = await openFixture(page, baseURL, 1);
  try {
    await observeEntry(page);
    const committed = await commitOpponentShark(context);
    const authoritative = await context.read();
    expect(authoritative.game.pending.length).toBeGreaterThan(0);
    await expectEntrance(page, context, info, "opponent");
    await expect(context.scene).not.toHaveAttribute("data-entry-active", "true", { timeout: 25000 });
    await expect(page.getByRole("button", { name: "Skip entrance", exact: true })).toHaveCount(0);
    await expect(context.board).toBeVisible();
    await expect(context.board).not.toHaveAttribute("inert", "");
    await expect(page.locator(".online-presence")).toBeVisible();
    await expect(page.locator('[data-attack-target="true"]')).toHaveCount(0);
    await expect(page.locator(".online-decision-layer")).toHaveCount(0);
    await expect.poll(() => context.views.get(page).revision).toBe(committed.revision);
    expect(context.views.get(page).game.players[0]).not.toHaveProperty("hand");
    expect(context.moves).toEqual([]);
    expect(await context.read()).toEqual(authoritative);
    await assertTimeline(page, info, 1);
    expect(context.errors).toEqual([]);
    await page.screenshot({ path: info.outputPath("opponent-board-restored.png") });
  } finally {
    await page.evaluate(() => window.__stopArrivalObserver?.()).catch(() => {});
    await context.fixture.db.close();
  }
});

test("reduced motion presents the pending on-play attack without an entrance wait", async ({ page, baseURL }, info) => {
  test.setTimeout(90000);
  const context = await openFixture(page, baseURL, 0, true);
  try {
    await observeEntry(page);
    await playOwnShark(page);
    const target = page.locator(`#simulator-opponent-reef [data-card-instance-id="${TARGET}"]`);
    await expect(target).toHaveAttribute("data-attack-target", "true");
    await expect(target).toBeVisible();
    await expect(context.scene).not.toHaveAttribute("data-entry-active", "true");
    await expect(page.getByRole("button", { name: "Skip entrance", exact: true })).toHaveCount(0);
    expect(context.moves).toHaveLength(1);
    await assertTimeline(page, info, 0);
    expect(context.errors).toEqual([]);
    await page.screenshot({ path: info.outputPath("reduced-motion-on-play.png") });
  } finally {
    await page.evaluate(() => window.__stopArrivalObserver?.()).catch(() => {});
    await context.fixture.db.close();
  }
});
