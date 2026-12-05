import { useEffect, useMemo, useRef, useState } from "react";
import { allCards, cardsById } from "@/data/cards";
import { getPrebuiltDeckById } from "@/data/decks/prebuiltDecks";
import masterSetList from "@/data/gallery-set-list.json";
import galleryImages from "@/data/gallery-images.json";
import { ADVENTURE_DECK_RULES } from "@/app/adventure/adventureDecks.mjs";
import { RARITY_ORDER } from "@/lib/setListData.mjs";
import { buildEditorLibrary, deckCounts, filterEditorLibrary, saveCustomDeck, validateCustomDeck } from "./customDecks.mjs";
import "./custom-deck-editor.css";

const library = buildEditorLibrary(allCards, masterSetList, galleryImages);
const cardTitles = new Map(library.map((item) => [item.card.id, item.title]));
const types = ["Creature", ...new Set(library.map((item) => item.type).sort())];
const emptyFilters = { scope: "owned", query: "", type: "", set: "", rarity: "", sort: "name-asc" };
const starter = getPrebuiltDeckById("coral-garden");
const { maxCopiesPerCard, deckSize } = ADVENTURE_DECK_RULES;

function CardFace({ item, loading }) {
  return item.image
    ? <img src={item.image} alt="" loading={loading} draggable="false" />
    : <span className="editor-art-missing">Artwork unavailable</span>;
}

function CardQuantity({ item, owned, inDeck, onChange, onClose }) {
  const ref = useRef(null);
  const [quantity, setQuantity] = useState("1");
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); opener?.focus?.({ preventScroll: true }); };
  }, []);
  const qty = Number(quantity);
  const valid = Number.isInteger(qty) && qty > 0;
  const canAdd = item.card.kind !== "condition" && valid && inDeck + qty <= maxCopiesPerCard;
  return <dialog ref={ref} className="app-modal editor-quantity-dialog" aria-labelledby="edit-card-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button type="button" className="modal-close" aria-label="Close" onClick={onClose}>×</button>
    <div className="editor-preview-art"><CardFace item={item} /></div>
    <div className="editor-quantity-controls">
      <h2 id="edit-card-title">{item.title}</h2>
      <p>{[item.type, item.set].filter(Boolean).join(" · ")}</p>
      {item.printings.length > 0 && <p>{item.printings.map((print) => `#${print.number}/${item.totalPrintings} ${print.rarity}`).join(" · ")}</p>}
      <div className="editor-inventory"><span><b>{owned}</b> owned</span><span><b>{inDeck} / {maxCopiesPerCard}</b> in deck</span></div>
      {item.card.kind === "condition" ? <><p>Condition cards belong to the shared Condition deck.</p>
        {inDeck > 0 && <button className="secondary-button" onClick={() => onChange(0)}>Remove from deck</button>}</> : <>
        <label className="editor-quantity-input" htmlFor="deck-card-quantity">Quantity</label>
        <div className="editor-quantity-stepper">
          <button aria-label="Decrease quantity" disabled={qty <= 1} onClick={() => setQuantity(String(Math.max(1, qty - 1)))}>−</button>
          <input id="deck-card-quantity" type="number" min="1" max={maxCopiesPerCard} step="1" inputMode="numeric" value={quantity}
            onChange={(event) => setQuantity(event.target.value)} />
          <button aria-label="Increase quantity" disabled={qty >= maxCopiesPerCard} onClick={() => setQuantity(String(Math.min(maxCopiesPerCard, qty + 1)))}>+</button>
        </div>
        {canAdd && inDeck + qty > owned && <p>Collect the missing copies to play this deck.</p>}
        <div className="editor-card-actions">
          <button className="primary-button" disabled={!canAdd} onClick={() => onChange(inDeck + qty)}>Add to deck</button>
          <button className="secondary-button" disabled={!valid || qty > inDeck} onClick={() => onChange(inDeck - qty)}>Remove from deck</button>
        </div>
      </>}
    </div>
  </dialog>;
}

function FilterSelect({ label, value, onChange, children }) {
  return <label className="editor-filter"><span>{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{children}</select></label>;
}

export default function CustomDeckEditor({ deck, collection, storage, onSave, onCancel }) {
  const [id] = useState(() => deck?.id ?? `custom-${crypto.randomUUID()}`);
  const [name, setName] = useState(deck?.name ?? "");
  const [counts, setCounts] = useState(() => deckCounts(deck?.cards ?? []));
  const [filters, setFilters] = useState(emptyFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const nameField = useRef(null);
  const entries = useMemo(() => Object.entries(counts).map(([cardId, quantity]) => ({cardId, quantity})), [counts]);
  const validation = useMemo(() => validateCustomDeck({ cards: entries }, collection.cards, cardsById), [entries, collection.cards]);
  const rows = useMemo(() => filterEditorLibrary(library, collection.cards, filters), [filters, collection.cards]);
  const total = validation.summary.totalCards;
  const status = validation.isValid ? "Ready to play" : "Draft";
  const activeFilters = [filters.type, filters.set, filters.rarity, filters.sort !== "name-asc"].filter(Boolean).length;

  function filter(key, value) {
    setFilters((previous) => ({ ...previous, [key]: value }));
  }
  function setQuantity(value) {
    const next = { ...counts };
    if (value > 0) next[selected.card.id] = value;
    else delete next[selected.card.id];
    setCounts(next);
    setSelected(null);
  }
  async function save() {
    if (!name.trim()) {
      setError("Enter a deck name to save.");
      nameField.current?.focus();
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = saveCustomDeck(storage, { id, name, cards: entries });
      await storage.flush();
      onSave(saved);
    } catch (cause) {
      setError(cause?.message || "Couldn’t save this deck. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return <section className="custom-deck-editor" aria-labelledby="editor-heading">
    <header className="editor-header"><button type="button" className="editor-back" onClick={onCancel}>‹ Decks</button>
      <h1 id="editor-heading">{deck ? "Edit deck" : "Create custom deck"}</h1></header>
    <div className="editor-deck-summary">
      <div className="editor-name-row"><label className="editor-name"><span>Deck name</span><input ref={nameField} maxLength="80" autoComplete="off" value={name} placeholder="Name your deck" onChange={(event) => { setName(event.target.value); setError(""); }} /></label>
        <button type="button" className="primary-button editor-save" disabled={saving} onClick={save}>{saving ? "Saving…" : "Save deck"}</button></div>
      {error && <p className="editor-error" role="alert">{error}</p>}
      <div className="editor-deck-progress"><strong>{total} / {deckSize} cards</strong><span>{status}</span>
        {total === 0 && <button className="editor-template" onClick={() => setCounts(deckCounts(starter.cards))}>Use starter cards</button>}</div>
      <details className="editor-deck-list"><summary>Deck list and rules</summary>
        {!validation.isValid && <ul className="editor-rule-issues">{validation.errors.map((text) => <li key={text}>{text}</li>)}</ul>}
        {entries.length > 0 && <ul className="editor-current-cards">{entries.map(({cardId, quantity}) =>
          <li key={cardId}>{cardTitles.has(cardId) ? <button onClick={() => setSelected(library.find((item) => item.card.id === cardId))}>{cardTitles.get(cardId)}<b>×{quantity}</b></button>
            : <button onClick={() => setCounts(Object.fromEntries(Object.entries(counts).filter(([id]) => id !== cardId)))}>Remove unavailable card · {cardId}<b>×{quantity}</b></button>}</li>)}</ul>}
      </details>
    </div>

    <div className="editor-library-header"><h2>Card library</h2>
      <div className="editor-scope" role="group" aria-label="Card ownership">
        <button aria-pressed={filters.scope === "owned"} onClick={() => filter("scope", "owned")}>Owned</button>
        <button aria-pressed={filters.scope === "all"} onClick={() => filter("scope", "all")}>All cards</button>
      </div></div>
    <div className="editor-library-filters">
      <label className="editor-filter editor-search"><span>Search</span><input type="search" placeholder="Card name" value={filters.query} onChange={(event) => filter("query", event.target.value)} /></label>
      <button className="editor-filter-toggle" aria-expanded={filtersOpen} aria-controls="editor-facets" onClick={() => setFiltersOpen(!filtersOpen)}>
        Filters &amp; sort{activeFilters > 0 && ` · ${activeFilters}`}
      </button>
      <div id="editor-facets" className={`editor-facets${filtersOpen ? " is-open" : ""}`}>
      <FilterSelect label="Type" value={filters.type} onChange={(value) => filter("type", value)}><option value="">All types</option>{types.map((type) => <option key={type}>{type}</option>)}</FilterSelect>
      <FilterSelect label="Set" value={filters.set} onChange={(value) => filter("set", value)}><option value="">All sets</option>{masterSetList.sets.map((set) => <option key={set.zone}>{set.title}</option>)}</FilterSelect>
      <FilterSelect label="Rarity" value={filters.rarity} onChange={(value) => filter("rarity", value)}><option value="">All rarities</option>{RARITY_ORDER.map((rarity) => <option key={rarity}>{rarity}</option>)}</FilterSelect>
      <FilterSelect label="Sort by" value={filters.sort} onChange={(value) => filter("sort", value)}>
        <option value="name-asc">Name A–Z</option><option value="name-desc">Name Z–A</option><option value="rarity-desc">Rare to common</option><option value="rarity-asc">Common to rare</option><option value="number">Number in set</option>
      </FilterSelect>
      </div>
    </div>
    <span className="editor-results-count" role="status">{rows.length} {rows.length === 1 ? "card" : "cards"}</span>
    {rows.length > 0 ? <div className="editor-card-grid">{rows.map((item) => <button type="button" className="editor-library-card" key={item.card.id} onClick={() => setSelected(item)}
      aria-label={`${item.title}, ${collection.cards[item.card.id] ?? 0} owned, ${counts[item.card.id] ?? 0} in deck`}>
      <span className="editor-card-art"><CardFace item={item} loading="lazy" />{counts[item.card.id] > 0 && <b>×{counts[item.card.id]}</b>}</span>
      <strong>{item.title}</strong><small>{item.printing ? `#${item.printing.number} · ${item.printing.rarity}` : item.type}</small>
    </button>)}</div> : <p className="editor-empty">No cards match these filters. <button onClick={() => setFilters({ ...emptyFilters, scope: filters.scope })}>Clear filters</button></p>}
    {selected && <CardQuantity item={selected} inDeck={counts[selected.card.id] ?? 0} owned={collection.cards[selected.card.id] ?? 0} onChange={setQuantity} onClose={() => setSelected(null)} />}
  </section>;
}
