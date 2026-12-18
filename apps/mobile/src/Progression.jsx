import { useState } from "react";
import { cardsById, getCardImage } from "@/data/cards";
import { STARTERS, collectionBadges, deckProgress } from "./progression.mjs";
import { SHOP_BY_ID } from "./digitalShop.mjs";
import { deckArtwork } from "./PlayLobby.jsx";
import { Icon } from "./Icon.jsx";
import "./progression.css";

export function StarterChoice({ onChoose, saveError, onRetry }) {
  const [selected, setSelected] = useState(null);
  const [pending, setPending] = useState(false);
  return <main className="mobile-app starter-choice">
    <img className="starter-logo" alt="SeaRealm" src="/images/brand/searealm-tcg-logo.png" />
    <h1>Choose your first deck</h1>
    <p>Pick one free deck to keep. You can face all seven right away and collect the others as you play.</p>
    <div className="starter-options" role="group" aria-label="Starting decks">
      {STARTERS.map(({ id, deck, style, hint }) =>
        <button key={id} type="button" aria-pressed={selected === id} disabled={pending} onClick={() => setSelected(id)}>
          <img src={deckArtwork(deck)} alt="" draggable="false" />
          <span><small>{style}</small><strong>{deck.name}</strong>{hint}</span>
          {selected === id && <Icon name="check" />}
        </button>)}
    </div>
    {saveError ? <div role="alert"><p>Your choice hasn’t saved yet. Keep the app open.</p>
      <button className="primary-button" onClick={onRetry}>Retry saving</button></div> :
      <button className="primary-button" disabled={!selected || pending} onClick={() => { setPending(true); onChoose(selected); }}>
        {pending ? "Saving…" : selected ? "Keep " + STARTERS.find(s => s.id === selected).deck.name : "Pick a deck above"}
        <Icon name="arrow" />
      </button>}
    <small>60 cards and a welcome Dive Pack</small>
  </main>;
}

export function DeckTemplate({ deck, collection, onShop, onUse, onFace, onCollect }) {
  const progress = deckProgress(deck, collection.cards);
  return <section className="deck-template">
    <a className="choices-back" href="#decks"><Icon name="chevron" /> Decks</a>
    <div className="template-summary">
      <img src={deckArtwork(deck)} alt="" />
      <div><h1>{deck.name}</h1>
        <strong>{progress.filled} / {progress.size} cards</strong>
        <progress aria-label="Deck completion" max={progress.size} value={progress.filled} />
        {progress.ready ? <button className="primary-button" onClick={onUse}>Use this deck</button> :
          <button className="secondary-button" onClick={onFace}>Play against it</button>}
      </div>
    </div>
    {progress.ready ? <p>You have every copy. This deck is ready to play!</p> : <>
      <button type="button" className="primary-button collect-goal" onClick={() => onCollect(deck.id)}>Collect for this deck<Icon name="arrow" /></button>
      <h2>Still needed</h2>
      <p>Earn Dive Packs or choose a card with credits. Your cards count toward every deck that uses them.</p>
      <div className="template-pieces">{progress.missing.map(({ cardId, have, quantity, need }) =>
        <button key={cardId} onClick={() => onShop(cardId)}>
          <img src={getCardImage(cardsById[cardId])} loading="lazy" alt="" />
          <span><strong>{SHOP_BY_ID.get(cardId).label}</strong><small>{have} / {quantity} owned · Need {need}</small></span>
          <b>{SHOP_BY_ID.get(cardId).price} cr.</b><Icon name="chevron" />
        </button>)}</div>
    </>}
  </section>;
}

export function BadgeShelf({ collection, lessons, matches }) {
  const badges = collectionBadges(collection, lessons, matches);
  return <section className="badge-shelf" aria-label="Badges">
    <h2>Badges <small>{badges.filter(b => b.earned).length} / {badges.length} earned</small></h2>
    <div>{badges.map(({ name, goal, current, target, icon, route, earned }) =>
      <a href={"#" + route} key={name} data-earned={earned}>
        <span className="badge-medal"><Icon name={icon} /></span>
        <strong>{name}</strong><small>{goal}</small>
        <progress aria-label={name} value={current} max={target} />
        <b>{earned ? "Earned" : current + " / " + target}</b>
      </a>)}</div>
  </section>;
}
