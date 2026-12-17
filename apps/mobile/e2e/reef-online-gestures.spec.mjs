import { test, expect } from "@playwright/test";
import { cardsById, friendFixture } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { applyFriendAction, createFriendGame } from "../../../src/lib/friendMatchGame.mjs";
import { matchSessions, startMatch } from "./match-sessions.mjs";

const SLOT_ID = "gesture-clownfish", FLOATING_ID = "gesture-whale";
let syntheticPointerId = 7129;

function opening(decks) {
  let game = createFriendGame(decks, cardsById, () => .25);
  game.conditions = ["clear-water"];
  for (const seat of [0, 1]) {
    const player = game.players[seat], base = "lettuce-coral-base";
    if (!player.hand.includes(base)) {
      const from = player.foundation.indexOf(base);
      const to = player.hand.findIndex(id => cardsById[id].kind === "coral" && id !== base);
      expect(Math.min(from, to)).toBeGreaterThanOrEqual(0);
      [player.hand[to], player.foundation[from]] = [player.foundation[from], player.hand[to]];
    }
    game = applyFriendAction(game, seat, { type: "play", cardId: base }, cardsById);
    game = applyFriendAction(game, seat, { type: "finishSetup" }, cardsById);
  }
  while (game.phase === "Choose") game = applyFriendAction(game, game.turn, { type: "draw", pile: "pals" }, cardsById);
  Object.assign(game, { turn: 0, phase: "Build", draws: 0, pending: [], lastRoll: null });
  // This is an isolated PGlite game. Clients receive the real seat projection:
  // child.host + child.slot become an occupied slot, and ocean cards float.
  const board = game.players[0].board, host = board.find(entry => entry.cardId === "lettuce-coral-base");
  host.position = { x: 30, y: 45 };
  board.push(
    { id: SLOT_ID, cardId: "clownfish", host: host.id, slot: 0, entered: game.round, health: 20, maxHealth: 20 },
    { id: FLOATING_ID, cardId: "blue-whale", position: { x: 82, y: 45 }, entered: game.round, health: 40, maxHealth: 40 },
  );
  return game;
}

async function hitPoint(locator) {
  await expect(locator).toBeVisible();
  return locator.evaluate(element => {
    const rect = element.getBoundingClientRect();
    for (const y of [.5, .3, .7, .15, .85]) for (const x of [.5, .3, .7, .15, .85]) {
      const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
      if (element.contains(document.elementFromPoint(point.x, point.y))) return point;
    }
    throw new Error("The intended drag target has no exposed hit-test point");
  });
}

async function touchDrag(page, browserName, from, to, sendToWater = false) {
  if (browserName === "chromium" && !sendToWater) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...from, id: 1 }] });
      for (let step = 1; step <= 18; step++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{
          x: from.x + (to.x - from.x) * step / 18, y: from.y + (to.y - from.y) * step / 18, id: 1,
        }] });
        await page.waitForTimeout(16);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally { await cdp.detach(); }
    return;
  }
  // Playwright exposes no WebKit native touch-drag command. Exercise React's
  // TOUCH pointer path, with explicit capture routing, instead of a mouse
  // fallback. This is synthetic coverage; it cannot certify WKWebView's native
  // implicit-capture ordering. Chromium above supplies trusted touch coverage.
  await page.evaluate(async ({ from, to, id, sendToWater }) => {
    const start = sendToWater ? document.querySelector('[data-hand-drop-zone="ecosystem"]') : document.elementFromPoint(from.x, from.y);
    if (!start) throw new Error("Missing touch start target");
    const proto = Element.prototype, names = ["setPointerCapture", "releasePointerCapture", "hasPointerCapture"];
    const descriptors = names.map(name => Object.getOwnPropertyDescriptor(proto, name));
    let current = from, capture = null, pending = start;
    function emit(type, target, buttons = 1) {
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true,
        pointerId: id, pointerType: "touch", isPrimary: true, button: 0, buttons,
        clientX: current.x, clientY: current.y, width: 8, height: 8, pressure: buttons ? .5 : 0 }));
    }
    function processCapture() {
      if (capture === pending) return;
      const previous = capture;
      capture = pending;
      if (previous) emit("lostpointercapture", previous);
      if (capture) emit("gotpointercapture", capture);
    }
    // Synthetic pointer IDs are not browser-active, so native setPointerCapture
    // would throw. Virtualize ONLY this test pointer; restore every descriptor.
    Object.defineProperties(proto, {
      setPointerCapture: { configurable: true, value(pointerId) {
        if (pointerId === id) pending = this;
        else return descriptors[0].value.call(this, pointerId);
      } },
      releasePointerCapture: { configurable: true, value(pointerId) {
        if (pointerId === id) { if (pending === this) pending = null; }
        else return descriptors[1].value.call(this, pointerId);
      } },
      hasPointerCapture: { configurable: true, value(pointerId) {
        return pointerId === id ? pending === this : descriptors[2].value.call(this, pointerId);
      } },
    });
    try {
      emit("pointerdown", start);
      for (let step = 1; step <= 18; step++) {
        await new Promise(resolve => requestAnimationFrame(resolve));
        current = { x: from.x + (to.x - from.x) * step / 18, y: from.y + (to.y - from.y) * step / 18 };
        processCapture();
        emit("pointermove", capture ?? document.elementFromPoint(current.x, current.y) ?? start);
      }
      processCapture();
      emit("pointerup", capture ?? start, 0);
      pending = null;
      processCapture();
      await new Promise(resolve => requestAnimationFrame(resolve));
    } finally {
      names.forEach((name, index) => Object.defineProperty(proto, name, descriptors[index]));
    }
  }, { from, to, id: syntheticPointerId++, sendToWater });
}

async function cameras(page) {
  return page.evaluate(() => ["player", "opponent"].map(owner => {
    const element = [...document.querySelectorAll(`#simulator-${owner}-reef [style]`)]
      .find(node => node.style.transform.includes("translate(") && node.style.transform.includes("scale("));
    if (!element) throw new Error(`Missing ${owner} board camera`);
    return element.style.transform;
  }));
}

async function settle(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function checkEmptySlot(page, browserName, board, foundation) {
  const handles = board.locator("[data-slot-drag-handle]");
  const positions = () => handles.evaluateAll(nodes => nodes.map(el => [el.style.left, el.style.top]));
  const index = await handles.evaluateAll(nodes => nodes.findIndex(el => {
    if (!el.hasAttribute("data-empty-slot")) return false;
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }));
  expect(index, "an exposed empty slot on the player's coral").toBeGreaterThanOrEqual(0);
  const handle = handles.nth(index);
  const image = handle.locator(":scope > img");
  const camera = await cameras(page), host = await foundation.boundingBox();
  const siblings = async () => (await positions()).filter((_, i) => i !== index);
  const initialSiblings = await siblings();
  for (const [direction, sendToWater] of [[1, false], [-1, false], [1, true], [-1, true]]) {
    const rect = await image.boundingBox();
    // Start at the center, then return it by dragging the edge of the icon.
    const from = { x: rect.x + rect.width * (direction === 1 ? .5 : .96), y: rect.y + rect.height / 2 };
    expect(await handle.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), from)).toBe(true);
    const dx = direction * 22, dy = direction * -12;
    await touchDrag(page, browserName, from, { x: from.x + dx, y: from.y + dy }, sendToWater);
    await expect.poll(async () => {
      const after = await image.boundingBox();
      return Math.hypot(after.x - rect.x - dx, after.y - rect.y - dy);
    }, { message: "only the touched empty slot follows the finger" }).toBeLessThan(3);
    await settle(page);
    expect(await cameras(page)).toEqual(camera);
    expect(await foundation.boundingBox()).toEqual(host);
    expect(await siblings()).toEqual(initialSiblings);
  }
}

test("online card and divider touch gestures retain their owner without panning the boards or submitting moves", async ({ page, baseURL, browserName }, info) => {
  test.setTimeout(120000);
  test.skip(!["chromium", "webkit"].includes(browserName), "This regression requires the Chromium or WebKit touch driver");
  const origin = new URL(baseURL);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(origin.hostname);
  info.annotations.push({ type: "touch-driver", description: browserName === "chromium" ? "Trusted CDP touch" : "Synthetic WebKit touch pointers; native iPhone capture still requires device coverage" });
  const fixture = await friendFixture({ createGame: opening }), errors = [], moves = [];
  try {
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      return ["http:", "https:"].includes(url.protocol) && url.origin !== origin.origin
        ? route.abort("blockedbyclient") : route.fallback();
    });
    page.on("pageerror", error => errors.push(error.message));
    await page.emulateMedia({ reducedMotion: "reduce" });
    const screen = await startMatch(fixture), matchId = screen.split("/")[1];
    const { connect, views } = matchSessions(fixture, baseURL);
    await connect(page, 0, screen);
    await page.locator("[data-compact-condition-continue]").tap();
    await expect(page.locator(".seapals-compact-turn-guard")).toHaveCount(0, { timeout: 20000 });
    await expect(page.locator("[data-living-reef-scene]")).toHaveAttribute("data-reef-status", "ready", { timeout: 20000 });
    const board = page.locator("#simulator-player-reef");
    const foundation = board.locator('[data-card-instance-id^="foundation:"]').first();
    const slot = board.locator(`[data-card-instance-id="${SLOT_ID}"]`);
    const floating = board.locator(`[data-card-instance-id="${FLOATING_ID}"]`);
    for (const card of [foundation, slot, floating]) await expect(card).toHaveCount(1);
    // Fit also marks the viewport touched, preventing normal first-load
    // auto-fitting from hiding an accidental pan during card movement.
    await page.getByRole("button", { name: "Fit your ecosystem to view", exact: true }).tap();
    await page.getByRole("button", { name: "Fit opponent ecosystem to view", exact: true }).tap();
    await settle(page);
    const revision = views.get(page).revision;
    const { rows: [initial] } = await fixture.db.query("select game,revision from player_matches where id=$1", [matchId]);
    page.on("request", request => {
      if (request.method() === "POST" && request.url().includes("/api/players/matches")) moves.push(request.postDataJSON());
    });
    await checkEmptySlot(page, browserName, board, foundation);
    for (const [name, card, dx, dy] of [["foundation", foundation, -26, 20], ["slot", slot, 28, -18], ["floating", floating, -26, 20]]) {
      const before = await card.boundingBox(), camera = await cameras(page), from = await hitPoint(card);
      await touchDrag(page, browserName, from, { x: from.x + dx, y: from.y + dy });
      await expect.poll(async () => {
        const after = await card.boundingBox();
        return Math.hypot(after.x - before.x, after.y - before.y);
      }, { message: `${name} must move, rather than the board behind it` }).toBeGreaterThan(12);
      await settle(page);
      expect(await cameras(page), `${name} drag must leave both camera transforms unchanged`).toEqual(camera);
      await page.screenshot({ path: info.outputPath(`online-${name}-drag.png`) });
    }
    const layout = async () => Promise.all([
      foundation.evaluate(el => { const node = el.closest("[data-coral]"); return [node.style.left, node.style.top]; }),
      slot.evaluate(el => { const node = el.closest("[data-slot-drag-handle]"); return [node.style.left, node.style.top]; }),
      floating.evaluate(el => el.style.transform),
    ]);
    const beforeLayout = await layout();
    const divider = page.getByRole("separator", { name: "Resize rival and player reef views" });
    const split = Number(await divider.getAttribute("aria-valuenow")), from = await hitPoint(divider);
    await touchDrag(page, browserName, from, { x: from.x + 20, y: from.y - 50 });
    await expect.poll(async () => Number(await divider.getAttribute("aria-valuenow"))).toBeLessThan(split - 3);
    await settle(page);
    // Divider resizing deliberately refits both cameras; card coordinates
    // must remain unchanged. Card drags above require strictly stable cameras.
    expect(await layout()).toEqual(beforeLayout);
    await page.screenshot({ path: info.outputPath("online-divider-drag.png") });
    expect(moves).toEqual([]);
    expect(views.get(page).revision).toBe(revision);
    const { rows: [after] } = await fixture.db.query("select game,revision from player_matches where id=$1", [matchId]);
    expect(after).toEqual(initial);
    expect(errors).toEqual([]);
  } finally { await fixture.db.close(); }
});
