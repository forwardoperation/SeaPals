import assert from "node:assert/strict";
import test from "node:test";
import { analyticsView, rankedRows } from "./rankedReport.mjs";

test("current and previous Ranked links open the same view, and section links keep the view", () => {
  assert.equal(analyticsView("#ranked"), "ranked");
  assert.equal(analyticsView("#multiplayer"), "ranked");
  assert.equal(analyticsView(""), "human");
  assert.equal(analyticsView("#ai"), "ai");
  assert.equal(analyticsView("#methodology"), null);
});

test("the Ranked CSV exports both turn orders and one row per matchup with clear denominators", () => {
  const report = {
    scope: "ranked",
    overall: { games: 10, normalWins: 7, concessions: 2, timeouts: 1, unansweredStarts: 0,
      averageRounds: null, roundGames: null, firstWinRate: 55.6, secondWinRate: 44.4, firstGames: 9 },
    decks: [{ id: "ignored-id", name: "Coral Garden", games: 9, appearances: 11, wins: 5, losses: 6, winRate: 45.5 }],
    matchups: [{ deckName: "Coral Garden", opponentDeckName: "Custom decks", games: 7, wins: 3, losses: 4, winRate: 42.9 }],
  };
  const [head, ...rows] = rankedRows(report);
  assert.equal(rows.length, 3);
  assert.ok(rows.every(row => row.length === head.length));
  const [summary, deck, pair] = rows.map(row => Object.fromEntries(row.map((cell, i) => [head[i], cell])));
  assert.equal(summary.name, "Ranked");
  assert.equal(summary.games, 10);
  assert.equal(summary.avg_rounds, "");
  assert.equal(summary.unanswered_starts, 0);
  assert.equal(summary.turn_order_games, 9);
  assert.equal(summary.first_player_win_pct, 55.6);
  assert.equal(summary.second_player_win_pct, 44.4);
  assert.equal(deck.games, 9);
  assert.equal(deck.appearances, 11);
  assert.equal(deck.win_pct, 45.5);
  assert.equal(pair.name, "Coral Garden");
  assert.equal(pair.opponent, "Custom decks");
  assert.equal(pair.games, 7);
  assert.equal(pair.wins, 3);
  assert.equal(pair.losses, 4);
  assert.equal(pair.win_pct, 42.9);
  assert.doesNotMatch(JSON.stringify(rows), /ignored-id/);
  assert.deepEqual(rankedRows({ ...report, scope: undefined }), []);
  assert.deepEqual(rankedRows({ ...report, overall: null }), []);
});
