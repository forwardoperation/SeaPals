import { useCallback, useEffect, useRef, useState } from "react";
import { cardsById, getCardImage } from "@/data/cards";
import MatchRewards from "@/app/simulator/MatchRewards.jsx";
import { deckArtwork } from "./PlayLobby.jsx";
import { Icon } from "./Icon.jsx";
import "./friend-match.css";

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

function CardFace({ cardId, onSelect, detail, actionable = false }) {
  const card = cardsById[cardId];
  if (!card) return null;
  const description = [detail, actionable ? "Actions available" : "Preview only"].filter(Boolean).join(". ");
  return <button className="friend-card" onClick={onSelect} aria-label={card.name}
    aria-description={description} aria-haspopup="dialog" data-actionable={actionable || undefined}>
    <img src={getCardImage(card)} alt="" draggable={false} />
    {actionable && <Icon name="play" className="friend-action-marker" />}
    {detail && <small>{detail}</small>}
  </button>;
}

function CardPreview({ selection, actions, busy, onAction, onClose }) {
  const ref = useRef(null);
  const card = cardsById[selection.id];
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className="app-modal friend-card-preview" aria-label={`${card.name} preview`}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <img src={getCardImage(card)} alt={card.name} />
    <div><h2>{card.name}</h2>
      {actions.map(item => <button className="primary-button" key={JSON.stringify(item.action)}
        disabled={busy} onClick={() => onAction(item.action)}>{item.label}</button>)}
      <button className="secondary-button" onClick={onClose}>Close preview</button>
    </div>
  </dialog>;
}

function LastRoll({ roll }) {
  if (!roll) return null;
  const attacker = cardsById[roll.attackerId]?.name ?? "Attacker";
  const target = cardsById[roll.targetId]?.name ?? "Defender";
  return <section className="friend-last-roll" aria-label="Last attack" aria-live="polite">
    <small>Last attack</small>
    <strong>{attacker}{roll.attackTotal != null && ` ${roll.attackTotal}`} <span>vs.</span> {target}{roll.defenseTotal != null && ` ${roll.defenseTotal}`}</strong>
    <p>{roll.outcome}</p>
  </section>;
}

function Board({ match, busy, move }) {
  const [selected, setSelected] = useState(null);
  const { game, seat, names } = match;
  const actions = game.actions ?? [];
  const hand = game.players[seat].hand;
  const sources = new Set(game.players[seat].board.map(entry => entry.id));
  const inspect = (cardId, mine, sourceId = null) => setSelected({ id: cardId, mine, sourceId, revision: match.revision });
  const actionsFor = (cardId, sourceId = null) =>
    actions.filter(item => item.cardId === cardId && (item.sourceId ?? null) === sourceId);
  const selectable = selected?.mine && selected.revision === match.revision
    ? actionsFor(selected.id, selected.sourceId) : [];
  const onCard = item => item.sourceId ? sources.has(item.sourceId) : hand.includes(item.cardId);
  const general = actions.filter(item => item.action.type === "effect" || !onCard(item));
  return <>
    <header className="friend-match-turn">
      <div aria-live="polite" aria-atomic="true"><small>{game.phase === "Setup" ? "Match setup" : `Round ${game.round} · ${game.phase}`}</small>
        <h2>{game.turn === seat ? "Your turn" : `${names[1 - seat]}’s turn`}</h2>
        {actions.some(onCard) && <p className="friend-turn-hint">Choose a highlighted card to see your moves.</p>}
      </div>
      {game.conditionId && <button className="secondary-button" onClick={() => inspect(game.conditionId, false)}>
        {cardsById[game.conditionId]?.name ?? "Condition"}</button>}
    </header>
    <LastRoll roll={game.lastRoll} />
    {[1 - seat, seat].map(index => {
      const player = game.players[index];
      return <section key={index} className="friend-reef" aria-label={index === seat ? "Your ecosystem" : "Opponent ecosystem"}>
        <header><h3>{index === seat ? "Your ecosystem" : names[index]}</h3>
          <small>{player.vp} VP · {player.rp} RP · {player.handCount} in hand</small></header>
        <div className="friend-card-row">
          {player.board.map(entry => <CardFace key={entry.id} cardId={entry.cardId}
            actionable={index === seat && actionsFor(entry.cardId, entry.id).length > 0}
            detail={entry.health != null ? `${entry.health} HP` : null} onSelect={() => inspect(entry.cardId, index === seat, entry.id)} />)}
        </div>
      </section>;
    })}
    <section className="friend-hand" aria-label="Your hand">
      <h3>Your hand</h3><div className="friend-card-row">{hand.map((cardId, i) =>
        <CardFace key={`${i}-${cardId}`} cardId={cardId} actionable={actionsFor(cardId).length > 0}
          onSelect={() => inspect(cardId, true)} />)}</div>
    </section>
    {game.deckPeek && <section aria-label="Your deck preview">
      <h3>Top of {game.deckPeek.pile === "foundation" ? "Foundation" : "Pals"}</h3>
      <div className="friend-card-row">{game.deckPeek.cardIds.map((id, index) =>
        <CardFace key={`${index}-${id}`} cardId={id} detail={`#${index + 1}`} onSelect={() => inspect(id, false)} />)}</div>
    </section>}
    <div className="friend-actions">{general.map(item =>
      <button key={JSON.stringify(item.action)} className="primary-button" disabled={busy} onClick={() => move(item.action)}>{item.label}</button>)}</div>
    {Boolean(game.log?.length) && <details className="friend-log"><summary>Match log</summary><ol>
      {game.log.map((line, i) => <li key={i}>{line}</li>)}
    </ol></details>}
    {selected && <CardPreview selection={selected} actions={selectable} busy={busy} onClose={() => setSelected(null)}
      onAction={action => { setSelected(null); move(action); }} />}
  </>;
}

function MatchSession({ matchId, decks, runtime }) {
  const [snapshot, setSnapshot] = useState(null);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmConcede, setConfirmConcede] = useState(false);
  const [needsLogin, setNeedsLogin] = useState(false);
  const controller = useRef(null);
  const writing = useRef(false);
  const account = useRef(null);
  const mounted = useRef(false);

  const receive = useCallback(data => {
    if (!mounted.current) return;
    account.current = data.accountId;
    setSnapshot(old => old?.accountId === data.accountId && old.match.revision > data.match.revision ? old : data);
    setNeedsLogin(false);
  }, []);

  const refresh = useCallback(async () => {
    if (writing.current || document.hidden) return;
    controller.current?.abort();
    const read = new AbortController();
    controller.current = read;
    try {
      const response = await fetch(`/api/players/matches?id=${encodeURIComponent(matchId)}`, {
        cache: "no-store", credentials: "same-origin", signal: read.signal,
        headers: account.current ? { "X-SeaRealm-Player": account.current } : {},
      });
      if (read.signal.aborted) return;
      const data = await response.json();
      if (read.signal.aborted) return;
      if ([401,403,404,409].includes(response.status)) {
        setSnapshot(null); account.current = null;
        setNeedsLogin(response.status === 401 || response.status === 403);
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
      const response = await fetch("/api/players/matches", { method: "POST", credentials: "same-origin",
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
  const peer = match && match.names[1 - match.seat];
  const resultId = `friend-${matchId}`;
  const recordResult = runtime?.onLocalMatchResult;
  const storageOwner = runtime?.storage?.accountId;
  useEffect(() => {
    if (match?.status !== "finished" || snapshot.accountId !== account.current || storageOwner !== snapshot.accountId) return;
    recordResult?.({ id: resultId, mode: "casual", outcome: match.winner === match.seat ? "win" : "loss",
      playerDeckId: match.deckIds[match.seat], opponentDeckId: match.deckIds[1 - match.seat] });
  }, [recordResult, match, resultId, snapshot?.accountId, storageOwner]);
  return <section className="friend-match" aria-label="Private match">
    <a href="#profile" className="text-button">← Profile</a>
    <header className="library-heading"><h1>{peer ? `Match with ${peer}` : "Friend match"}</h1></header>
    {error && <p className="friend-error" role="alert">{error} <button onClick={refresh}>Refresh</button></p>}
    {actionError && match && <p className="friend-error" role="alert">{actionError}</p>}
    {needsLogin && <a className="primary-button" href="/app/account">Sign in or create account</a>}
    {!match && !error && <p role="status">Opening match…</p>}
    {match?.status === "invited" && <section className="friend-match-panel">
      <h2>{match.seat === 1 ? "Match invitation" : "Invitation sent"}</h2>
      <p>{match.seat === 1 ? `${peer} challenged you to a private match.` : `Waiting for ${peer} to accept…`}</p>
      <small>Private matches use the live rules preview. Some printed card effects are still being added.</small>
      {match.seat === 1 && <button className="primary-button" disabled={busy} onClick={() => send("accept")}>Accept challenge</button>}
      <button className="secondary-button" disabled={busy} onClick={() => send("close")}>{match.seat === 1 ? "Decline" : "Cancel invitation"}</button>
    </section>}
    {match?.status === "selecting" && <>
      <DeckSelection decks={decks} ownDeck={match.ownDeck} ready={match.ready[1-match.seat]}
        busy={busy} onLock={deckId => send("deck", { deckId })} />
      <button className="text-button" disabled={busy} onClick={() => send("close")}>Cancel match</button>
    </>}
    {match?.status === "playing" && <>
      <Board match={match} busy={busy} move={move => send("move", { move })} />
      {confirmConcede ? <div className="friend-actions"><button className="secondary-button" onClick={() => setConfirmConcede(false)}>Keep playing</button>
        <button className="secondary-button" disabled={busy} onClick={() => send("concede")}>Confirm concession</button></div>
        : <button className="text-button" onClick={() => setConfirmConcede(true)}>Concede match</button>}
    </>}
    {ended && <section className="friend-match-panel"><h2>{match.status === "closed" ? "Invitation closed" : match.winner === match.seat ? "Victory" : "Defeat"}</h2>
      <LastRoll roll={match.game?.lastRoll} />
      {match.game && <p>{match.names.map((name, i) => `${name}: ${match.game.players[i].vp} VP`).join(" · ")}</p>}
      {match.status === "finished" && storageOwner === snapshot.accountId && <><MatchRewards rewards={runtime?.getMatchRewards(resultId)} />
        <button className="secondary-button" onClick={() => runtime?.onEditMatchDeck(match.deckIds[match.seat], match.ownDeckSnapshot)}>Edit Deck</button></>}
      <a href="#profile" className="primary-button">Back to friends</a></section>}
  </section>;
}

export default function FriendMatch(props) { return <MatchSession key={props.matchId} {...props} />; }
