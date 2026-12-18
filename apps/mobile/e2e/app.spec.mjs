import { mockCompletedDecks, expect, playerStorageKey, readPlayerValue, test, writePlayerValue } from "./signed-in-player.mjs";

const readCheckpoint = page => readPlayerValue(page, "seapals.simulator-v2.resume.v1");
const readCollection = page => readPlayerValue(page, "searealm.collection.v1");

function unexpectedRequest(url) {
  const { hostname, pathname } = new URL(url);
  return hostname !== "127.0.0.1"
    || (pathname.startsWith("/api/") && !/^\/api\/players\/(progress|profile|friends|matches)$/.test(pathname));
}

async function swipeDeck(page, browserName, stage, direction) {
  await stage.scrollIntoViewIfNeeded();
  const bounds = await stage.boundingBox();
  const y = Math.round(bounds.y + bounds.height / 2);
  const left = Math.round(bounds.x + bounds.width * 0.3);
  const right = Math.round(bounds.x + bounds.width * 0.7);
  const [fromX, toX] = direction === "left" ? [right, left] : [left, right];
  if (browserName === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: fromX, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: toX, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  } else {
    await page.mouse.move(fromX, y);
    await page.mouse.down();
    await page.mouse.move(toX, y, { steps: 8 });
    await page.mouse.up();
  }
}

test.beforeEach(async ({ context }) => {
  // The bundle and simulated player endpoints are the only permitted requests.
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "127.0.0.1") return route.abort();
    return route.continue();
  });
});

test("Card Dex opens offline field notes and filters missing cards", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Card Dex", exact: true }).click();
  const discover = page.getByRole("button", { name: /^Inspect French Angelfish,/ });
  await discover.click();
  const notes = page.getByRole("region", { name: "Field notes" });
  await expect(notes).toContainText("Pomacanthus paru");
  await notes.getByText("Habitat and diet").click();
  await expect(notes.getByText(/Shallow western Atlantic/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("field-notes.png") });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(discover).toBeVisible();
  const cards = page.locator(".collection-card");
  const progress = page.getByRole("progressbar", { name: "Collection progress" });
  const { total, owned } = await progress.evaluate(node => ({ total: node.max, owned: node.value }));
  await expect(cards).toHaveCount(total);
  await page.getByRole("button", { name: "Owned", exact: true }).click();
  await expect(cards).toHaveCount(owned);
  await page.getByRole("button", { name: "Missing" }).click();
  await expect(cards).toHaveCount(total - owned);
  expect(await cards.evaluateAll(nodes => nodes.every(node => node.getAttribute("aria-label").endsWith(", 0 owned")))).toBe(true);
  await page.getByRole("searchbox", { name: "Find a card" }).fill("zzzxq");
  await page.getByRole("button", { name: "Show all cards" }).click();
  await expect(cards).toHaveCount(total);
});

test("Full-screen ocean loads without horizontal scrolling on narrow phones", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  for (const route of ["home", "collection", "decks", "deck/new", "shop", "profile", "learn", "settings", "menu", "inbox", "rules", "collect", "lobby", "casual", "ranked", "friends"]) {
    await page.goto("/#" + route);
    const view = page.locator(`[data-page="${route.split("/")[0]}"]`);
    await expect(view).toBeVisible();
    await expect.poll(() => page.locator(".menu-ocean img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), route).toBeLessThanOrEqual(0);
  }
});

test("Home features the first reef lesson, then remembers the player’s mode", async ({ page }, testInfo) => {
  await page.goto("/");
  const modes = page.getByRole("group", { name: "Game mode" });
  const welcome = page.getByRole("heading", { level: 1, name: /welcome to searealm trading card game/i });
  await expect(welcome).toBeInViewport();
  const logo = welcome.getByRole("img");
  await expect.poll(() => logo.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  const { width, height } = page.viewportSize();
  const bounds = await logo.boundingBox();
  expect(Math.abs(bounds.x + bounds.width / 2 - width / 2)).toBeLessThan(2);
  expect(bounds.y + bounds.height).toBeLessThan(height * (width < height ? .30 : .16));
  if (width < height) expect(bounds.width).toBeGreaterThan(width * .6);
  await expect(page.locator(".app-header img")).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Cards and decks" })).toHaveCount(0);
  const dock = page.getByRole("navigation", { name: "Main navigation" });
  const home = page.getByRole("button", { name: "SeaRealm home", exact: true });
  await expect(modes.getByRole("button", { name: "Learn" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Build Your First Reef/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start lesson", exact: true })).toBeInViewport();
  await modes.getByRole("button", { name: "Casual" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play a friend" })).toBeVisible();
  await page.getByRole("button", { name: "Play computer" }).click();
  await expect(page).toHaveURL(/#lobby$/);
  await expect(welcome).toHaveCount(0);
  await home.click();
  await page.reload();
  await expect(modes.getByRole("button", { name: "Casual" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Jump into a match" })).toHaveCount(0);
  const dockNames = ["Home", "Decks", "Card Dex", "Shop", "Profile"];
  await expect(dock.getByRole("button")).toHaveText(dockNames);
  await expect(modes.getByRole("button")).toHaveText(["Ranked", "Casual", "Learn"]);
  await expect(page.locator('img[src*="green-sea-turtle" i], img[alt*="green sea turtle" i]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  for (const [label, action] of [["Ranked", "Play"], ["Casual", "Play"], ["Learn", "Start lesson"]]) {
    const mode = modes.getByRole("button", { name: label, exact: true });
    await mode.click();
    await expect(mode).toHaveAttribute("aria-pressed", "true");
    await expect(modes.locator('[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.getByRole("button", { name: action, exact: true })).toBeVisible();
    await expect(page.locator(".home-screen main img, .home-balances, .home-tile")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Play a friend" })).toHaveCount(0);
    await expect(page.locator(".menu-ocean img")).toBeVisible();
  }
  await modes.getByRole("button", { name: "Ranked" }).click();
  await page.screenshot({ path: testInfo.outputPath("home.png"), fullPage: true });

  await dock.getByRole("button", { name: "Shop", exact: true }).click();
  await page.getByRole("link", { name: /Collect.*1 pack ready/ }).click();
  await expect(page).toHaveURL(/#collect$/);
  await expect(page.getByRole("button", { name: /Open a pack/ })).toBeVisible();
  await expect(dock.getByRole("button", { name: "Shop" })).toHaveAttribute("aria-current", "page");
  await home.click();
  for (const label of ["Profile", "Menu", "Inbox", "Shop"]) {
    if (label === "Menu" || label === "Inbox") {
      await dock.getByRole("button", { name: "Profile", exact: true }).click();
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      if (label === "Inbox") await page.getByRole("link", { name: label, exact: true }).click();
    } else await dock.getByRole("button", { name: label, exact: true }).click();
    await expect(page.getByRole("heading", { name: label, exact: true })).toBeVisible();
    await expect(dock.getByRole("button")).toHaveText(dockNames);
    await home.click();
  }
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/#ranked$/);
  await expect(page.getByRole("button", { name: "Find opponent" })).toBeVisible();
});

test("one muted ocean loop follows menu navigation, orientation and motion preferences", async ({ page }, info) => {
  const { width, height } = page.viewportSize();
  const movie = page.locator(".menu-ocean video");
  const menus = page.getByRole("navigation", { name: "Main navigation" });
  const first = width < height ? "portrait" : "landscape";
  const rotated = width < height ? "landscape" : "portrait";
  const sources = new Set();
  page.on("request", request => {
    if (request.url().includes("ocean-sunset-")) sources.add(request.url());
  });
  await page.goto("/");
  await expect(movie).toHaveAttribute("src", new RegExp("ocean-sunset-" + first));
  await expect(movie).toHaveJSProperty("muted", true);
  await expect(movie).toHaveJSProperty("loop", true);
  await expect(movie).toHaveJSProperty("playsInline", true);
  // Some test WebKit installations lack an H.264 decoder.
  if (await movie.evaluate(video => !!video.canPlayType('video/mp4; codecs="avc1.640028"'))) {
    await expect(movie).toHaveAttribute("data-playing", "true", { timeout: 10000 });
    await expect(movie).toHaveCSS("opacity", "1");
    await expect(page.locator(".ocean-shoal")).toBeHidden();
    await page.screenshot({ path: info.outputPath("ocean-home.png") });
    // The same centered shot fills the viewport throughout both animal passes.
    expect(await movie.evaluate(video => video.duration)).toBeCloseTo(30, 1);
    for (const time of [6.67, 19.92]) {
      await movie.evaluate(async (video, time) => {
        video.pause();
        await new Promise(resolve => {
          video.addEventListener("seeked", resolve, { once: true });
          video.currentTime = time;
        });
      }, time);
      await expect(movie).toHaveCSS("object-fit", "cover");
      expect(await movie.boundingBox()).toMatchObject({ x: 0, y: 0, width, height });
      await expect(page.locator(".home-modes")).toBeInViewport();
      if (width < height) {
        const top = (await page.locator(".home-modes").boundingBox()).y;
        expect(top).toBeGreaterThan(height * .665);
      }
    }
    await movie.evaluate(video => video.play());
  }
  const original = await movie.elementHandle();
  await menus.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();
  expect(await movie.evaluate((node, prior) => node === prior, original)).toBe(true);
  expect([...sources].every(url => url.includes("ocean-sunset-" + first))).toBe(true);
  await page.setViewportSize({ width: height, height: width });
  await expect(movie).toHaveAttribute("src", new RegExp("ocean-sunset-" + rotated));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(movie).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(movie).toHaveCount(1);
  await menus.getByRole("button", { name: "Decks", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "Reduce motion" }).check();
  await expect(movie).toHaveCount(0);
  await expect(page.locator(".menu-ocean img")).toBeVisible();
});

test("menus share the film still, honor reduced motion and leave the match board clear", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const mediaRequests = [];
  page.on("request", (request) => {
    if (request.resourceType() === "media") mediaRequests.push(request.url());
  });
  await page.goto("/#lobby");
  const ocean = page.locator(".menu-ocean");
  const image = ocean.locator("img");
  async function expectHabitat() {
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute("src", /ocean-still-.*\.webp/);
    await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator("video")).toHaveCount(0);
  }
  await expect(ocean).toHaveAttribute("aria-hidden", "true");
  await expectHabitat();

  await page.getByRole("button", { name: "Choose opponent", exact: true }).click();
  await expectHabitat();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expectHabitat();
  await page.getByRole("checkbox", { name: "Reduce motion" }).check();
  await expectHabitat();
  await expect(ocean.locator(".ocean-shoal")).toHaveCount(0);
  await page.getByRole("button", { name: "SeaRealm home" }).click();
  await page.getByRole("button", { name: "Casual", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Play computer" }).click();
  await page.getByRole("button", { name: "Match setup", exact: true }).click();
  const shell = page.locator(".seapals-game-shell");
  const setup = page.getByRole("dialog", { name: "Custom match" });
  await expect(setup).toBeVisible();
  await expect(shell).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(setup).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(setup).toHaveCSS("background-image", "none");
  await expect(shell.locator(":scope > :visible")).toHaveCount(1);
  await expectHabitat();
  expect(mediaRequests).toEqual([]);
  await page.getByRole("button", { name: "Start Match", exact: true }).click();
  await expect(ocean).toHaveCount(0);

  await page.getByRole("button", { name: /^Flip the opening coin/ }).click();
  await page.getByRole("button", { name: "Begin Setup", exact: true }).click();
  const gameMenu = shell.locator("[data-simulator-menu-control] > summary");
  await gameMenu.click();
  await page.getByRole("button", { name: "Start New Game", exact: true }).click();
  await expect(setup).toBeVisible();
  await expectHabitat();
  await expect(gameMenu).toBeHidden();
  await setup.getByRole("button", { name: /Back to game/ }).click();
  await expect(ocean).toHaveCount(0);
  await expect(gameMenu).toBeVisible();
});

test("the first lesson completion opens its own pack and leaves the welcome pack available", async ({ page }) => {
  // Isolate the app's handoff at the same completion boundary used by the
  // simulator victory screen. The simulator suite exercises its win criteria.
  await page.route(/\/assets\/SimulatorV2Experience-[^/]+\.js$/, route => route.fulfill({
    contentType: "application/javascript",
    body: `export default function Lesson({ initialLessonId, appRuntime }) {
      window.finishLesson = () => {
        // The real simulator persists the lesson before handing off its pack.
        appRuntime.storage.setItem("seapals-simulator-v2-lessons-v2", JSON.stringify({
          version: 4, completedLessonIds: [initialLessonId],
        }));
        appRuntime.onLessonComplete(initialLessonId);
      };
      window.canOpenLessonPack = () => appRuntime.hasLessonPack(initialLessonId);
      window.openLessonPack = () => appRuntime.onOpenLessonPack(initialLessonId);
      return null;
    }`,
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Start lesson", exact: true }).click();
  await expect(page).toHaveURL(/#lesson\/first-reef$/);
  await page.waitForFunction(() => typeof window.finishLesson === "function");
  await page.evaluate(() => { window.finishLesson(); window.finishLesson(); });
  await expect.poll(() => page.evaluate(() => window.canOpenLessonPack())).toBe(true);
  await page.evaluate(() => window.openLessonPack());
  const reveal = page.getByRole("dialog", { name: "Your Dive Pack" });
  await expect(reveal).toBeVisible();
  await expect(reveal.getByRole("button", { name: /^Inspect / })).toHaveCount(9);
  const first = reveal.getByRole("button", { name: /^Inspect / }).first();
  const name = (await first.getAttribute("aria-label")).slice("Inspect ".length);
  await first.click();
  await expect(page.getByRole("dialog", { name, exact: true }).getByRole("img", { name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Open a pack · 1" })).toBeVisible();
  const { packs } = await readCollection(page);
  expect(Object.keys(packs).sort()).toEqual(["lesson:first-reef", "welcome"]);
  expect(packs["lesson:first-reef"].cardIds).toHaveLength(9);
  expect(packs.welcome.cardIds).toBeFalsy();
});

test("deck picker, pack opening, card inspection and settings survive a reload", async ({ page }, testInfo) => {
  const errors = [];
  const networkRequests = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => networkRequests.push(request.url()));
  await page.goto("/#lobby");
  await expect(page.getByRole("heading", { name: "Coral Garden", exact: true })).toBeVisible();
  const box = page.locator('img[src="/deck-boxes/coral-garden.webp"]').first();
  await expect.poll(() => box.evaluate((image) => image.complete && image.naturalWidth > 0)).toBe(true);
  const choose = page.getByRole("button", { name: "Choose opponent", exact: true });
  await expect(choose).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Play match", exact: true })).toHaveCount(0);
  // A fixed tab bar can cover a button that still lies inside the viewport.
  expect(await choose.evaluate((button) => {
    const { left, width, top, bottom } = button.getBoundingClientRect();
    return [top + 3, bottom - 3].every((y) => button.contains(document.elementFromPoint(left + width / 2, y)));
  })).toBe(true);
  await expect(page.getByText(/green sea turtle/i)).toHaveCount(0);
  await expect(page.locator('img[src*="green-sea-turtle" i], img[alt*="green sea turtle" i]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("deck-picker.png"), fullPage: true });
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await page.getByRole("button", { name: "Shop", exact: true }).click();
  await page.getByRole("link", { name: /^Collect/ }).click();
  await page.getByRole("button", { name: "Open a pack" }).click();
  await expect(page.getByRole("dialog", { name: "Your Dive Pack" })).toBeVisible();
  await expect(page.locator(".pack-reveal-cards img")).toHaveCount(9);
  const reveal = page.getByRole("dialog", { name: "Your Dive Pack" });
  const firstCard = reveal.getByRole("button", { name: /^Inspect / }).first();
  const name = (await firstCard.getAttribute("aria-label")).slice("Inspect ".length);
  await firstCard.click();
  const cardPreview = page.getByRole("dialog", { name, exact: true });
  await expect(cardPreview.getByRole("img", { name })).toBeVisible();
  await cardPreview.getByRole("button", { name: "Close", exact: true }).click();
  await expect(reveal).toBeVisible();
  const pack = await readCollection(page);
  expect(pack.packs.welcome.cardIds).toHaveLength(9);
  await page.screenshot({ path: testInfo.outputPath("pack.png") });
  await page.getByRole("button", { name: "Keep exploring" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Open a pack" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "View your latest pack" })).toBeVisible();
  const restored = await readCollection(page);
  expect(restored).toEqual(pack);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Card Dex", exact: true }).click();
  await page.getByRole("searchbox", { name: "Find a card" }).fill("French Angelfish");
  await page.getByRole("button", { name: /Inspect French Angelfish/i }).click();
  await expect(page.getByRole("dialog", { name: "French Angelfish", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("checkbox", { name: "Reduce motion" }).check();
  await page.getByRole("combobox", { name: "Reading speed" }).selectOption("instant");
  // Preferences writes are asynchronous on both iOS and WebKit with Web Locks.
  await expect.poll(async () => (await readPlayerValue(page, "searealm.settings.v1"))?.textSpeed).toBe("instant");
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Reduce motion" })).toBeChecked();
  await expect(page.getByRole("combobox", { name: "Reading speed" })).toHaveValue("instant");
  expect(errors).toEqual([]);
  expect(networkRequests.filter(unexpectedRequest)).toEqual([]);
  expect(await page.locator("img").evaluateAll((images) => images.every((img) => img.complete && img.naturalWidth > 0))).toBe(true);
});

test("a failed pack save retries the same draw and reveals it only after it is saved", async ({ page }) => {
  await page.goto("/#collect");
  const openButton = page.getByRole("button", { name: "Open a pack · 1" });
  await expect(page.locator(".discovery-imprint small")).toHaveText("9 digital cards");
  await expect(page.locator(".discovery-pack")).toBeVisible();
  await expect(openButton).toBeVisible();
  await expect.poll(() => readCollection(page)).not.toBeNull();
  const original = await readCollection(page);
  await page.goto("/#collection");
  await page.getByRole("button", { name: "Owned", exact: true }).click();
  const collectionCards = page.locator(".collection-card");
  await expect(collectionCards).toHaveCount(Object.keys(original.cards).length);
  const originalCards = await collectionCards.allTextContents();
  await page.goto("/#collect");
  await page.evaluate(storageKey => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === storageKey) {
        const candidate = JSON.parse(JSON.parse(value).values["searealm.collection.v1"]);
        if (candidate.packs.welcome.cardIds) {
          window.firstPackSave ??= candidate;
          throw new DOMException("Test storage is full", "QuotaExceededError");
        }
      }
      return setItem.call(this, key, value);
    };
    window.restorePackSaving = () => { Storage.prototype.setItem = setItem; };
  }, playerStorageKey);
  await openButton.click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("Your pack hasn’t saved yet");
  await expect(page.getByRole("button", { name: "Saving pack…" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "View your latest pack" })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto("/#collection");
  await expect(collectionCards).toHaveText(originalCards);
  expect(await readCollection(page)).toEqual(original);
  await page.goto("/#collect");

  const attempted = await page.evaluate(() => {
    window.restorePackSaving();
    return window.firstPackSave;
  });
  await alert.getByRole("button", { name: "Retry saving" }).click();
  const reveal = page.getByRole("dialog", { name: "Your Dive Pack" });
  await expect(reveal).toBeVisible();
  await expect(alert).toHaveCount(0);
  expect(await readCollection(page)).toEqual(attempted);
  const expectedCards = { ...original.cards };
  for (const id of attempted.packs.welcome.cardIds) expectedCards[id] = (expectedCards[id] ?? 0) + 1;
  expect(attempted.cards).toEqual(expectedCards);
  expect(new Set(attempted.packs.welcome.cardIds).size).toBe(9);
  const names = await reveal.locator(".pack-reveal-cards strong").allTextContents();
  expect(names).toHaveLength(9);

  await page.reload();
  await page.getByRole("button", { name: "View your latest pack" }).click();
  await expect(reveal.locator(".pack-reveal-cards strong")).toHaveText(names);
  expect(await readCollection(page)).toEqual(attempted);
  await reveal.getByRole("button", { name: "Keep exploring" }).click();
  await expect(openButton).toHaveCount(0);
});

test("match setup and guided lessons only use the player services", async ({ page }, testInfo) => {
  const errors = [];
  const apiCalls = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => { if (unexpectedRequest(request.url())) apiCalls.push(request.url()); });
  await page.goto("/#lobby");
  await page.getByRole("button", { name: "Match setup", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Custom match" })).toBeVisible();
  await expect(page.getByText("Completed matches contribute anonymous game statistics.")).toHaveCount(0);
  await page.getByRole("button", { name: "Start Match", exact: true }).click();
  await expect(page.locator(".seapals-game-shell")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("match.png") });
  const dock = page.getByRole("navigation", { name: "Main navigation" });
  await expect(dock).toBeInViewport();
  await dock.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("link", { name: "Guided lessons" }).click();
  const lesson = page.getByRole("button", { name: /first reef/i });
  await lesson.click();
  await page.getByRole("button", { name: "Return to the lesson list" }).click();
  await lesson.click();
  await page.getByRole("button", { name: "Start Lesson", exact: true }).click();
  await expect(page.locator(".seapals-embedded-lesson")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("lesson.png") });
  expect(errors).toEqual([]);
  expect(apiCalls).toEqual([]);
});

function readBarPercentages(profile) {
  return profile.locator(".profile-track").evaluateAll((tracks) => tracks.map((track) =>
    100 * track.firstElementChild.getBoundingClientRect().width / track.getBoundingClientRect().width
  ));
}

test("swiping shows the website's performance profile for both players and preserves each choice", async ({ page, browserName }, testInfo) => {
  await mockCompletedDecks(page);
  if (page.viewportSize().width < 500) await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/#lobby");
  const stage = page.locator(".deck-stage");
  const title = page.getByRole("heading", { level: 1 });
  const profile = page.locator('dl[aria-label="Performance profile"]');
  const scores = profile.locator("dd");
  const coralGardenScores = ["18%", "36%", "41%", "39%", "35%"];
  const dropOffScores = ["33%", "40%", "35%", "35%", "36%"];
  const darknessShroudScores = ["31%", "29%", "21%", "34%", "33%"];
  const previous = page.getByRole("button", { name: "Previous deck", exact: true });
  const next = page.getByRole("button", { name: "Next deck", exact: true });
  const chooseOpponent = page.getByRole("button", { name: "Choose opponent", exact: true });
  const play = page.getByRole("button", { name: "Play match", exact: true });

  await expect(page.getByText("Choose your deck", { exact: true })).toBeVisible();
  await expect(title).toHaveText("Coral Garden");
  await expect(profile.locator("dt")).toHaveText(["Offense", "Defense", "Economy", "Consistency", "Tempo"]);
  await expect(profile.locator("dd .sr-only")).toHaveText(coralGardenScores);
  await expect(scores).toHaveText(coralGardenScores);
  await previous.click();
  await expect(title).toHaveText("Disruption");
  await next.click();
  await expect(title).toHaveText("Coral Garden");

  await swipeDeck(page, browserName, stage, "left");
  await expect(title).toHaveText("Drop Off");
  await expect(scores).toHaveText(dropOffScores);
  await expect(stage.locator('img[src="/deck-boxes/blue-water.webp"]')).toBeVisible();
  await expect(play).toHaveCount(0);

  await chooseOpponent.click();
  await expect(page.getByText("Choose opponent’s deck", { exact: true })).toBeVisible();
  await expect(title).toHaveText("Drop Off");
  await expect(scores).toHaveText(dropOffScores);
  await swipeDeck(page, browserName, stage, "right");
  await expect(title).toHaveText("Coral Garden");
  await expect(scores).toHaveText(coralGardenScores);
  await next.click();
  await stage.press("ArrowRight");
  await expect(title).toHaveText("Darkness Shroud");
  await expect(scores).toHaveText(darknessShroudScores);
  await expect.poll(async () => (await readBarPercentages(profile)).map((fill) => `${Math.round(fill)}%`)).toEqual(darknessShroudScores);
  await expect(play).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("opponent.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(title).toHaveText("Drop Off");
  await expect(play).toHaveCount(0);
  await chooseOpponent.click();
  await page.reload();
  await expect(page.getByText("Choose opponent’s deck", { exact: true })).toBeVisible();
  await expect(title).toHaveText("Darkness Shroud");
  await expect(scores).toHaveText(darknessShroudScores);
  expect(await readCheckpoint(page)).toBeNull();
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(async () => {
    const action = await play.boundingBox();
    const dock = await page.getByRole("navigation").boundingBox();
    return action.y + action.height <= dock.y;
  }).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("rating bars persist and reverse direction from their current widths", async ({ page }) => {
  await mockCompletedDecks(page);
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
  await page.goto("/#lobby");
  const profile = page.locator(".deck-profile");
  const score = profile.locator("dd").first();
  const readOffense = async () => (await readBarPercentages(profile))[0];
  await expect(score).toHaveText("18%");
  const original = await profile.evaluateHandle((list) => [
    list, ...list.querySelectorAll("dt, dd, .profile-track, .profile-track > *"),
  ]);

  await page.getByRole("button", { name: "Previous deck" }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Disruption", exact: true })).toBeVisible();
  await page.clock.runFor(96);
  const rising = await readOffense();
  expect(rising).toBeGreaterThan(18);
  expect(rising).toBeLessThan(48);
  await expect(score).toMatchAriaSnapshot(`
    - definition: 48%
  `);

  await page.getByRole("button", { name: "Next deck" }).dispatchEvent("click");
  await expect(page.getByRole("heading", { name: "Coral Garden", exact: true })).toBeVisible();
  expect(await readOffense()).toEqual(rising);
  await page.clock.runFor(96);
  const falling = await readOffense();
  expect(falling).toBeLessThan(rising);
  expect(falling).toBeGreaterThan(18);
  await page.clock.runFor(600);
  expect(await readOffense()).toBeCloseTo(18, 1);

  await page.getByRole("button", { name: "Choose opponent", exact: true }).dispatchEvent("click");
  await expect(page.getByText("Choose opponent’s deck", { exact: true })).toBeVisible();
  await page.clock.runFor(600);
  expect(await readOffense()).toBeCloseTo(33, 1);
  expect(await profile.evaluate((list, nodes) => nodes.every((node) => list.contains(node)), original)).toBe(true);
  await original.dispose();

  // With the clock still paused, a reduced-motion deck change must settle before the next frame.
  await page.getByRole("button", { name: "Settings", exact: true }).dispatchEvent("click");
  await page.getByRole("checkbox", { name: "Reduce motion" }).dispatchEvent("click");
  await page.getByRole("button", { name: "SeaRealm home" }).dispatchEvent("click");
  await page.getByRole("button", { name: "Casual", exact: true }).dispatchEvent("click");
  await page.getByRole("button", { name: "Play", exact: true }).dispatchEvent("click");
  await page.getByRole("button", { name: "Play computer" }).dispatchEvent("click");
  await expect(score).toHaveText("18%");
  await page.getByRole("button", { name: "Previous deck" }).dispatchEvent("click");
  await expect(score).toHaveText("48%");
  expect(await readOffense()).toBeCloseTo(48, 1);
});

test("Play match uses both chosen decks and protects a saved match until replacement", async ({ page }) => {
  await mockCompletedDecks(page);
  await page.goto("/#lobby");
  const tabs = page.getByRole("navigation");
  await tabs.getByRole("button", { name: "Decks", exact: true }).click();
  await page.getByRole("button", { name: "Use Drop Off", exact: true }).click();
  await expect(page).toHaveURL(/#lobby$/);
  const title = page.getByRole("heading", { level: 1 });
  const next = page.getByRole("button", { name: "Next deck", exact: true });
  const chooseOpponent = page.getByRole("button", { name: "Choose opponent", exact: true });
  const play = page.getByRole("button", { name: "Play match", exact: true });
  await expect(title).toHaveText("Drop Off");
  await chooseOpponent.click();
  await next.click();
  await expect(title).toHaveText("Darkness Shroud");
  await play.click();
  const coin = page.getByRole("button", { name: /^Flip the opening coin/ });
  const begin = page.getByRole("button", { name: "Begin Setup", exact: true });
  await coin.click();
  await begin.click();
  await expect.poll(async () => (await readCheckpoint(page))?.state).toMatchObject({
    selectedDeckId: "blue-water", selectedOpponentDeckId: "darkness-shroud",
  });
  const checkpoint = await readCheckpoint(page);

  await page.goto("/#lobby");
  await page.getByRole("button", { name: "Match setup", exact: true }).click();
  await expect(page.getByRole("button", { name: "Replace saved match" })).toBeVisible();
  await page.getByRole("button", { name: /Back to lobby$/ }).click();
  await expect(page).toHaveURL(/#lobby$/);
  await next.click();
  await expect(title).toHaveText("Darkness Shroud");
  await chooseOpponent.click();
  await next.click();
  await expect(title).toHaveText("Open Ocean");
  expect(await readCheckpoint(page)).toEqual(checkpoint);
  await play.click();
  const confirm = page.getByRole("dialog", { name: "Replace saved match?" });
  await expect(confirm).toContainText("Drop Off");
  await expect(confirm).toContainText("Darkness Shroud");
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  expect(await readCheckpoint(page)).toEqual(checkpoint);

  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Resume match", exact: true }).click();
  const game = page.locator(".seapals-game-shell");
  const previousGame = page.getByRole("dialog", { name: "Resume your previous game?" });
  await expect(game).toBeVisible();
  await expect(previousGame).toHaveCount(0);
  await expect(coin).toHaveCount(0);
  await page.reload();
  await expect(game).toBeVisible();
  await expect(previousGame).toHaveCount(0);
  await expect(coin).toHaveCount(0);
  const restored = await readCheckpoint(page);
  expect(restored.state).toMatchObject({
    selectedDeckId: "blue-water",
    selectedOpponentDeckId: "darkness-shroud",
    startingPlayer: checkpoint.state.startingPlayer,
    foundationDeck: checkpoint.state.foundationDeck,
    palsDeck: checkpoint.state.palsDeck,
  });

  await page.goto("/#lobby");
  await chooseOpponent.click();
  await expect(title).toHaveText("Open Ocean");
  await play.click();
  await confirm.getByRole("button", { name: "Replace and play" }).click();
  await coin.click();
  await begin.click();
  await expect.poll(async () => (await readCheckpoint(page))?.state).toMatchObject({
    selectedDeckId: "darkness-shroud", selectedOpponentDeckId: "open-ocean-hunt",
  });
});

test("completed lesson checkpoints recover exactly one earned pack", async ({ page }) => {
  await page.goto("/#lobby");
  await expect(page.getByRole("button", { name: "Choose opponent", exact: true })).toBeVisible();
  // A saved completion with an interrupted reward write must recover on boot.
  // This fixture is confined to the disposable test browser's app storage.
  await expect.poll(() => readCollection(page)).not.toBeNull();
  await writePlayerValue(page, "seapals-simulator-v2-lessons-v2", { version: 4, completedLessonIds: ["first-reef", "not-a-lesson"] });
  await page.goto("/#collect");
  await page.reload();
  await expect(page.getByRole("button", { name: "Open a pack · 2", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Open a pack · 2", exact: true })).toBeVisible();
  await expect.poll(async () => Object.keys((await readCollection(page)).packs).sort()).toEqual(["lesson:first-reef", "welcome"]);
});
