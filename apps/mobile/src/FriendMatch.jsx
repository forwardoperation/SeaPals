import { useCallback, useEffect, useRef, useState } from "react";
import Simulator from "@/app/simulator/SimulatorV2Experience.jsx";
import MatchRewards from "@/app/simulator/MatchRewards.jsx";
import { deckArtwork } from "./PlayLobby.jsx";
import { playerRequest } from "./playerRequest.mjs";
import "./friend-match.css";

// This device remembers the animation only. The actual result lives on the
// server and remains the same even when this list is empty on a new device.
const SEEN_TOSSES = "searealm.match.opening-toss.v1";
const SEEN_TURNS = "searealm.match.seen-turns.v1";

// Keep the last acknowledged turn for each recent match on this device.
// Reading a condition is local and must never advance the other player's game.
function turnHistory(storage, matchId) {
  const entries = () => (storage.getItem(SEEN_TURNS) ?? "").split(",").filter(Boolean);
  const prefix = `${matchId}/`;
  return {
    lastSeenTurn() {
      const entry = entries().find(value => value.startsWith(prefix));
      if (!entry) return null;
      const [, round, owner] = entry.split("/");
      return { round: Number(round), owner };
    },
    acknowledgeTurn(round, owner) {
      const other = entries().filter(value => !value.startsWith(prefix));
      storage.setItem(SEEN_TURNS, [`${prefix}${round}/${owner}`, ...other].slice(0, 32).join(","));
    },
  };
}

function RankedClock({ deadline, mine, setup }) {
  const expires = Date.parse(deadline);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer;
    function update() {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const current = Date.now();
      setNow(current);
      const left = expires - current;
      if (left > 0) {
        // Count whole minutes until the final minute, even across app suspension.
        const unit = left > 60000 ? 60000 : 1000;
        timer = window.setTimeout(update, left % unit || unit);
      }
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [expires]);
  const seconds = Math.ceil((expires - now) / 1000);
  if (!Number.isFinite(seconds)) return null;
  const minutes = Math.ceil(seconds / 60);
  const time = seconds <= 0 ? "Time’s up" : seconds <= 60 ? `${seconds}s` : minutes < 60 ? `${minutes}m`
    : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return <span className="ranked-clock" role="timer" data-urgent={seconds <= 3600 || undefined}>
    <span className="sr-only">{setup ? "Shared setup time left" : mine ? "Your time left" : "Opponent’s time left"}</span>
    <strong>{time}</strong>
  </span>;
}

function DeckSelection({ decks, ready, ownDeck, busy, onLock }) {
  const [id, setId] = useState(decks[0]?.id);
  const selected = decks.find(deck => deck.id === id) ?? decks[0];
  return <section className="friend-match-panel">
    <h2>{ownDeck ? ownDeck : "Choose your deck"}</h2>
    {ownDeck ? <p role="status">Your deck is ready. Waiting for your friend…</p> : selected && <>
      <img className="friend-match-deck" src={deckArtwork(selected)} alt="" />
      <label>Your deck<select value={selected.id} onChange={event => setId(event.target.value)}>
        {decks.map(deck => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
      </select></label>
      <button type="button" className="primary-button" disabled={busy} onClick={() => onLock(selected.id)}>Ready to play</button>
      {ready && <small>Your friend is ready.</small>}
    </>}
  </section>;
}

function MatchSession({ matchId, decks, runtime }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef(null);
  const writing = useRef(false);
  const account = useRef(runtime?.storage?.accountId ?? null);
  const mounted = useRef(false);

  const receive = useCallback(data => {
    if (!mounted.current) return;
    account.current = data.accountId;
    setSnapshot(old => old?.accountId === data.accountId && old.match.revision >= data.match.revision ? old : data);
  }, []);

  const refresh = useCallback(async () => {
    if (writing.current || document.hidden) return;
    controller.current?.abort();
    const read = new AbortController();
    controller.current = read;
    try {
      const response = await playerRequest(`/api/players/matches?id=${encodeURIComponent(matchId)}`, {
        cache: "no-store", credentials: "same-origin", signal: read.signal,
        headers: account.current ? { "X-SeaRealm-Player": account.current } : {},
      });
      if (read.signal.aborted) return;
      const data = await response.json();
      if (read.signal.aborted) return;
      if ([401,403,404,409].includes(response.status)) {
        setSnapshot(null); account.current = null;
      }
      if (!response.ok) throw new Error(data.error || "Couldn’t open the match.");
      receive(data);
      setError("");
    } catch (cause) {
      if (!read.signal.aborted && mounted.current) setError(cause instanceof TypeError || cause instanceof SyntaxError
        ? "Reconnecting to the match…" : cause.message);
    } finally {
      if (controller.current === read) controller.current = null;
    }
  }, [matchId, receive]);

  const ended = ["closed", "finished"].includes(snapshot?.match.status);
  useEffect(() => {
    mounted.current = true;
    if (!ended) void refresh();
    const timer = ended ? null : setInterval(() => {
      if (!document.hidden && !writing.current && !controller.current) void refresh();
    }, 2400);
    const visible = () => { if (!document.hidden && !ended) void refresh(); };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pageshow", visible);
    window.addEventListener("online", visible);
    return () => { mounted.current = false; controller.current?.abort(); controller.current = null;
      clearInterval(timer); document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pageshow", visible); window.removeEventListener("online", visible); };
  }, [refresh, ended]);

  async function send(action, details = {}) {
    if (writing.current || !snapshot) return;
    writing.current = true; setBusy(true); setActionError(""); controller.current?.abort();
    try {
      if (action === "deck") await runtime.storage.syncNow?.();
      const response = await playerRequest("/api/players/matches", { method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-SeaRealm-Player": snapshot.accountId },
        body: JSON.stringify({ action, id: matchId, revision: snapshot.match.revision, ...details }) });
      const data = await response.json();
      if (!mounted.current) return;
      if (!response.ok) throw new Error(data.error || "This action could not be completed.");
      receive(data);
    } catch (cause) {
      if (mounted.current) setActionError(cause instanceof TypeError || cause instanceof SyntaxError
        ? "The move could not be confirmed. Check the board before trying again." : cause.message);
    } finally {
      writing.current = false;
      if (mounted.current) { setBusy(false); void refresh(); }
    }
  }

  const match = snapshot?.match;
  const ranked = match?.kind === "ranked";
  const peer = match && match.names[1 - match.seat];
  const resultId = `friend-${matchId}`;
  const recordResult = runtime?.onLocalMatchResult;
  const storageOwner = runtime?.storage?.accountId;
  useEffect(() => {
    if (match?.status !== "finished" || snapshot.accountId !== account.current || storageOwner !== snapshot.accountId) return;
    recordResult?.({ id: resultId, mode: ranked ? "online" : "casual", outcome: match.winner === match.seat ? "win" : "loss",
      playerDeckId: match.deckIds[match.seat], opponentDeckId: match.deckIds[1 - match.seat] });
  }, [recordResult, match, ranked, resultId, snapshot?.accountId, storageOwner]);
  const back = !match ? "#home" : ranked ? "#ranked" : "#friends";
  const goBack = () => { window.location.hash = back; };
  if (match?.game && ["playing", "finished"].includes(match.status)) {
    const mine = match.game.turn === match.seat;
    const setup = match.game.phase === "Setup";
    const seenTosses = () => (runtime.storage.getItem(SEEN_TOSSES) ?? "").split(",").filter(Boolean);
    const online = {
      match, busy, peer, error: error || actionError,
      ...turnHistory(runtime.storage, matchId),
      hasSeenToss: () => seenTosses().includes(matchId),
      acknowledgeToss: () => {
        const seen = seenTosses().filter(id => id !== matchId);
        runtime.storage.setItem(SEEN_TOSSES, [matchId, ...seen].slice(0, 32).join(","));
      },
      retry: () => { setActionError(""); void refresh(); },
      move: move => send("move", { move, ...(setup && { setupCount: match.game.players[match.seat].board.length }) }),
      concede: () => send("concede"),
      clock: ranked && !ended && match.deadline && <RankedClock deadline={match.deadline} mine={mine} setup={setup} />,
      resultSummary: ended && <>
        {ranked && match.timedOut && <p>{match.winner === match.seat ? "Your opponent ran out of time." : "You ran out of time."}</p>}
        {ranked && Number.isInteger(match.ratingChange) && <strong className="ranked-change">
          {match.ratingChange === 0 ? "Rating unchanged" : `Rating ${match.ratingChange > 0 ? "+" : ""}${match.ratingChange}`}
        </strong>}
        <p>{match.names.map((name, i) => `${name}: ${match.game.players[i].vp} VP`).join(" · ")}</p>
        {storageOwner === snapshot.accountId && <MatchRewards rewards={runtime?.getMatchRewards(resultId)} />}
      </>,
      resultActions: <>
        <button className="primary-button" onClick={goBack} data-victory-primary-action={match.winner === match.seat || undefined}
          data-defeat-primary-action={match.winner !== match.seat || undefined}>{ranked ? "Back to ranked" : "Back to friends"}</button>
        {storageOwner === snapshot.accountId && <button className="secondary-button"
          onClick={() => runtime.onEditMatchDeck(match.deckIds[match.seat], match.ownDeckSnapshot)}>Edit Deck</button>}
      </>,
    };
    return <div className="app-game-viewport">
      <Simulator directMatch initialDeckId={match.deckIds?.[match.seat]} appRuntime={{ ...runtime, online, onHome: goBack }} />
    </div>;
  }
  return <div className="mobile-app library-screen" data-page="friend-match"><main className="app-content">
    <section className="friend-match" aria-label={ranked ? "Ranked match" : match ? "Private match" : "Online match"}>
    <a href={back} className="text-button">← {!match ? "Home" : ranked ? "Ranked" : "Friends"}</a>
    <header className="library-heading">
      <div>
        <h1>{ranked ? "Ranked match" : peer ? `Match with ${peer}` : "Online match"}</h1>
        {ranked && <p className="ranked-opponent">vs. {peer}</p>}
      </div>
    </header>
    {error && <p className="friend-error" role="alert">{error} <button onClick={refresh}>Refresh</button></p>}
    {actionError && match && !ended && <p className="friend-error" role="alert">{actionError}</p>}
    {!match && !error && <p role="status">Opening match…</p>}
    {match?.status === "invited" && <section className="friend-match-panel">
      <h2>{match.seat === 1 ? "Match invitation" : "Invitation sent"}</h2>
      <p>{match.seat === 1 ? `${peer} challenged you to a private match.` : `Waiting for ${peer} to accept…`}</p>
      <small>Private matches use the live rules preview. Some printed card effects are still being added.</small>
      {match.seat === 1 && <button className="primary-button" disabled={busy} onClick={() => send("accept")}>Accept challenge</button>}
      <button className="secondary-button" disabled={busy} onClick={() => send("close")}>{match.seat === 1 ? "Decline" : "Cancel invitation"}</button>
    </section>}
    {!ranked && match?.status === "selecting" && <>
      <DeckSelection decks={decks} ownDeck={match.ownDeck} ready={match.ready[1-match.seat]}
        busy={busy} onLock={deckId => send("deck", { deckId })} />
      <button className="text-button" disabled={busy} onClick={() => send("close")}>Cancel match</button>
    </>}
    {ended && <section className="friend-match-panel">
      <h2 aria-live="polite">{ranked ? (match.timedOut ? "Match expired" : "Match canceled") : "Invitation closed"}</h2>
      {ranked && <p>{match.timedOut && "Setup time ran out. "}Your rating didn’t change.</p>}
      <a href={back} className="primary-button">{ranked ? "Back to ranked" : "Back to friends"}</a></section>}
    </section>
  </main></div>;
}

export default function FriendMatch(props) { return <MatchSession key={props.matchId} {...props} />; }
