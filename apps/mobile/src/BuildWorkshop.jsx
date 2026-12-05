import { useState } from "react";
import { cardsById, getCardImage } from "@/data/cards";
import { ADVENTURE_DECK_RULES } from "@/app/adventure/adventureDecks.mjs";
import { createBuildDeckSnapshot } from "@/app/simulator/standaloneDeck.mjs";
import { Icon } from "./Icon.jsx";
import "./build-workshop.css";

// These creatures are available in the printed prebuilt decks. The workshop
// lends three different creatures outside the base list without granting cards.
const SIDEBOARD = ["blue-tang", "picasso-triggerfish", "cleaner-shrimp", "owlfish", "giant-isopod", "mahi-mahi"];
const storageKey = (id) => `searealm.workshop.v1.${id}`;
const byName = (a, b) => cardsById[a].name.localeCompare(cardsById[b].name);
const toCounts = (entries) => Object.fromEntries(entries.map(({ cardId, quantity }) => [cardId, quantity]));

function cardPool(deck, collection) {
  const base = toCounts(deck.cards);
  const available = { ...base };
  for (const [id, owned] of Object.entries(collection.cards)) {
    const card = Object.hasOwn(cardsById, id) && cardsById[id];
    if (card && card.kind !== "condition" && owned > 0) {
      available[id] = Math.max(available[id] ?? 0, owned);
    }
  }
  const loaners = SIDEBOARD.filter((id) => !base[id]).slice(0, 3);
  for (const id of loaners) available[id] = Math.max(available[id] ?? 0, 1);
  return available;
}

function snapshotFor(deck, cards, pool) {
  return createBuildDeckSnapshot({ id: deck.id, name: `${deck.name} · Workshop`, cards }, pool, cardsById);
}

export function readWorkshopSnapshot(storage, activeDeck, collection) {
  try {
    const raw = storage.getItem(storageKey(activeDeck.id));
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (draft?.baseId !== activeDeck.id) return null;
    return snapshotFor(activeDeck, draft.cards, cardPool(activeDeck, collection));
  } catch {
    return null;
  }
}

function CardSelector({ label, value, onChange, options, quantityLabel, detail }) {
  const card = cardsById[value];
  return <div className="workshop-slot">
    <label><span>{label}</span>
      <select value={value} disabled={!options.length} onChange={(event) => onChange(event.target.value)}>
        {!options.length && <option value="">No cards available</option>}
        {options.map((id) => <option key={id} value={id}>{cardsById[id].name}</option>)}
      </select>
    </label>
    <div className="workshop-art">{card && <img src={getCardImage(card)} alt={`${card.name} card`} />}</div>
    <small>{quantityLabel}</small>
    {detail && <small className="workshop-loan">{detail}</small>}
  </div>;
}

function Editor({ activeDeck, collection, storage, onBattle }) {
  const [cards, setCards] = useState(() => toCounts(
    readWorkshopSnapshot(storage, activeDeck, collection)?.cards ?? activeDeck.cards
  ));
  const [outgoing, setOutgoing] = useState("");
  const [incoming, setIncoming] = useState("");
  const [status, setStatus] = useState("");
  const pool = cardPool(activeDeck, collection);
  const removeOptions = Object.keys(cards).sort(byName);
  const removeId = cards[outgoing] ? outgoing : removeOptions[0];
  const addOptions = Object.keys(pool).filter((id) =>
    id !== removeId && (cards[id] ?? 0) < Math.min(ADVENTURE_DECK_RULES.maxCopiesPerCard, pool[id])
  ).sort(byName);
  const addId = addOptions.includes(incoming) ? incoming : addOptions[0] ?? "";
  const isLoan = addId && !collection.cards[addId] && !activeDeck.cards.some(({ cardId }) => cardId === addId);
  const total = Object.values(cards).reduce((sum, count) => sum + count, 0);

  function save(next) {
    const snapshot = snapshotFor(activeDeck, next, pool);
    storage.setItem(storageKey(activeDeck.id), JSON.stringify({ baseId: activeDeck.id, cards: next }));
    return snapshot;
  }

  function swapCards() {
    if (!removeId || !addId) return;
    const next = { ...cards, [removeId]: cards[removeId] - 1, [addId]: (cards[addId] ?? 0) + 1 };
    if (!next[removeId]) delete next[removeId];
    try {
      save(next);
      setCards(next);
      setStatus(`Swapped ${cardsById[removeId].name} for ${cardsById[addId].name}.`);
    } catch (error) {
      setStatus(error.message);
    }
  }

  function chooseOpponent() {
    try {
      onBattle(save(cards));
    } catch (error) {
      setStatus(error.message);
    }
  }

  return <section className="build-workshop" aria-labelledby="workshop-title">
    <header className="library-heading"><h1 id="workshop-title">Deck workshop</h1></header>
    <div className="workshop-deck">
      <div><span>Base deck</span><h2>{activeDeck.name}</h2></div>
      <strong>{total} cards</strong>
    </div>
    <div className="workshop-pair">
      <CardSelector label="Card to remove" value={removeId} onChange={setOutgoing} options={removeOptions}
        quantityLabel={`${cards[removeId]} in deck`} />
      <CardSelector label="Card to add" value={addId} onChange={setIncoming} options={addOptions}
        quantityLabel={addId ? `${pool[addId] - (cards[addId] ?? 0)} available` : ""}
        detail={isLoan ? "Workshop loan" : ""} />
    </div>
    <div className="workshop-actions">
      <button type="button" className="workshop-swap" disabled={!addId} onClick={swapCards}><Icon name="swap" />Swap cards</button>
      <button type="button" className="workshop-battle" onClick={chooseOpponent}>Choose opponent<Icon name="arrow" /></button>
    </div>
    <p className="workshop-status" role="status">{status}</p>
    <details className="workshop-list"><summary>Deck list <Icon name="chevron" /></summary>
      <ul>{removeOptions.map((id) => <li key={id}><span>{cardsById[id].name}</span><b>×{cards[id]}</b></li>)}</ul>
    </details>
  </section>;
}

export default function BuildWorkshop(props) {
  return <Editor key={props.activeDeck.id} {...props} />;
}
