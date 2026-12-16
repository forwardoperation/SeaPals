const json = (body, status = 200) => Response.json(body, {
  status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie, X-SeaRealm-Player" },
});

function check(condition) {
  if (!condition) throw new Error("Invalid Ranked report.");
}
function count(value) {
  check(Number.isSafeInteger(value) && value >= 0);
  return value;
}
function record({ wins, losses }) {
  return { wins: count(wins), losses: count(losses) };
}
function standing(row, allowUnranked = false) {
  const { alias, place, rating } = row;
  check(Number.isSafeInteger(rating));
  if (place === null) check(allowUnranked && alias === null);
  else {
    check(count(place) > 0);
    check(typeof alias === "string" && /^[A-Z][a-z]+ [A-Z][a-z]+(?: [A-Z][a-z]+)?(?: [0-9]+)?$/.test(alias));
  }
  return { place, alias, rating, ...record(row) };
}

// Whitelist counters and generated labels. Never forward account data, free
// text from a match, or the submitted name or identifier of a custom deck.
function project({ leaderboard, player }, deckNames) {
  const rows = leaderboard.map(row => {
    check(typeof row.self === "boolean");
    return { ...standing(row), self: row.self };
  });
  const profile = standing(player, true);
  const self = rows.filter(row => row.self);
  check(profile.place === null ? self.length === 0 : self.length === 1 && self[0].alias === profile.alias);
  const { recent, currentStreak, bestWinStreak, outcomes, decks } = player;
  check(Array.isArray(recent) && recent.length <= 10 && recent.every(result => result === "W" || result === "L"));
  check(["W","L",null].includes(currentStreak.result));
  return {
    leaderboard: rows,
    player: {
      ...profile, recent,
      currentStreak: { result: currentStreak.result, count: count(currentStreak.count) },
      bestWinStreak: count(bestWinStreak),
      outcomes: { normal: record(outcomes.normal), concede: record(outcomes.concede), timeout: record(outcomes.timeout) },
      decks: decks.map(deck => {
        check(deckNames.has(deck.id));
        return { id: deck.id, name: deckNames.get(deck.id), ...record(deck) };
      }),
    },
  };
}

export function createRankingsHandler({ authorize, report, starters }) {
  const names = new Map(starters.map(({ id, name }) => [id, name]));
  const ids = [...names.keys()];
  names.set("custom", "Custom decks");
  return async function handle(request) {
    try {
      const { id } = await authorize();
      if (!id) return json({ error: "Sign in to see Ranked standings." }, 401);
      const expected = request.headers.get("x-searealm-player");
      if (expected && expected !== id) return json({ error: "Your signed-in player changed. Reopen Profile." }, 409);
      return json(project(await report(id, ids), names));
    } catch (error) {
      if (error?.status === 401) return json({ error: "Sign in to see Ranked standings." }, 401);
      if (error?.status === 403) return json({ error: "Finish account approval to see Ranked standings." }, 403);
      return json({ error: "Ranked standings are temporarily unavailable. Please retry." }, 503);
    }
  };
}
