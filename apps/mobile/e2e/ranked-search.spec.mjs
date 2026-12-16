import { expect, test } from "./signed-in-player.mjs";

test("a single search survives leaving, closing and returning until explicitly cancelled", async ({ page }) => {
  const writes = [];
  await page.route("**/api/players/matches", route => {
    if (route.request().method() === "POST") writes.push(route.request().postDataJSON());
    return route.fallback();
  });
  await page.goto("/#ranked");
  const find = page.getByRole("button", { name: "Find opponent" });
  await expect(find).toBeVisible();
  expect(writes).toEqual([]);
  await expect(page.getByRole("combobox", { name: "Your deck" })).toHaveValue("coral-garden");
  await find.click();
  const cancel = page.getByRole("button", { name: "Cancel search" });
  await expect(cancel).toBeVisible();
  await page.getByRole("navigation").getByRole("button", { name: "Home" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Ranked", exact: true }).click();
  await page.getByRole("button", { name: "View search" }).click();
  await expect(page.getByRole("status")).toContainText("Coral Garden");
  expect(writes).toEqual([{ action: "queue", deckId: "coral-garden", ticketId: expect.stringMatching(/^[0-9a-f-]{36}$/i) }]);
  await cancel.click();
  await expect(find).toBeVisible();
  expect(writes[1]).toEqual({ action: "cancelQueue" });
});

test("a retry after losing a response uses the same search ticket", async ({ page }) => {
  const writes = [];
  await page.route("**/api/players/matches", route => {
    if (route.request().method() === "POST") {
      writes.push(route.request().postDataJSON());
      if (writes.length === 1) return route.abort();
    }
    return route.fallback();
  });
  await page.goto("/#ranked");
  const find = page.getByRole("button", { name: "Find opponent" });
  await find.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await find.click();
  await expect(page.getByRole("button", { name: "Cancel search" })).toBeVisible();
  expect(writes[0]).toEqual(writes[1]);
});

test("the next three matches put your most urgent turn first and cap new searches", async ({ page }) => {
  await page.route("**/api/players/matches", route => {
    const accountId = route.request().headers()["x-searealm-player"];
    const matches = ["Blue Tang", "Sunfish", "Blacktip"].map((name, i) => ({
      kind:"ranked", status:"playing", seat:0, turn:i === 0 ? 1 : 0, names:["Manta Ray", name],
      id:`00000000-0000-4000-b000-00000000000${i}`, deadline:new Date(Date.now() + (4 - i) * 3600000).toISOString(),
    }));
    return route.fulfill({json:{accountId, ranked:{rating:1000,wins:0,losses:0,queued:false}, matches}});
  });
  await page.goto("/#home");
  await expect(page.locator(".home-turns")).toHaveText("2");
  await page.getByRole("button", { name: /^Ranked/i }).click();
  await page.getByRole("button", { name: "View matches" }).click();
  await expect(page.locator(".ranked-game strong")).toHaveText(["Blacktip","Sunfish","Blue Tang"]);
  await expect(page.getByRole("button", { name: "Find opponent" })).toHaveCount(0);
  await expect(page.getByText(/Finish one to start another/)).toBeVisible();
});

test("a missing profile and an unavailable queue never launch a CPU match", async ({ page }) => {
  let profile = false;
  await page.route("**/api/players/matches", route => {
    const request = route.request();
    if (request.method() === "GET" || request.postDataJSON().action === "cancelQueue") return route.fallback();
    return route.fulfill(profile ? { status: 503, json: {} } :
      { status: 409, json: { error: "Choose a player name in Profile before joining Ranked." } });
  });
  await page.goto("/#ranked");
  await page.getByRole("button", { name: "Find opponent" }).click();
  await page.getByRole("link", { name: "Go to Profile" }).click();
  await expect(page).toHaveURL(/#profile$/);
  profile = true;
  await page.goto("/#ranked");
  await page.getByRole("button", { name: "Find opponent" }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t reach Ranked");
  await expect(page.getByRole("button", { name: "Find opponent" })).toBeEnabled();
  await expect(page).toHaveURL(/#ranked$/);
  await expect(page.locator(".seapals-game-shell")).toHaveCount(0);
});
