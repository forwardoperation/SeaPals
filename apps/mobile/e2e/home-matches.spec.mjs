import { expect, readPlayerValue as readSave, test, writePlayerValue } from "./signed-in-player.mjs";

const checkpointKey = "seapals.simulator-v2.resume.v1";
const resultsKey = "searealm.match-results.v1";

async function chooseComputer(page, difficulty) {
  await page.getByRole("button", { name: "Casual", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page).toHaveURL(/#casual$/);
  await page.getByRole("button", { name: difficulty, exact: true }).click();
  await page.getByRole("button", { name: "Play computer", exact: true }).click();
  await expect(page).toHaveURL(/#lobby$/);
  await expect(page.locator(".opponent-row")).toContainText(`Vs. computer · ${difficulty}`);
}

function finishStarterReef(won) {
  const board = won.state;
  // Move cards from the real opening deck to a 31 VP reef. The simulator
  // detects the result on restore and exercises its normal finish callback.
  const reef = ["manta-ray", "bottlenose-dolphin", "spinner-dolphins", "spinner-dolphins", "goliath-grouper", "goliath-grouper"];
  board.playerReefCreatureInstances = reef.map((cardId, index) => {
    const pile = board.hand.includes(cardId) ? board.hand : board.palsDeck;
    expect(pile).toContain(cardId);
    pile.splice(pile.indexOf(cardId), 1);
    return { cardId, instanceId: `finish-${index}`, hostedCardIds: [] };
  });
  Object.assign(board, { round: 6, turn: 11, gamePhase: "main", startingPlayer: "player", openingOpponentTurn: false, hasDrawnThisTurn: true });
  return won;
}

test("resuming a CPU win awards credits once and never awards rank points", async ({ page }) => {
  await page.goto("/");
  await chooseComputer(page, "Hard");
  await page.reload();
  await expect(page.locator(".opponent-row")).toContainText("Vs. computer · Hard");
  await page.getByRole("button", { name: "Choose opponent", exact: true }).click();
  await page.getByRole("button", { name: "Play match", exact: true }).click();
  await expect.poll(async () => (await readSave(page, checkpointKey))?.state).toMatchObject({
    opponentDifficulty: "hard", localMatch: { mode: "casual" },
  });
  const won = finishStarterReef(await readSave(page, checkpointKey));
  const board = won.state;
  // Restore a pre-upgrade CPU ladder save, then replay the same result from
  // its migrated checkpoint. Both must keep the original result ID.
  for (const mode of ["ranked", "casual"]) {
    board.localMatch.mode = mode;
    await page.goto("/#home");
    await expect(page.getByRole("button", { name: "Casual", exact: true })).toBeVisible();
    await writePlayerValue(page, checkpointKey, won);
    await page.reload();
    await page.getByRole("button", { name: "Resume match", exact: true }).click();
    await expect(page.getByRole("button", { name: "Play Again", exact: true })).toBeVisible();
    const rewards = page.getByRole("region", { name: "Match rewards" });
    await expect(rewards).toContainText("Credits earned+20");
    await expect(rewards).not.toContainText("Rank points");
    await expect(rewards).toContainText("Dive Pack+9 cards");
    await expect.poll(async () => Object.keys((await readSave(page, "searealm.collection.v1")).packs).sort())
      .toEqual(["match:" + board.localMatch.id, "welcome"]);
    await expect.poll(() => readSave(page, resultsKey)).toEqual([{
      id: board.localMatch.id, mode: "casual", outcome: "win",
      playerDeckId: board.selectedDeckId, opponentDeckId: board.selectedOpponentDeckId,
    }]);
  }
  await page.getByRole("button", { name: "Edit deck", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Deck name" })).toHaveValue("Coral Garden · Custom");
  await expect(page.getByText("60 / 60 cards", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save deck", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Coral Garden · Custom" })).toBeVisible();
  expect((await readSave(page, "searealm.custom-decks.v1"))[0].id).toMatch(/^custom-/);
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "Casual", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Shop", exact: true }).click();
  await expect(page.locator(".shop-wallet")).toContainText("20 credits");
});

test("a saved custom deck can be picked, resumed and replayed after leaving the library", async ({ page }) => {
  await page.goto("/#decks");
  await expect.poll(() => readSave(page, "searealm.collection.v1")).toBeTruthy();
  // Synced ownership is derived from the actual draw, not a card count.
  const collection = await readSave(page, "searealm.collection.v1");
  collection.packs.welcome.cardIds = ["blue-tang", "clownfish", "lionfish"];
  for (const id of collection.packs.welcome.cardIds) collection.cards[id] = (collection.cards[id] ?? 0) + 1;
  await writePlayerValue(page, "searealm.collection.v1", collection);
  await page.reload();
  await page.getByRole("button", { name: "Create custom deck", exact: true }).click();
  await page.getByRole("button", { name: "Use starter cards", exact: true }).click();
  await page.getByRole("button", { name: /^Arrow Crab, .* owned,/ }).click();
  await page.getByRole("button", { name: "Remove from deck", exact: true }).click();
  await page.getByRole("button", { name: /^Blue Tang, .* owned,/ }).click();
  await page.getByRole("button", { name: "Add to deck", exact: true }).click();
  await page.getByRole("textbox", { name: "Deck name" }).fill("Pelican reef");
  await page.getByRole("button", { name: "Save deck", exact: true }).click();
  await expect(page).toHaveURL(/#lobby$/);
  await expect(page.getByRole("heading", { name: "Pelican reef" })).toBeVisible();
  await page.reload();
  const deckPicker = page.getByRole("combobox", { name: "My decks" });
  await expect(deckPicker.getByRole("option", { name: "Pelican reef", exact: true })).toHaveCount(1);
  await deckPicker.selectOption({ label: "Coral Garden" });
  await page.getByRole("button", { name: "Previous deck", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pelican reef" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Pelican reef" })).toBeVisible();
  await page.goto("/#home");
  await chooseComputer(page, "Easy");
  await expect(page.getByRole("heading", { name: "Pelican reef" })).toBeVisible();
  await page.getByRole("button", { name: "Match setup", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "Custom match" });
  await expect(setup.getByRole("slider", { name: "Opponent difficulty" })).toHaveAttribute("aria-valuetext", "Easy");
  await expect(setup.getByRole("combobox", { name: "Your deck" })).toHaveValue(/^custom-/);
  await expect(setup.getByRole("combobox", { name: "Opponent deck" }).getByRole("option", { name: "Pelican reef" })).toHaveCount(0);
  await setup.getByRole("button", { name: /Back to lobby/ }).click();
  await page.getByRole("button", { name: "Choose opponent", exact: true }).click();
  await page.getByRole("button", { name: "Play match", exact: true }).click();
  await expect.poll(async () => (await readSave(page, checkpointKey))?.state.localMatch?.playerDeckSnapshot?.name).toBe("Pelican reef");
  const checkpoint = await readSave(page, checkpointKey);
  const { state } = checkpoint;
  const snapshot = state.localMatch.playerDeckSnapshot;
  expect(snapshot.id).toBe(state.selectedDeckId);
  expect(state.localMatch.mode).toBe("casual");
  expect(state.opponentDifficulty).toBe("easy");
  const expected = snapshot.cards.flatMap(({ cardId, quantity }) => Array(quantity).fill(cardId)).sort();
  expect(expected).toHaveLength(60);
  expect(snapshot.cards).toEqual(expect.arrayContaining([
    {cardId: "arrow-crab", quantity: 1}, {cardId: "blue-tang", quantity: 1},
  ]));
  expect([...state.palsDeck, ...state.foundationDeck, ...state.hand].sort()).toEqual(expected);
  // Simulate the library entry disappearing offline while the match is saved.
  // The board and the subsequent rematch must use the captured composition.
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ranked", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toHaveCount(0);
  // A new preference must not rewrite an existing board or its rematch.
  await chooseComputer(page, "Hard");
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toBeVisible();
  await page.route("**/api/players/progress", route => route.fulfill({ status: 503, json: {} }));
  await writePlayerValue(page, "searealm.custom-decks.v1", []);
  await page.reload();
  await page.getByRole("button", { name: "Resume match", exact: true }).click();
  expect(await readSave(page, "searealm.custom-decks.v1")).toEqual([]);
  await expect(page.getByRole("button", { name: /^Flip the opening coin/ })).toBeVisible();
  const restored = (await readSave(page, checkpointKey)).state;
  expect(restored.localMatch).toEqual(state.localMatch);
  expect(restored.opponentDifficulty).toBe("easy");
  expect(restored.hand).toEqual(state.hand);
  expect(restored.palsDeck).toEqual(state.palsDeck);
  expect(restored.foundationDeck).toEqual(state.foundationDeck);
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toBeVisible();
  await writePlayerValue(page, checkpointKey, finishStarterReef(checkpoint));
  await page.reload();
  await page.getByRole("button", { name: "Resume match", exact: true }).click();
  await page.getByRole("button", { name: "Play Again", exact: true }).click();
  await expect.poll(async () => (await readSave(page, checkpointKey))?.state.localMatch?.playerDeckSnapshot).toEqual(snapshot);
  const rematch = (await readSave(page, checkpointKey)).state;
  expect(rematch.localMatch.id).not.toBe(state.localMatch.id);
  expect(rematch.localMatch.mode).toBe("casual");
  expect(rematch.opponentDifficulty).toBe("easy");
  expect([...rematch.palsDeck, ...rematch.foundationDeck, ...rematch.hand].sort()).toEqual(expected);
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toBeVisible();
  await writePlayerValue(page, checkpointKey, finishStarterReef(await readSave(page, checkpointKey)));
  await page.reload();
  await page.getByRole("button", { name: "Resume match", exact: true }).click();
  await page.getByRole("button", { name: "Edit deck", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Deck name" })).toHaveValue("Pelican reef");
  await expect(page.getByText("60 / 60 cards", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save deck", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pelican reef" })).toBeVisible();
  const library = await readSave(page, "searealm.custom-decks.v1");
  expect(library).toHaveLength(1);
  expect(library[0]).toMatchObject({ id: snapshot.id, name: snapshot.name, cards: snapshot.cards });
});

test("the app dock leaves match setup, board zones and lesson actions reachable on short phones", async ({ page }) => {
  const portrait = page.viewportSize().width < 600;
  await page.setViewportSize(portrait ? { width: 375, height: 667 } : { width: 844, height: 390 });
  await page.goto("/#setup");
  async function expectAboveDock(button) {
    await button.scrollIntoViewIfNeeded();
    await expect.poll(() => button.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = document.querySelector(".app-tabs").getBoundingClientRect().top;
      return box.bottom <= top + 1 && [box.top + 2, box.bottom - 2].every((y) =>
        element.contains(document.elementFromPoint(box.x + box.width / 2, y)));
    })).toBe(true);
  }
  const start = page.getByRole("button", { name: /^Start match$/i });
  await expectAboveDock(start);
  await start.click();
  await page.getByRole("button", { name: /^Flip the opening coin/ }).click();
  const begin = page.getByRole("button", { name: "Begin Setup", exact: true });
  await expectAboveDock(begin);
  await begin.click();
  for (const side of ["player", "opponent"]) {
    const zones = page.locator(`.seapals-mobile-edge-zones.is-${side}`);
    await expect(zones).toBeVisible();
    expect(await zones.evaluate((element) => {
      const pane = element.closest(".seapals-board-pane").getBoundingClientRect();
      const box = element.getBoundingClientRect();
      return box.y >= pane.y && box.bottom <= pane.bottom;
    })).toBe(true);
  }
  await page.goto("/#lesson/first-reef");
  await expectAboveDock(page.getByRole("button", { name: "Start Lesson", exact: true }));
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Decks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Decks", exact: true })).toBeVisible();
});
