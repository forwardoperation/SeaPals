import { expect } from "@playwright/test";
import { accounts, names } from "../../../src/app/api/players/matches/tests/fixture.mjs";

export async function startMatch(fixture, hostDeck = "coral-garden", guestDeck = "coral-garden") {
  async function submit(seat, body) {
    const response = await fixture.handler(accounts[seat])(new Request("https://match.example/api/players/matches", {
      method: "POST", headers: { Origin: "https://match.example", "X-SeaRealm-Player": accounts[seat] },
      body: JSON.stringify(body),
    }));
    const data = await response.json();
    expect(response.status, data.error).toBe(200);
    return data;
  }
  const { id } = await submit(0, { action: "invite", friendship: fixture.friendship });
  const { match } = await submit(1, { action: "accept", id, revision: 0 });
  const locked = await submit(0, { action: "deck", id, deckId: hostDeck, revision: match.revision });
  await submit(1, { action: "deck", id, deckId: guestDeck, revision: locked.match.revision });
  return `friend-match/${id}`;
}

export function matchSessions(fixture, baseURL) {
  const saved = accounts.map((_, index) => index === 0 ? structuredClone(fixture.progress) : { ...structuredClone(fixture.progress), customDecks: [] });
  const revisions = accounts.map(() => 1);
  const views = new WeakMap();
  async function connect(tab, seat, screen = "profile") {
    tab.setDefaultTimeout(15000);
    const actor = accounts[seat];
    await tab.route("**/app/index.html", async route =>
      route.fulfill({ response: await tab.request.get(new URL("/",baseURL).href) }));
    await tab.route("**/api/players/profile", route => route.fulfill({ json:{
      account:{ id:actor,email:`player${seat}@example.invalid` }, profile:{displayName:names[seat],friendCode:"AABBCCDDEEFF"},
    } }));
    await tab.route("**/api/players/progress", route => {
      if (route.request().method() === "POST") { saved[seat] = route.request().postDataJSON().progress; revisions[seat]++; }
      return route.fulfill({ json:{ accountId:actor,revision:revisions[seat],progress:saved[seat] } });
    });
    await tab.route("**/api/players/friends", route => route.fulfill({ json:{ friends:seat === 2 ? [] : [
      {id:fixture.friendship,name:names[1-seat],status:"friend"},
    ] } }));
    await tab.route("**/api/players/matches*", async route => {
      const input = route.request();
      const result = await fixture.handler(actor)(new Request(input.url(), {
        method:input.method(),headers:input.headers(),body:input.postData(),
      }));
      const json = await result.json();
      const previous = views.get(tab);
      if (json.match && (json.match.id !== previous?.id || json.match.revision >= previous.revision)) {
        views.set(tab, json.match);
      }
      await route.fulfill({ status: result.status, json });
    });
    await tab.goto(new URL(`/app/index.html#${screen}`,baseURL).href);
  }
  return { connect, saved, views };
}

// Assert that the actual simulator control sent exactly the requested move and
// the server committed it. A purely local animation must never pass this test.
export async function playMove(tab, type, control, setupCount) {
  const [response] = await Promise.all([
    tab.waitForResponse(result => {
      const request = result.request();
      if (!result.url().includes("/api/players/matches") || request.method() !== "POST") return false;
      const body = request.postDataJSON();
      return body.action === "move" && body.move?.type === type;
    }),
    control.click(),
  ]);
  const payload = await response.json();
  expect(response.status(), payload.error).toBe(200);
  const command = response.request().postDataJSON();
  if (setupCount == null) {
    expect(payload.match.revision).toBe(command.revision + 1);
  } else {
    // A hidden placement by the other seat can advance the shared revision.
    expect(command.setupCount).toBe(setupCount);
    expect(payload.match.revision).toBeGreaterThan(command.revision);
  }
  return payload.match;
}
