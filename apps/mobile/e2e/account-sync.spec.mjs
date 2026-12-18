import { expect, test } from "@playwright/test";

test("a deck saved on one signed-in device opens in another device's lobby and leaves on sign-out", async ({ page, browser, baseURL }) => {
  const tablet = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const account = { id: "9ea3136d-7834-482b-a4d3-baab8d8cb4b6", email: "reef@example.invalid" };
  const second = { id: "10222222-1999-4111-8999-baa1134cc5dc", email: "grouper@example.invalid" };
  const saves = new Map();
  async function configure(tab) {
    const session = { user: account, offline: false };
    await tab.route("**/app/index.html", async route => route.fulfill({ response: await tab.request.get(new URL("/", baseURL).href) }));
    await tab.route("**/api/players/profile", route => route.fulfill(session.user
      ? { json: { account: session.user, profile: { displayName: "Reef", friendCode: "ABC123ABC123" } } } : { status: 401, json: {} }));
    await tab.route("**/api/players/friends", route => route.fulfill({ json: { friends: [] } }));
    await tab.route("**/api/players/matches", route => route.fulfill({ json: { matches: [] } }));
    await tab.route("**/api/players/signout", route => { session.user = null; return route.fulfill({ json: { ok: true } }); });
    await tab.route("**/api/players/progress", route => {
      if (session.offline) return route.fulfill({ status: 503, json: {} });
      if (!session.user) return route.fulfill({ status: 401, json: {} });
      const id = session.user.id;
      const saved = saves.get(id) ?? { revision: 0, progress: null };
      if (route.request().method() === "POST") {
        expect(route.request().headers()["x-searealm-player"]).toBe(id);
        const data = route.request().postDataJSON();
        if (data.revision !== saved.revision) return route.fulfill({ status: 409, json: { accountId: id, ...saved } });
        saved.progress = data.progress;
        saved.revision++;
        saves.set(id, saved);
      }
      return route.fulfill({ json: { accountId: id, ...saved } });
    });
    return session;
  }
  try {
    const phoneSession = await configure(page);
    const tabletSession = await configure(tablet);
    await page.goto("/app/index.html#decks");
    await page.getByRole("button", { name: /Grow a reef/ }).click();
    await page.getByRole("button", { name: "Keep Coral Garden" }).click();
    await page.getByRole("button", { name: "Create custom deck", exact: true }).click();
    await page.getByRole("textbox", { name: "Deck name" }).fill("Reef on two devices");
    await page.getByRole("button", { name: "Use starter cards" }).click();
    phoneSession.offline = true;
    await page.getByRole("button", { name: "Save deck" }).click();
    await expect(page).toHaveURL(/#lobby$/);
    await page.reload();
    await expect(page.getByRole("option", { name: "Reef on two devices" })).toHaveCount(1);
    phoneSession.offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => saves.get(account.id)?.progress.customDecks.some(deck => deck.name === "Reef on two devices")).toBe(true);
    await tablet.goto(new URL("/app/index.html#lobby", baseURL).href);
    const option = tablet.getByRole("option", { name: "Reef on two devices", exact: true });
    await expect(option).toHaveCount(1);
    await tablet.goto(new URL("/app/index.html#profile", baseURL).href);
    await tablet.getByRole("button", { name: "Sign out" }).click();
    await expect(tablet.getByRole("button", { name: "Send code", exact: true })).toBeVisible();
    await tablet.goto(new URL("/app/index.html#lobby", baseURL).href);
    await expect(tablet.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
    await expect(option).toHaveCount(0);
    tabletSession.user = second;
    await tablet.reload();
    await expect.poll(() => saves.get(second.id)?.progress.customDecks.length).toBe(0);
    await expect(option).toHaveCount(0);
    tabletSession.user = account;
    await tablet.reload();
    await expect(option).toHaveCount(1);
  } finally { await tablet.close(); }
});
