import { expect, test } from "@playwright/test";
import { accounts, cardsById, friendFixture, names } from "../../../src/app/api/players/matches/tests/fixture.mjs";
import { queueCardEffects } from "../../../src/lib/friendMatchEffects.mjs";

test("friends can use a custom deck, resolve an attack while the defender is away, and return to its result", async ({ browser, page, baseURL }) => {
  test.setTimeout(90000);
  const fixture = await friendFixture();
  const second = await browser.newContext({ viewport: page.viewportSize() });
  const saved = [structuredClone(fixture.progress), { ...structuredClone(fixture.progress), customDecks: [] }];
  const revisions = [1,1];
  async function connect(tab, seat) {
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
    await tab.route("**/api/players/friends", route => route.fulfill({ json:{ friends:[
      {id:fixture.friendship,name:names[1-seat],status:"friend"},
    ] } }));
    await tab.route("**/api/players/matches*", async route => {
      const input = route.request();
      const result = await fixture.handler(actor)(new Request(input.url(), {
        method:input.method(),headers:input.headers(),body:input.postData(),
      }));
      await route.fulfill({ status:result.status,json:await result.json() });
    });
    await tab.goto(new URL("/app/index.html#profile",baseURL).href);
  }

  try {
    let guest = await second.newPage();
    await Promise.all([connect(page,0),connect(guest,1)]);
    await page.bringToFront();
    await page.getByRole("button",{ name:"Challenge",exact:true }).click();
    await expect(page.getByRole("heading",{name:"Invitation sent"})).toBeVisible();
    const id = new URL(page.url()).hash.split("/")[1];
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
    const hand = page.getByRole("region",{name:"Your hand",exact:true});
    await expect(guest.getByRole("region",{name:"Your hand",exact:true}).getByRole("button")).toHaveCount(8);
    await page.bringToFront();
    await expect(hand.getByRole("button")).toHaveCount(8);
    await page.getByRole("button", { name: "SeaRealm home", exact: true }).click();
    await page.getByRole("link", { name: /Resume match/ }).click();
    await expect(hand.getByRole("button")).toHaveCount(8);
    await page.reload();
    await expect(hand.getByRole("button")).toHaveCount(8);

    const { rows: [peekRow] } = await fixture.db.query("select game from player_matches where id=$1", [id]);
    const survey = peekRow.game;
    Object.assign(survey, { turn: 0, round: 2, phase: "Build" });
    survey.players[0].hand = ["explorer-jordan"];
    survey.players[0].pals = ["recovery", "blue-tang", "fishing", "anemone", "sea-urchin"];
    queueCardEffects(survey, cardsById["explorer-jordan"]);
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2", [JSON.stringify(survey), id]);
    await page.getByRole("button", { name: "Look at Pals" }).click();
    const peek = page.getByRole("region", { name: "Your deck preview" });
    await expect(peek.getByRole("button")).toHaveCount(5);
    await peek.getByRole("button", { name: "Recovery", exact: true }).click();
    await page.getByRole("dialog", { name: "Recovery preview" }).getByRole("button", { name: "Close" }).click();
    await guest.bringToFront();
    await guest.reload();
    await expect(guest.getByRole("region", { name: "Your hand" })).toBeVisible();
    await expect(guest.getByRole("region", { name: "Your deck preview" })).toHaveCount(0);
    await expect(guest.getByRole("button", { name: "Reveal Blue Tang" })).toHaveCount(0);
    await page.bringToFront();
    await page.getByRole("button", { name: "Reveal Blue Tang" }).click();
    await expect(peek).toHaveCount(0);

    // Advance this disposable match to a reproducible combat position. The
    // missing defender has no active page or poll when the attacker rolls.
    await guest.close();
    const {rows:[row]} = await fixture.db.query("select game from player_matches where id=$1",[id]);
    const game = row.game;
    Object.assign(game,{phase:"Attack",turn:0,round:2,serial:2});
    game.players[0].board = [{id:"1",cardId:"spanish-hogfish",under:[],entered:1}];
    game.players[1].board = [{id:"2",cardId:"blue-crab",under:[],entered:1}];
    await fixture.db.query("update player_matches set game=$1,revision=revision+1 where id=$2",[JSON.stringify(game),id]);
    const attacker = page.getByRole("region",{name:"Your ecosystem"}).getByRole("button",{name:"Spanish Hogfish"});
    const defender = page.getByRole("region",{name:"Opponent ecosystem"}).getByRole("button",{name:"Blue Crab"});
    await expect(attacker).toHaveAccessibleDescription(/Actions available/);
    await expect(attacker.locator(".friend-action-marker")).toBeVisible();
    await expect(defender).toHaveAccessibleDescription(/Preview only/);
    await expect(defender.locator(".friend-action-marker")).toHaveCount(0);
    await attacker.click();
    await page.getByRole("dialog",{name:"Spanish Hogfish preview"}).getByRole("button",{name:/Blue Crab/i}).first().click();
    const outcome = page.getByRole("region",{name:"Last attack"});
    await expect(outcome).toContainText(cardsById["blue-crab"].name);
    const text = await outcome.textContent();
    await page.getByRole("button",{name:"Concede match",exact:true}).click();
    await page.getByRole("button",{name:"Confirm concession",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Defeat",exact:true})).toBeVisible();

    guest = await second.newPage();
    await connect(guest,1);
    await guest.getByRole("link",{name:/Victory.*Reef/}).click();
    await expect(guest.getByRole("heading",{name:"Victory",exact:true})).toBeVisible();
    await expect(guest.getByRole("region",{name:"Last attack"})).toHaveText(text);
    await expect(guest.getByRole("region",{name:"Match rewards"})).toContainText("+20");
    await guest.getByRole("button",{name:"Edit Deck",exact:true}).click();
    await expect(guest).toHaveURL(/#deck\/copy\/blue-water$/);
  } finally { await second.close(); await fixture.db.close(); }
});
