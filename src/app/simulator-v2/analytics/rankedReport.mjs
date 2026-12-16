// Existing links to the multiplayer report still open the Ranked view.
export function analyticsView(hash) {
  if (hash === "#multiplayer" || hash === "#ranked") return "ranked";
  if (hash === "#ai") return "ai";
  if (!hash || hash === "#human") return "human";
  // Section links such as #methodology do not switch reports.
  return null;
}

export function rankedRows({ scope, overall, decks, matchups }) {
  if (scope !== "ranked" || !overall) return [];
  const columns = [
    "section", "name", "opponent", "games", "normal_wins", "concessions", "timeouts", "unanswered_starts",
    "avg_rounds", "round_games", "first_player_win_pct", "second_player_win_pct", "turn_order_games",
    "appearances", "wins", "losses", "win_pct",
  ];
  const rows = [{
    section: "outcomes", name: "Ranked", games: overall.games,
    normal_wins: overall.normalWins, concessions: overall.concessions, timeouts: overall.timeouts,
    unanswered_starts: overall.unansweredStarts, avg_rounds: overall.averageRounds, round_games: overall.roundGames,
    first_player_win_pct: overall.firstWinRate, second_player_win_pct: overall.secondWinRate, turn_order_games: overall.firstGames,
  }];
  for (const row of decks) {
    rows.push({ section: "decks", name: row.name, games: row.games, appearances: row.appearances,
      wins: row.wins, losses: row.losses, win_pct: row.winRate });
  }
  for (const row of matchups) {
    rows.push({ section: "matchups", name: row.deckName, opponent: row.opponentDeckName,
      games: row.games, wins: row.wins, losses: row.losses, win_pct: row.winRate });
  }
  return [columns, ...rows.map(row => columns.map(column => row[column] ?? ""))];
}
