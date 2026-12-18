import { expect, test as base } from "@playwright/test";
import { startedPlayer, completePlayer } from "../test/playerFixtures.mjs";
import { MOBILE_STORAGE_KEY } from "../src/storage.mjs";

const account = { id: "e1ba586a-1762-433c-93c8-fc64d8a65c95", email: "lagoon@example.invalid" };
export const playerStorageKey = `${MOBILE_STORAGE_KEY}.player.${account.id}`;

// Use a fresh simulated account and cloud save per page. Only Playwright
// intercepts these requests, including when the local game bundle runs at /.
export async function mockPlayerProgress(page, accountId, progress = startedPlayer()) {
  const saved = { accountId, revision: 1, progress };
  await page.route("**/api/players/progress", route => {
    const request = route.request();
    if (request.method() === "POST") {
      expect(request.headers()["x-searealm-player"]).toBe(accountId);
      const { revision, progress } = request.postDataJSON();
      if (revision !== saved.revision) return route.fulfill({ status: 409, json: saved });
      saved.revision++;
      saved.progress = progress;
    }
    return route.fulfill({ json: saved });
  });
}

export const mockCompletedDecks = page => mockPlayerProgress(page, account.id, completePlayer());

export const test = base.extend({
  page: async ({ page }, use) => {
    await mockPlayerProgress(page, account.id);
    await page.route("**/api/players/profile", route => route.fulfill({ json: {
      account, profile: { displayName: "Lagoon", friendCode: "ABCD1234EF56" },
    } }));
    await page.route("**/api/players/friends", route => route.fulfill({ json: { friends: [] } }));
    const ranked = { place: null, matchId: null, rating: 1000, wins: 0, losses: 0, queued: false };
    await page.route("**/api/players/matches", route => {
      const request = route.request();
      if (request.method() === "POST") {
        ranked.queued = request.postDataJSON().action === "queue";
        ranked.expiresAt = ranked.queued ? new Date(Date.now() + 7 * 86400000).toISOString() : null;
        ranked.queuedDeck = ranked.queued ? "Coral Garden" : null;
      }
      return route.fulfill({ json: { accountId: account.id, matches: [], ranked } });
    });
    await use(page);
  },
});
export { expect };

export function readPlayerValue(page, key) {
  return page.evaluate(({ storageKey, key }) => {
    const device = JSON.parse(localStorage.getItem(storageKey));
    return JSON.parse(device?.values?.[key] ?? "null");
  }, { storageKey: playerStorageKey, key });
}

export function writePlayerValue(page, key, value) {
  return page.evaluate(({ storageKey, key, value }) => {
    const device = JSON.parse(localStorage.getItem(storageKey));
    device.values[key] = JSON.stringify(value);
    localStorage.setItem(storageKey, JSON.stringify(device));
  }, { storageKey: playerStorageKey, key, value });
}
