import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function matchError(status, message) { return Object.assign(new Error(message), { status }); }
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });

function seatFor(row, actor) {
  if (actor === row?.host_id) return 0;
  if (actor === row?.guest_id) return 1;
  throw matchError(404, "This match is unavailable.");
}

function summary(row, actor) {
  return { id: row.id, status: row.status, revision: row.revision, seat: seatFor(row, actor),
    names: [row.host_name, row.guest_name], winner: row.winner };
}

export function createMatchesHandler({ authorize, store, resolveDeck, createGame, applyAction, projectGame }) {
  function view(row, actor) {
    const result = summary(row, actor);
    return { ...result, ready: row.decks.map(Boolean), ownDeck: row.decks[result.seat]?.name ?? null,
      game: row.game ? projectGame(row.game, result.seat) : null,
      ...(row.status === "finished" && { deckIds: row.decks.map(deck => deck.id), ownDeckSnapshot: row.decks[result.seat] }),
    };
  }

  return async function handle(request) {
    const write = request.method === "POST";
    if (write && !isTrustedSameOriginMutation(request)) return json({ error: "Open SeaRealm to change a match." }, 403);
    try {
      const { id: actor } = await authorize();
      const expectedActor = request.headers.get("x-searealm-player");
      if ((write || expectedActor) && expectedActor !== actor) throw matchError(409, "Your signed-in player changed. Reopen Profile.");
      const db = store();
      let body;
      if (write) {
        body = await request.json().catch(() => null);
        if (!body || typeof body !== "object") throw matchError(400, "Invalid match request.");
        if (body.action === "invite") {
          if (!UUID.test(body.friendship)) throw matchError(400, "Select a friend to challenge.");
          return json({ id: await db.invite(actor, body.friendship) });
        }
      }
      const id = write ? body.id : new URL(request.url).searchParams.get("id");
      if (!write && id === null) return json({ accountId: actor, matches: (await db.list(actor)).map(row => summary(row, actor)) });
      if (!UUID.test(id)) throw matchError(400, "Invalid match link.");
      const row = await db.read(actor, id);
      const seat = seatFor(row, actor);
      if (!write) return json({ accountId: actor, match: view(row, actor) });
      if (body.action === "deck") {
        if (typeof body.deckId !== "string" || body.deckId.length > 128 || !Number.isInteger(body.revision)
          || body.revision < 0 || body.revision > row.revision) throw matchError(400, "Choose an available deck.");
        let current = row;
        let selected;
        // Each seat can only lock its own deck. The other seat becoming ready
        // never invalidates that choice, even when both taps arrive together.
        for (let attempt = 0; attempt < 2; attempt++) {
          if (current.decks[seat]?.id === body.deckId && ["selecting","playing"].includes(current.status)) {
            return json({ accountId: actor, match: view(current, actor) });
          }
          if (current.status !== "selecting" || current.decks[seat]) throw matchError(409, "Deck selection has closed.");
          selected ??= await resolveDeck(actor, body.deckId, db);
          const decks = [...current.decks];
          decks[seat] = selected;
          const patch = decks.every(Boolean) ? { decks, status: "playing", game: createGame(decks) } : { decks };
          const saved = await db.save(actor, id, current.revision, patch);
          if (saved) return json({ accountId: actor, match: view(saved, actor) });
          current = await db.read(actor, id);
          seatFor(current, actor);
        }
        throw matchError(409, "Deck selection changed. Please try again.");
      }
      if (body.revision !== row.revision) throw matchError(409, "The match changed. Your board is refreshing.");

      let patch;
      switch (body.action) {
        case "accept":
          if (seat !== 1 || row.status !== "invited") throw matchError(409, "This invitation cannot be accepted.");
          patch = { status: "selecting" };
          break;
        case "close":
          if (!["invited", "selecting"].includes(row.status)) throw matchError(409, "This invitation is already closed.");
          patch = { status: "closed" };
          break;
        case "concede":
          if (row.status !== "playing") throw matchError(409, "The match has ended.");
          patch = { status: "finished", winner: 1 - seat, game: { ...row.game, winner: 1 - seat, phase: "Finished",
            log: [...row.game.log.slice(-39), `Player ${seat + 1} conceded.`] } };
          break;
        case "move": {
          if (row.status !== "playing") throw matchError(409, "The match is not in play.");
          let game;
          try { game = applyAction(row.game, seat, body.move); }
          catch (error) { throw matchError(400, error.message || "Choose a legal action."); }
          patch = { game };
          if ([0, 1].includes(game.winner)) Object.assign(patch, { winner: game.winner, status: "finished" });
          break;
        }
        default: throw matchError(400, "Unknown match action.");
      }
      const saved = await db.save(actor, id, row.revision, patch);
      if (!saved) throw matchError(409, "The match changed. Your board is refreshing.");
      return json({ accountId: actor, match: view(saved, actor) });
    } catch (error) {
      if ([400,401,403,404,409].includes(error?.status)) return json({ error: error.message }, error.status);
      return json({ error: "Friend matches are temporarily unavailable. Please retry." }, 503);
    }
  };
}
