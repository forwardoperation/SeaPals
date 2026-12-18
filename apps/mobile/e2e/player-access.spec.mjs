import { expect, test } from "@playwright/test";

const account = { id: "00ce4591-d593-4c18-9809-28dd18ebaee9", email: "lagoon@example.invalid" };
async function fixture(page, { returning = false, status = 401, newsletter = "submitted" } = {}) {
  const state = { status, requests: [], progress: null };
  await page.route("**/api/players/**", async route => {
    const request = route.request();
    const endpoint = new URL(request.url()).pathname.split("/").at(-1);
    if (endpoint === "access") {
      const body = request.postDataJSON();
      state.requests.push(body);
      if (body.action === "verify") {
        if (body.code !== "00112233") return route.fulfill({ status: 400, json: { error: "That code is invalid or expired." } });
        state.status = returning ? 200 : 403;
      }
      if (body.action === "approve") {
        expect(state.status).toBe(403);
        expect(body.email).toBe(account.email);
        expect(body.adultAttested).toBe(true);
        state.status = 200;
        return route.fulfill({ json: { ok: true, newsletterStatus: body.marketingOptIn ? newsletter : "not_requested" } });
      }
      if (body.action === "cancel") state.status = 401;
      return route.fulfill({ json: { ok: true } });
    }
    if (state.status !== 200) {
      return route.fulfill({ status: state.status, json: state.status === 403 ? { email: account.email } : {} });
    }
    if (endpoint === "progress") {
      if (request.method() === "POST") state.progress = request.postDataJSON().progress;
      return route.fulfill({ json: { accountId: account.id, revision: state.progress ? 1 : 0, progress: state.progress } });
    }
    if (endpoint === "profile") return route.fulfill({ json: { account, profile: null } });
    if (endpoint === "matches") return route.fulfill({ json: { matches: [] } });
    return route.abort();
  });
  return state;
}

async function chooseDeck(page) {
  await page.getByRole("button", { name: /Grow a reef/ }).click();
  await page.getByRole("button", { name: "Keep Coral Garden" }).click();
}

async function sendCode(page) {
  await page.getByLabel("Email address").fill(account.email);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Sign-in code")).toHaveAttribute("autocomplete", "one-time-code");
}
async function verify(page, code = "00112233") {
  await page.getByLabel("Sign-in code").fill(code);
  await page.getByRole("button", { name: "Verify code" }).click();
}

test("all routes require a session and preserve the destination through email and newsletter confirmation", async ({ page }, info) => {
  const state = await fixture(page);
  await page.goto("/#shop");
  const game = page.getByRole("navigation", { name: "Main navigation" });
  await expect(game).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Welcome to SeaRealm" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("welcome.png") });
  await page.getByLabel("Email address").fill(account.email);
  await page.getByRole("button", { name: "Send code" }).click();
  expect(state.requests).toHaveLength(0);
  await sendCode(page);
  expect(state.requests[0]).toEqual({ action: "send", email: account.email, adultAttested: true });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await verify(page, "123456");
  await expect(page.getByRole("alert")).toContainText("expired");
  await expect(game).toHaveCount(0);
  await verify(page);
  await expect(page.getByRole("heading", { name: "Finish your account" })).toBeVisible();
  await expect(game).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create account only" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("approval.png") });
  await page.getByRole("button", { name: /join the newsletter/ }).click();
  await chooseDeck(page);
  await expect(game).toBeVisible();
  await expect(page.getByRole("heading", { name: "Shop", exact: true })).toBeVisible();
  expect(state.requests.at(-1).marketingOptIn).toBe(true);
  expect(page.context().pages()).toHaveLength(1);
  state.status = 401;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("button", { name: "Send code" })).toBeVisible();
  await expect(game).toHaveCount(0);
});

test("pending users must approve after relaunch and can decline all marketing", async ({ page }) => {
  const state = await fixture(page, { status: 403 });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#profile");
  await page.getByRole("button", { name: "Create account only" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  expect(state.requests).toHaveLength(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account only" }).click();
  await chooseDeck(page);
  await expect(page.getByLabel("Player name")).toBeVisible();
  expect(state.requests).toEqual([{ action: "approve", email: account.email, adultAttested: true, marketingOptIn: false }]);
});

test("returning players sign in without submitting a newsletter choice", async ({ page }) => {
  const state = await fixture(page, { returning: true });
  await page.goto("/");
  await sendCode(page);
  await verify(page);
  await chooseDeck(page);
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  expect(state.requests.map(request => request.action)).toEqual(["send", "verify"]);
});

test("an unavailable account service never opens guest play or adopts the old save", async ({ page }) => {
  const state = await fixture(page, { status: 503, newsletter: "failed" });
  await page.goto("/#lesson/first-reef");
  await expect(page.getByText(/couldn’t check your account/)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("searealm.guest-transfer.v1"))).toBeNull();
  await page.goto("/#decks");
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  state.status = 401;
  await page.getByRole("button", { name: "Try again" }).click();
  await sendCode(page);
  await verify(page);
  await page.getByRole("button", { name: /join the newsletter/ }).click();
  await chooseDeck(page);
  await expect(page.getByText(/Newsletter signup didn’t go through/)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
});

test("sign-in keeps its artwork and controls when the ocean film cannot play", async ({ page, browserName }) => {
  await fixture(page);
  if (browserName === "webkit") {
    // WebKit can load media outside Playwright's network routing. Simulate
    // iOS rejecting autoplay so the test exercises the play() rejection.
    await page.addInitScript(() => {
      HTMLVideoElement.prototype.play = function () {
        this.dataset.blocked = "true";
        return Promise.reject(new DOMException("Autoplay disabled", "NotAllowedError"));
      };
    });
  } else {
    await page.route("**/ocean-sunset-*.mp4*", route => route.abort());
  }
  await page.goto("/");
  const movie = page.locator(".access-scene video");
  await expect(movie).toHaveCount(1);
  if (browserName === "webkit") {
    await expect(movie).toHaveAttribute("data-blocked", "true");
  } else {
    await expect.poll(() => movie.evaluate(video => Boolean(video.error))).toBe(true);
  }
  await expect(movie).toHaveAttribute("data-playing", "false");
  await expect(movie).toHaveCSS("opacity", "0");
  await expect.poll(() => page.locator(".access-scene img").evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole("textbox")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(movie).toHaveCount(0);
});
