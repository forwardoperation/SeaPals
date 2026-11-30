import { prebuiltDecks, getPrebuiltDeckById } from "@/data/decks/prebuiltDecks";
import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { Icon } from "./Icon.jsx";

const deckBox = (deck) => `/deck-boxes/${deck.id}.webp`;
const deckSize = (deck) => deck.cards.reduce((total, card) => total + card.quantity, 0);

export function PlayLobby({ deck, checkpoint, navigate }) {
  const saved = checkpoint?.state;
  const savedDeck = saved && getPrebuiltDeckById(saved.selectedDeckId);
  return <section className="match-lobby" aria-labelledby="lobby-deck">
    <button className="deck-stage" aria-label={`Choose a deck, current deck ${deck.name}`} onClick={() => navigate("decks")}>
      <span className="deck-plinth" aria-hidden="true"><i /></span>
      <img className="lobby-box" key={deck.id} src={deckBox(deck)} alt="" draggable="false" />
    </button>
    <div className="lobby-controls">
      <div className="deck-label"><Icon name="decks" />Active deck</div>
      <h1 id="lobby-deck">{deck.name}</h1>
      <div className="deck-actions"><span>{deckSize(deck)} cards</span><button onClick={() => navigate("decks")}><Icon name="swap" />Change deck</button></div>
      <div className="match-controls">
        <div className="opponent-row"><Icon name="computer" /><span>{saved ? "Match in progress" : "Vs. computer"}</span>
          {saved && <small>{savedDeck?.id !== deck.id && savedDeck ? savedDeck.name : saved.round > 0 ? `Round ${saved.round}` : "Setup"}</small>}
        </div>
        <button className="match-play" onClick={() => navigate("play")}><Icon name="play" />{saved ? "Resume match" : "Play match"}</button>
        <button className="match-setup" onClick={() => navigate("setup")}><Icon name="tune" />Match setup</button>
      </div>
    </div>
  </section>;
}

export function DeckPicker({ activeDeck, onSelect }) {
  return <section className="library-view" aria-labelledby="decks-title">
    <header className="library-heading"><h1 id="decks-title">Decks</h1><span>{prebuiltDecks.length} decks</span></header>
    <div className="deck-grid">{prebuiltDecks.map((deck) => {
      const active = deck.id === activeDeck.id;
      return <button className="deck-option" key={deck.id} aria-label={`Use ${deck.name}`} aria-pressed={active} onClick={() => onSelect(deck)}>
        <span className="deck-thumbnail"><img src={deckBox(deck)} alt="" draggable="false" /></span>
        <span className="deck-caption"><strong>{deck.name}</strong><small>{deck.id === "open-ocean-hunt" ? "Pelagic Zone · " : ""}{deckSize(deck)} cards</small></span>
        {active && <span className="deck-selected"><Icon name="check" />Active</span>}
      </button>;
    })}</div>
  </section>;
}

export function LessonLibrary({ progress, navigate }) {
  return <section className="library-view" aria-labelledby="learn-title">
    <header className="library-heading"><h1 id="learn-title">Learn</h1><span>{progress.completedLessonIds.length} / {SIMULATOR_V2_LESSONS.length} complete</span></header>
    <div className="lesson-list">{SIMULATOR_V2_LESSONS.map((lesson) => {
      const complete = progress.completedLessonIds.includes(lesson.id);
      return <button key={lesson.id} onClick={() => navigate(`lesson/${lesson.id}`)}>
        <span className="lesson-index">{complete ? <Icon name="check" /> : lesson.number}</span>
        <span className="lesson-info"><strong>{lesson.title}</strong><small>{lesson.duration}{complete && " · Completed"}</small></span>
        <Icon name="chevron" />
      </button>;
    })}</div>
    <button className="rule-link" onClick={() => navigate("rules")}><Icon name="learn" />Rulebook<Icon name="chevron" /></button>
  </section>;
}
