import { isTrustedSameOriginMutation } from "../../../../lib/sameOriginMutation.mjs";
import { setupProgress } from "../../../../lib/friendMatchGame.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function matchError(status, message) { return Object.assign(new Error(message), { status }); }
const json = (body, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });

function seatFor(row, actor) {
  if (actor === row?.host_id) return 0;
  if (actor === row?.guest_id) return 1;
  throw matchError(404, "This match is unavailable.");
}

function deckName(value) {
  return typeof value === "string" ? value.replace(/\p{Cc}/gu, " ").trim().slice(0, 64) || null : null;
}

function summary(row, actor) {
  const seat = seatFor(row, actor);
  const state = row.game ?? {
    phase: row.phase, setupDone: row.setup_done, first: row.first_seat, turn: row.game_turn,
  };
  const setupDone = row.status === "playing" && state.phase === "Setup" ? setupProgress(state) : null;
  const ratedTimeout = row.host_acted && row.guest_acted && (!setupDone || setupDone.some(Boolean));
  return { id: row.id, status: row.status, revision: row.revision, seat,
    kind: row.kind, friendship: row.friendship_id, deadline: row.deadline, timedOut: row.timed_out,
    turn: setupDone ? (setupDone[seat] ? 1 - seat : seat) : (row.active_seat ?? null),
    ...(setupDone && { setupDone }),
    ownDeck: deckName(row.decks?.[seat]?.name ?? (seat === 0 ? row.host_deck : row.guest_deck)),
    rated: row.kind === "ranked" && (row.rating_delta != null || (row.status === "playing" && ratedTimeout)),
    ratingChange: row.rating_delta == null ? null : row.rating_delta * (seat === 0 ? 1 : -1),
    names: [row.host_name, row.guest_name], winner: row.winner };
}

export function createMatchesHandler({ authorize, store, resolveDeck, createGame, applyAction, projectGame }) {
  function view(row, actor) {
    const result = summary(row, actor);
    return { ...result, ready: row.decks.map(Boolean),
      game: row.game ? projectGame(row.game, result.seat) : null,
      ...(row.status === "finished" && {
        deckIds: row.decks.map((deck, i) => row.kind === "ranked" && i !== result.seat ? "ranked-opponent" : deck.id),
        ownDeckSnapshot: row.decks[result.seat],
      }),
    };
  }

  // Setup has a shared deadline. Once a seat locks its reef, the other seat
  // owes completion. In normal play overflow may instead require a discard.
  function withClock(row, patch) {
    if (row.kind === "ranked" && patch.game && patch.status !== "finished") {
      return { ...patch, active_seat: patch.game.phase === "Setup" ? patch.game.turn : projectGame(patch.game, 0).turn };
    }
    return patch;
  }

  async function saveMove(db, actor, row, body) {
    const seat = seatFor(row, actor);
    const conflict = () => matchError(409, "The match changed. Your board is refreshing.");
    // A setup move only appends one Foundation or locks the player's reef.
    // The actor's own count is therefore a precondition that survives another
    // seat's private placements, but never a duplicate move from this seat.
    const independent = Object.hasOwn(body, "setupCount");
    if (!Number.isSafeInteger(body.revision) || body.revision < 0 || body.revision > row.revision) throw conflict();
    for (let attempt = 0; attempt < 6; attempt++) {
      if (row.status !== "playing") throw matchError(409, "The match is not in play.");
      if (independent) {
        if (row.game.phase !== "Setup" || !["play", "finishSetup"].includes(body.move?.type)
            || body.setupCount !== row.game.players[seat].board.length || setupProgress(row.game)[seat]) throw conflict();
      } else if (body.revision !== row.revision) throw conflict();
      let game;
      try { game = applyAction(row.game, seat, body.move); }
      catch (error) { throw matchError(400, error.message || "Choose a legal action."); }
      const patch = { game };
      if (row.kind === "ranked") patch[seat === 0 ? "host_acted" : "guest_acted"] = true;
      if ([0, 1].includes(game.winner)) Object.assign(patch, { winner: game.winner, status: "finished" });
      const saved = await db.save(actor, row.id, row.revision, withClock(row, patch));
      if (saved) return saved;
      if (!independent) break;
      // The other seat may have saved between our read and write. Revalidate
      // against that exact revision so neither reef can overwrite the other.
      row = await loadMatch(db, actor, row.id);
    }
    throw conflict();
  }

  // Pairing stores both server-resolved decks together. Any request can recover
  // a deal interrupted by a disconnect. Only the first saved shuffle is used.
  async function loadMatch(db, actor, id) {
    let row = await db.read(actor, id);
    seatFor(row, actor);
    if (row.kind !== "ranked") return row;
    if (row.deadline && new Date(row.deadline).getTime() <= Date.now()) {
      await db.expire(actor, id);
      row = await db.read(actor, id);
      seatFor(row, actor);
    }
    if (row.status === "selecting") {
      const patch = withClock(row, { status: "playing", game: createGame(row.decks) });
      row = await db.save(actor, id, row.revision, patch) ?? await db.read(actor, id);
      seatFor(row, actor);
      if (row.status === "selecting") throw matchError(409, "The board is being dealt. Refresh to continue.");
    }
    return row;
  }

  async function lobby(db, actor, action, deck, ticketId) {
    const ranked = await db.ranked(actor, action, deck, ticketId);
    const rows = await db.list(actor);
    const matches = await Promise.all(rows.map(async row => {
      if (row.kind === "ranked" && row.status === "selecting") row = await loadMatch(db, actor, row.id);
      return summary(row, actor);
    }));
    return json({ accountId: actor, ranked: { ...ranked, queuedDeck: deckName(ranked.queuedDeck) }, matches });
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
        if (body.action === "queue" || body.action === "cancelQueue") {
          if (body.ticketId != null && (typeof body.ticketId !== "string" || !UUID.test(body.ticketId))) {
            throw matchError(400, "Invalid Ranked search.");
          }
          let deck;
          if (body.action === "queue") {
            if (typeof body.deckId !== "string" || !body.deckId || body.deckId.length > 128) {
              throw matchError(400, "Choose a deck before searching.");
            }
            try {
              deck = await resolveDeck(actor, body.deckId, db);
            } catch (error) {
              // The player might have edited or deleted the draft since the
              // original tap. Only an existing request can use its old snapshot.
              if (!body.ticketId || ![400,409].includes(error.status)) throw error;
              try { return await lobby(db, actor, "queue", null, body.ticketId); }
              catch (retryError) {
                if (retryError.message === "deck_required") throw error;
                throw retryError;
              }
            }
          }
          return await lobby(db, actor, body.action, deck, body.ticketId);
        }
        if (body.action === "invite") {
          if (!UUID.test(body.friendship)) throw matchError(400, "Select a friend to challenge.");
          const id = await db.invite(actor, body.friendship);
          // A simultaneous blind pairing can own the existing unique pair.
          // Never resolve a friend challenge to an anonymous ranked match.
          if ((await db.read(actor, id))?.kind !== "friend") throw matchError(409, "This challenge is unavailable right now.");
          return json({ id });
        }
      }
      const id = write ? body.id : new URL(request.url).searchParams.get("id");
      if (!write && id === null) return await lobby(db, actor, "status");
      if (!UUID.test(id)) throw matchError(400, "Invalid match link.");
      const row = await loadMatch(db, actor, id);
      const seat = seatFor(row, actor);
      if (!write) return json({ accountId: actor, match: view(row, actor) });
      if (body.action === "move") {
        const saved = await saveMove(db, actor, row, body);
        return json({ accountId: actor, match: view(saved, actor) });
      }
      if (body.action === "deck") {
        if (row.kind === "ranked") throw matchError(409, "Ranked decks are locked when you join the search.");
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
          const saved = await db.save(actor, id, current.revision, withClock(current, patch));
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
          patch = { status: "finished", winner: 1 - seat, game: { ...row.game, winner: 1 - seat, phase: "Finished", endReason: "concede",
            log: [...row.game.log.slice(-39), `Player ${seat + 1} conceded.`] } };
          break;
        default: throw matchError(400, "Unknown match action.");
      }
      const saved = await db.save(actor, id, row.revision, withClock(row, patch));
      if (!saved) throw matchError(409, "The match changed. Your board is refreshing.");
      return json({ accountId: actor, match: view(saved, actor) });
    } catch (error) {
      if ([400,401,403,404,409].includes(error?.status)) return json({ error: error.message }, error.status);
      return json({ error: "Online matches are temporarily unavailable. Please retry." }, 503);
    }
  };
}
