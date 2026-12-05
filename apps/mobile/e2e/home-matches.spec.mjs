import { expect, test } from "@playwright/test";

const checkpointKey = "seapals.simulator-v2.resume.v1";
const resultsKey = "searealm.match-results.v1";

function readSave(page, key) {
  return page.evaluate((key) => {
    const device = JSON.parse(localStorage.getItem("searealm.mobile.v1"));
    return JSON.parse(device?.values[key] ?? "null");
  }, key);
}

test("a ranked win updates Home once after resuming the match", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ranked", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Choose opponent", exact: true }).click();
  await page.getByRole("button", { name: "Play match", exact: true }).click();
  await expect.poll(async () => (await readSave(page, checkpointKey))?.state.localMatch?.mode).toBe("ranked");
  const won = await readSave(page, checkpointKey);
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

  // Replay the same last checkpoint a second time to model an interrupted
  // session. Each pass uses the real Home resume and result screens.
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.goto("/#home");
    await expect(page.getByRole("button", { name: "Ranked", exact: true })).toBeVisible();
    await page.evaluate(({ key, won }) => {
      const device = JSON.parse(localStorage.getItem("searealm.mobile.v1"));
      device.values[key] = JSON.stringify(won);
      localStorage.setItem("searealm.mobile.v1", JSON.stringify(device));
    }, { key: checkpointKey, won });
    await page.reload();
    await page.getByRole("button", { name: "Resume match", exact: true }).click();
    await expect(page.getByRole("button", { name: "Play Again", exact: true })).toBeVisible();
    await expect.poll(() => readSave(page, resultsKey)).toEqual([{
      id: board.localMatch.id, mode: "ranked", outcome: "win",
      playerDeckId: board.selectedDeckId, opponentDeckId: board.selectedOpponentDeckId,
    }]);
  }
  await page.goto("/#home");
  await expect(page.getByRole("button", { name: "10 rank points", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume match", exact: true })).toHaveCount(0);
});

test("Build & Battle deals the swapped deck and resumes the same composition", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Build & Battle", exact: true }).click();
  await page.getByRole("button", { name: "Build a deck", exact: true }).click();
  const remove = page.getByRole("combobox", { name: "Card to remove" });
  const add = page.getByRole("combobox", { name: "Card to add" });
  await remove.selectOption({ label: "Arrow Crab" });
  await add.selectOption({ label: "Blue Tang" });
  await page.getByRole("button", { name: "Swap cards", exact: true }).click();
  await expect(page.getByText("Swapped Arrow Crab for Blue Tang.")).toBeVisible();
  await page.getByRole("button", { name: "Choose opponent", exact: true }).click();
  await page.getByRole("button", { name: "Play match", exact: true }).click();
  await expect.poll(async () => (await readSave(page, checkpointKey))?.state.localMatch?.mode).toBe("build");
  const { state } = await readSave(page, checkpointKey);
  const snapshot = state.localMatch.playerDeckSnapshot;
  const expected = snapshot.cards.flatMap(({ cardId, quantity }) => Array(quantity).fill(cardId)).sort();
  expect(expected).toHaveLength(60);
  expect(snapshot.cards).toEqual(expect.arrayContaining([
    { cardId: "arrow-crab", quantity: 1 }, { cardId: "blue-tang", quantity: 1 },
  ]));
  expect([...state.palsDeck, ...state.foundationDeck, ...state.hand].sort()).toEqual(expected);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Flip the opening coin/ })).toBeVisible();
  const restored = (await readSave(page, checkpointKey)).state;
  expect(restored.localMatch).toEqual(state.localMatch);
  expect(restored.hand).toEqual(state.hand);
  expect(restored.palsDeck).toEqual(state.palsDeck);
  expect(restored.foundationDeck).toEqual(state.foundationDeck);
});
