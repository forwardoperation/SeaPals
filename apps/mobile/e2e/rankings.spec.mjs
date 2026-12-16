import { expect, test } from "./signed-in-player.mjs";

const leaderboard = Array.from({ length: 12 }, (_, i) => ({
  alias: "Moonlit Tang " + (i+1), rating: 1060 - i * 7, place: i+1, wins: 16-i, losses: i+2, self: i === 7,
}));
const profile = {
  leaderboard,
  player: { ...leaderboard[7], recent: ["W","W","L","W","L","L","W","W","L","L"],
    bestWinStreak: 4, currentStreak: {result:"W",count:2},
    outcomes: { normal: {wins:8,losses:7}, concede: {wins:0,losses:1}, timeout: {wins:1,losses:1} },
    decks:[{id:"coral-garden",name:"Coral Garden",wins:8,losses:8}] },
};
const overall = { games:30,normalWins:25,concessions:3,timeouts:2,unansweredStarts:4,
  roundGames:28,averageRounds:7.2,firstGames:28,firstWinRate:57.1,secondWinRate:42.9 };
const stats = { scope:"ranked",available:true,ready:true,minimumGames:5,minimumPlayers:3,overall,
  decks:[{ id:"blue-water",name:"Blue Water",wins:12,losses:8,appearances:20,games:19,winRate:60 }],
  matchups:[{deckId:"blue-water",deckName:"Blue Water",opponentDeckId:"coral-garden",opponentDeckName:"Coral Garden",games:10,wins:7,losses:3,winRate:70}],
};
test("Rankings opens next to Play, pins your row, and separates personal and Ranked totals", async ({page})=>{
  await page.route("**/api/players/rankings", route => route.fulfill({json:profile}));
  await page.route("**/api/simulator/multiplayer", route => route.fulfill({json:stats}));
  await page.goto("/#home");
  const button = name => page.getByRole("button",{name,exact:true});
  await button("Casual").click();
  await expect(button("Rankings")).toHaveCount(0);
  await page.goto("/#rankings");
  await page.getByRole("link",{name:"Home",exact:true}).click();
  await expect(button("Ranked")).toHaveAttribute("aria-pressed","true");
  await button("Ranked").click();
  await expect(button("Play")).toBeInViewport();
  await expect(button("Rankings")).toBeInViewport();
  await button("Rankings").click();
  await expect(page).toHaveURL(/#rankings$/);
  await expect(page.locator(".standings-self")).toContainText("Moonlit Tang 8");
  await expect(page.locator(".standings-table tbody tr")).toHaveCount(6);
  await button("All 12 players").click();
  await expect(page.locator(".standings-table tbody tr")).toHaveCount(12);
  await button("Show top five").click();
  await expect(page.locator(".standings-totals")).toContainText("7.2");
  await expect(page.locator(".standings-pair")).toContainText("70%");
  await expect(page.locator(".standings-stats")).not.toContainText("Casual");
  await button("My stats").click();
  await expect(page.locator(".standings-form li")).toHaveCount(10);
  await expect(page.locator(".standings-stats")).toContainText("2 wins");
  await expect(page.locator(".standings-deck")).toContainText("50%");
  await expect(page.locator(".standings-deck img")).toHaveJSProperty("complete",true,{timeout:10000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.getByRole("link",{name:"Home",exact:true}).click();
  await expect(button("Ranked")).toHaveAttribute("aria-pressed","true");
});

test("Rankings rejects old mixed totals, permits retry and explains small samples", async ({page})=>{
  let initial = true;
  await page.route("**/api/players/rankings", route=>route.fulfill({json:{leaderboard:[],player:{place:null,wins:0,losses:0}}}));
  await page.route("**/api/simulator/multiplayer", route=>route.fulfill({json:initial ?
    {...stats,scope:undefined,modes:[{kind:"friend"}]}:{...stats,ready:false,overall:null}}));
  await page.goto("/#rankings");
  await expect(page.getByRole("alert")).toContainText("Couldn’t load Ranked stats");
  initial = false;
  await page.getByRole("button",{name:"Try again"}).click();
  await expect(page.getByText(/5 finished games across 3 different players/)).toBeVisible();
  await expect(page.locator(".standings-table")).toContainText("Be the first");
  await page.getByRole("button",{name:"My stats"}).click();
  await expect(page.getByText(/Your first rated match/)).toBeVisible();
});

test("Profile flags only incoming requests and clears the count after responses", async ({page})=>{
  let friends=["received","sent","friend","received","received"].map((status,i)=>({
    id:"a0000000-0000-4000-a000-00000000000"+i,name:"Diver "+(i+1),status
  }));
  await page.route("**/api/players/friends", route=>{
    if (route.request().method()==="POST") friends=friends.filter(row=>row.id!==route.request().postDataJSON().id);
    return route.fulfill({json:{friends}});
  });
  await page.goto("/#home");
  const tab=page.getByRole("button",{name:"Profile",exact:true});
  await expect(tab.locator(".friend-request-badge")).toHaveText("3");
  await expect(tab).toHaveAccessibleDescription("3 pending friend requests");
  await tab.click();
  for (const n of [2,1,0]){
    await page.getByRole("button",{name:"Decline",exact:true}).first().click();
    if (n) await expect(tab.locator(".friend-request-badge")).toHaveText(String(n));
    else await expect(tab.locator(".friend-request-badge")).toHaveCount(0);
  }
});
