const minimumGames = 5;
const minimumPlayers = 3;

function check(condition) {
  if (!condition) throw new Error("Invalid Ranked aggregate.");
}

function count(value, minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  check(Number.isSafeInteger(value) && value >= minimum && value <= maximum);
  return value;
}

function percentage(wins, sample) {
  return Math.round(1000 * wins / sample) / 10;
}

// Project only measured counters. No raw result, log, account or deck snapshot
// is accepted as a public report, even if the database contract changes.
function readSummary(row) {
  const games = count(row.games, minimumGames);
  const normalWins = count(row.normalWins);
  const concessions = count(row.concessions);
  const timeouts = count(row.timeouts);
  check(normalWins + concessions + timeouts === games);
  const eligible = games - timeouts;
  const roundGames = row.roundGames == null ? null : count(row.roundGames, minimumGames, eligible);
  const averageRounds = roundGames ? row.averageRounds : null;
  check(!roundGames || (Number.isFinite(averageRounds) && averageRounds >= 0));
  const firstGames = row.firstGames == null ? null : count(row.firstGames, minimumGames, eligible);
  const firstWins = firstGames ? count(row.firstWins, 0, firstGames) : null;
  const firstWinRate = firstGames ? percentage(firstWins, firstGames) : null;
  const secondWinRate = firstGames ? percentage(firstGames - firstWins, firstGames) : null;
  return { games, normalWins, concessions, timeouts, unansweredStarts: count(row.unansweredStarts),
    roundGames, averageRounds, firstGames, firstWinRate, secondWinRate };
}

function readReport(data, names) {
  // Refuse stale mixed-mode RPC results if the API is deployed before its migration.
  check(data?.scope === "ranked" && Array.isArray(data.matchups) && Array.isArray(data.decks));
  const overall = data.overall === null ? null : readSummary(data.overall);
  const report = { available: true, scope: "ranked", ready: !!overall, minimumGames, minimumPlayers,
    overall, decks: [], matchups: [] };
  if (!overall) return report;

  for (const row of data.decks) {
    check(names.has(row.id) && !report.decks.some(deck => deck.id === row.id));
    const games = count(row.games, minimumGames, overall.games - overall.timeouts);
    const appearances = count(row.appearances, games, games * 2);
    const wins = count(row.wins, appearances - games, games);
    report.decks.push({ id: row.id, name: names.get(row.id), games, appearances, wins,
      losses: appearances - wins, winRate: percentage(wins, appearances) });
  }
  const pairs = new Set();
  const deckGames = new Map(report.decks.map(deck => [deck.id, deck.games]));
  for (const { deckId, opponentDeckId, games, wins } of data.matchups) {
    check(deckId !== opponentDeckId && deckGames.has(deckId) && deckGames.has(opponentDeckId));
    const key = [deckId, opponentDeckId].sort().join("/");
    check(!pairs.has(key));
    pairs.add(key);
    count(games, minimumGames, Math.min(deckGames.get(deckId), deckGames.get(opponentDeckId)));
    count(wins, 0, games);
    report.matchups.push({ deckId, deckName: names.get(deckId), opponentDeckId, opponentDeckName: names.get(opponentDeckId),
      games, wins, losses: games - wins, winRate: percentage(wins, games) });
  }
  return report;
}

export function createMultiplayerReport({ createAdmin, decks }) {
  const names = new Map(decks.map(deck => [deck.id, deck.name]));
  const starterIds = [...names.keys()];
  names.set("custom", "Custom decks");
  return async function report() {
    try {
      const { data, error } = await createAdmin().rpc("multiplayer_match_stats", { p_starter_ids: starterIds });
      if (error) throw error;
      return Response.json(readReport(data, names), {
        headers: { "Cache-Control": "public, max-age=60, s-maxage=300" },
      });
    } catch {
      return Response.json({ available: false, error: "Ranked statistics are temporarily unavailable." },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  };
}
