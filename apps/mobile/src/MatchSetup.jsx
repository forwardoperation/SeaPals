import { useCallback, useEffect, useRef, useState } from "react";
import { OPPONENT_DIFFICULTY_OPTIONS } from "@/app/simulator/opponentDifficultyRules.mjs";
import PlayerFriends from "@/components/player/PlayerFriends";
import { rankedState } from "@/components/player/FriendMatchInvites";
import { Icon } from "./Icon.jsx";
import { playerRequest } from "./playerRequest.mjs";
import "./match-setup.css";

function Back({ friends = false }) {
  return <a className="choices-back" href={friends ? "#casual" : "#home"}>
    <Icon name="chevron" />{friends ? "Casual" : "Home"}
  </a>;
}

export function CasualSetup({ difficulty, onChange, navigate }) {
  return <section className="play-choices" aria-labelledby="casual-title">
    <Back />
    <h1 id="casual-title">Casual match</h1>
    <div className="match-options">
      <h2><Icon name="computer" />Computer difficulty</h2>
      <div className="cpu-options" role="group" aria-label="Computer difficulty">
        {OPPONENT_DIFFICULTY_OPTIONS.map(({ id, label }) =>
          <button key={id} aria-pressed={difficulty === id} onClick={() => onChange(id)}>{label}</button>)}
      </div>
      <button className="primary-button" onClick={() => navigate("lobby")}>Play computer<Icon name="arrow" /></button>
      <div className="match-divider">or</div>
      <button className="secondary-button" onClick={() => navigate("friends")}><Icon name="friends" />Play a friend</button>
    </div>
  </section>;
}

export function FriendsSetup({ accountId, onRankedChange }) {
  return <section className="home-destination destination-profile play-choices" aria-labelledby="friends-title">
    <Back friends />
    <h1 id="friends-title">Play a friend</h1>
    <PlayerFriends playOnly accountId={accountId} requestPlayer={playerRequest} onRankedChange={onRankedChange} />
  </section>;
}

function dueDate(iso) {
  const date = new Date(iso);
  if (!iso || !Number.isFinite(date.getTime())) return "";
  return date.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function GameList({ rows, recent = false }) {
  if (!rows?.length) return null;
  return <section className="ranked-list" aria-label={recent ? "Recent results" : "Your matches"}>
    <h2>{recent ? "Recent results" : "Your matches"}</h2>
    {rows.map(row => {
      const yours = row.turn === row.seat;
      const closed = row.status === "closed";
      const delta = row.ratingChange;
      const result = closed ? "Expired" : row.winner === row.seat ? "Victory" : "Defeat";
      const turn = row.status === "selecting" ? "Preparing match"
        : row.setupDone ? (yours ? "Set up reef" : "Waiting") : yours ? "Your turn" : "Their turn";
      const outcome = closed ? "No rating change" :
        [row.timedOut && "Time expired", delta != null && `${delta > 0 ? "+" : ""}${delta} rating`].filter(Boolean).join(" · ");
      const detail = recent ? outcome : row.deadline ? `Due ${dueDate(row.deadline)}` : "Opening soon";
      return <a className="ranked-game" key={row.id} href={`#friend-match/${row.id}`}
        data-turn={!recent && yours} aria-label={[recent ? "View result" : "Open match", row.names[1 - row.seat],
          recent ? result : turn, detail, !recent && row.ownDeck].filter(Boolean).join(" · ")}>
        <div>
          <strong>{row.names[1 - row.seat]}</strong>
          {!recent && row.ownDeck && <span className="ranked-game-deck">{row.ownDeck}</span>}
          <span>{detail}</span>
        </div>
        <b>{recent ? result : turn}</b><Icon name="chevron" />
      </a>;
    })}
  </section>;
}

export function RankedSetup({ storage, ranked, onRankedChange, decks, initialDeckId }) {
  const accountId = storage.accountId;
  const [selected, setSelected] = useState(initialDeckId);
  const deck = decks.find(item => item.id === selected) ?? decks[0];
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [needsProfile, setNeedsProfile] = useState(false);
  const mutation = useRef(false);
  const generation = useRef(0);
  const pendingTicket = useRef(null);

  // Poll only for news. Search and cancellation are explicit writes. Leaving
  // this page never removes a ticket or lets a late response navigate the app.
  const request = useCallback(async (action, chosenDeck) => {
    if (mutation.current) return;
    const version = ++generation.current;
    if (action) {
      mutation.current = true;
      setBusy(action);
      setError("");
    }
    try {
      let body;
      if (action === "queue") {
        if (chosenDeck.custom) await storage.syncNow?.();
        if (pendingTicket.current?.deckId !== chosenDeck.id) {
          pendingTicket.current = { action, deckId: chosenDeck.id, ticketId: crypto.randomUUID() };
        }
        body = pendingTicket.current;
      } else if (action) body = { action };
      const response = await playerRequest("/api/players/matches", {
        method: action ? "POST" : "GET", signal: AbortSignal.timeout?.(12000),
        headers: { "Content-Type": "application/json", "X-SeaRealm-Player": accountId },
        ...(body && { body: JSON.stringify(body) }),
      });
      const data = await response.json();
      if (version !== generation.current) return;
      if (!response.ok) {
        if (action && [400, 409].includes(response.status) && data.error) {
          pendingTicket.current = null;
          setNeedsProfile(data.error.includes("player name"));
          setError(data.error);
          return;
        }
        throw new Error();
      }
      if (data.accountId !== accountId || !Array.isArray(data.matches) || !Number.isFinite(data.ranked?.rating)) throw new Error();
      const next = rankedState(data);
      onRankedChange(next);
      if (action || next.queued) pendingTicket.current = null;
      if (action || !needsProfile) setError("");
      if (action === "queue" && next.matchId && window.location.hash === "#ranked") {
        window.location.replace("#friend-match/" + next.matchId);
      }
    } catch {
      if (version === generation.current) setError("Couldn’t reach Ranked. Check your connection and try again.");
    } finally {
      if (action) {
        mutation.current = false;
        if (version === generation.current) setBusy("");
      }
    }
  }, [storage, accountId, onRankedChange, needsProfile]);

  useEffect(() => {
    function refresh() { if (!document.hidden) void request(); }
    refresh();
    const timer = setInterval(refresh, ranked?.queued ? 8000 : 30000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      ++generation.current;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, [request, ranked?.queued]);

  const full = ranked?.active?.length >= 3;
  return <section className="play-choices" aria-labelledby="ranked-title">
    <Back />
    <h1 id="ranked-title">Ranked matches</h1>
    <div className="match-options">
      <div className="ranked-score">
        <Icon name="trophy" />
        <div><strong>{ranked?.place ? `Rank #${ranked.place}` : ranked ? "Unranked" : "Online ranking"}</strong>
          {ranked && <p>{ranked.wins} wins · {ranked.losses} losses</p>}</div>
        {ranked && <div className="ranked-rating"><strong>{ranked.rating}</strong>Rating</div>}
      </div>
      <GameList rows={ranked?.active} />
      {error && <p role="alert">{error}</p>}
      {!ranked ? (error
        ? <button className="secondary-button" onClick={() => request()}>Try again</button>
        : <p role="status">Checking for matches…</p>) :
        needsProfile ? <a className="primary-button" href="#profile">Go to Profile<Icon name="arrow" /></a> :
        ranked?.queued ? <>
          <div className="ranked-ticket" role="status">
            <h2>Finding an opponent</h2>
            <p>{ranked.queuedDeck} · Until {dueDate(ranked.expiresAt)}</p>
          </div>
          <p>You can close the app. Check Ranked when you return to see who you’re playing.</p>
          <button className="secondary-button" disabled={!!busy} onClick={() => request("cancelQueue")}>
            {busy ? "Cancelling…" : "Cancel search"}
          </button>
        </> : full ? <p>You have three matches in progress. Finish one to start another.</p> : <>
          <p>Pick a deck and we’ll look for another player for up to 7 days, even when you’re offline.</p>
          <label className="ranked-deck">Your deck
            <select value={deck.id} disabled={!!busy} onChange={event => setSelected(event.target.value)}>
              {decks.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button className="primary-button" disabled={!!busy} onClick={() => request("queue", deck)}>
            {busy ? "Joining…" : "Find opponent"}<Icon name="arrow" />
          </button>
        </>}
      <details className="ranked-rules">
        <summary>48 hours per turn · How it works</summary>
        <p>Your match starts as soon as another player joins. You can play up to three matches at once. Check the Ranked badge on Home for your turns.</p>
        <p>Both players can build their reefs during the same 48 hours. Once both finish setup, the coin winner gets 48 hours for the first turn.</p>
        <p>If neither finishes setup or a player never moves, a timeout leaves ratings unchanged. Otherwise, the player who runs out of time loses. Conceding always counts as a loss.</p>
        <p>Both players use sea creature aliases. Finished games contribute to combined statistics. Your name and deck list stay private.</p>
      </details>
      <GameList rows={ranked?.recent} recent />
    </div>
  </section>;
}
