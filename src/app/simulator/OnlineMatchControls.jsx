"use client";

import { useEffect, useState } from "react";
import { cardsById, getCardImage } from "@/data/cards";

function AttackSummary({ roll }) {
  return <div className="online-roll">
    <strong>{cardsById[roll.attackerId]?.name} {roll.attackTotal}</strong>
    <span> vs. </span>
    <strong>{cardsById[roll.targetId]?.name} {roll.defenseTotal}</strong>
    <div>{roll.outcome}</div>
  </div>;
}

export function OnlineMatchStatus({ online, placing }) {
  const { match, peer, error, retry, clock } = online;
  const { game, seat } = match;
  const mine = game.turn === seat;
  const myTurn = (game.turnOwner ?? game.turn) === seat;
  const opening = mine && game.phase === "Setup";
  const placed = game.players[seat].board.length;
  const canBuild = opening && game.actions.some(({ action }) => action.type === "play");
  useEffect(() => {
    if (!canBuild || placing) return;
    const frame = requestAnimationFrame(() => {
      document.querySelector('[data-online-match] [data-setup-playable="true"]')
        ?.scrollIntoView({ behavior: "instant", block: "nearest", inline: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [canBuild, placing, placed]);
  return <>
    <div className="online-presence" data-active={mine}>
      {game.round > 0 && <strong className="online-round">Round {game.round}</strong>}
      <span role="status">{opening ? (canBuild ? `Your setup · ${game.players[seat].rp} RP` : "Ready to finish")
        : game.phase === "Setup" ? "Setup complete" : myTurn ? "Your turn" : `${peer}’s turn`}</span>{clock}
    </div>
    {game.phase === "Setup" && game.setupDone && <div className="online-peer-status" role="status">
      {game.setupDone[seat] ? `Waiting for ${peer}` : game.setupDone[1 - seat] ? `${peer} is ready` : "Both players can build now"}
    </div>}
    {opening && placed === 0 && !placing && <div className="online-setup-hint">
      <strong>Choose a Foundation</strong>
      <span>Spend up to 3 RP, then tap Finish setup.</span>
    </div>}
    {error && <div className="online-feedback" role="alert">{error} <button type="button" onClick={retry}>Refresh</button></div>}
  </>;
}

export function OnlineMatchMenu({ online }) {
  const { match, peer, busy, concede, move } = online;
  const [confirm, setConfirm] = useState(false);
  const { game } = match;
  const regenerate = game.actions.find(option => option.action.type === "setRegenerate");
  return <div className="online-menu">
    <strong>{match.kind === "ranked" ? "Ranked" : "Friendly"} · {peer}</strong>
    {game.lastRoll && <section aria-label="Last attack"><small>Last attack</small><AttackSummary roll={game.lastRoll} /></section>}
    {regenerate && <button type="button" disabled={busy} onClick={() => move(regenerate.action)}>{regenerate.label}</button>}
    <details>
      <summary>Match log</summary>
      <ol>{[...game.log].reverse().map((line, index) => <li key={index}>{line}</li>)}</ol>
    </details>
    {confirm ? <>
      <p role="status">{match.kind === "ranked" ? "Conceding counts as a ranked loss." : "This ends the match for both players."}</p>
      <button type="button" onClick={() => setConfirm(false)}>Keep playing</button>
      <button type="button" disabled={busy} onClick={concede}>Confirm concession</button>
    </> : <button type="button" onClick={() => setConfirm(true)}>Concede match</button>}
  </div>;
}

// These are decisions on private information available only to the active
// seat. They never require shipping the contents of a deck to the client.
export function OnlineDecision({ online, selection, onSelect, onCancel, onInspect }) {
  const { game } = online.match;
  const choices = selection?.options ?? game.actions.filter(({ action }) => ["effect", "discardExcess"].includes(action.type));
  if (!choices.length) return null;
  const peek = game.deckPeek;
  const excess = choices[0].action.type === "discardExcess";
  const title = selection?.targetSlotId ? "Use Ensnare?" : selection ? "Choose a sacrifice" : excess ? "Discard down to the hand limit"
    : peek ? `Look at ${peek.pile === "pals" ? "Pals" : "Foundation"}` : "Resolve card effect";
  return <div className="online-decision-layer">
    <section role="dialog" aria-label={title} className="online-decision">
      <h2>{title}</h2>
      {peek && <div data-online-peek="">
        {peek.cardIds.map((id, index) => <button type="button" key={index} onClick={() => onInspect(id)}
          aria-label={`Inspect ${cardsById[id]?.name}`}><img alt="" src={getCardImage(cardsById[id])} /></button>)}
      </div>}
      {choices.map((item, index) => <button type="button" key={index} data-online-choice=""
        disabled={online.busy} onClick={() => onSelect(item)}>{item.label}</button>)}
      {selection && <button type="button" onClick={onCancel}>Cancel</button>}
    </section>
  </div>;
}
