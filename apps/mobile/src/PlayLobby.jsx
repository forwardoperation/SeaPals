import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { prebuiltDecks, getPlayableDeckById } from "@/data/decks/prebuiltDecks";
import { cardsById, getCardImage } from "@/data/cards";
import galleryImages from "@/data/gallery-images.json";
import cardBack from "../../../scripts/assets/homepage-tabletop/card-back.webp";
import { getDeckAnalytics } from "@/lib/decks/deckAnalytics";
import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { getOpponentDifficultyProfile } from "@/app/simulator/opponentDifficultyRules.mjs";
import { deckProgress } from "./progression.mjs";
import { Icon } from "./Icon.jsx";
import "./deck-library.css";

const publishedArt = new Set(galleryImages.cards
  .filter((image) => image.sourceStatus === "figma-export" && !image.hidden && !image.prerelease)
  .map((image) => image.src));

export function deckArtwork(deck) {
  if (!deck.custom) return `${import.meta.env.BASE_URL}deck-boxes/${deck.id}.webp`;
  const illustrated = deck.cards.map(({ cardId }) => cardsById[cardId])
    .filter((card) => card && publishedArt.has(getCardImage(card)?.split("?")[0]));
  const cover = illustrated.find((card) => card.kind === "creature") ?? illustrated[0];
  return cover ? getCardImage(cover) : cardBack;
}
const deckSize = (deck) => deck.cards.reduce((total, card) => total + card.quantity, 0);
const PROFILE_DURATION_MS = 360;

function DeckProfile({ cards, reducedMotion }) {
  const traits = useMemo(() => getDeckAnalytics(cards).traitBars, [cards]);
  const [scores, setScores] = useState(() => traits.map(({ value }) => value));
  const currentScores = useRef(scores);

  useLayoutEffect(() => {
    const from = currentScores.current;
    const to = traits.map(({ value }) => value);
    if (to.every((value, index) => value === from[index])) return;

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const started = performance.now();
    let frame;

    function advance(now) {
      const elapsed = Math.max(0, now - started);
      const progress = reducedMotion || motionPreference.matches ? 1 : Math.min(1, elapsed / PROFILE_DURATION_MS);
      const eased = 1 - (1 - progress) ** 3;
      if (progress > 0) {
        const next = progress === 1 ? to : from.map((value, index) => value + (to[index] - value) * eased);
        currentScores.current = next;
        setScores(next);
      }
      if (progress < 1) frame = requestAnimationFrame(advance);
    }

    advance(started);
    return () => cancelAnimationFrame(frame);
  }, [traits, reducedMotion]);

  return <dl className="deck-profile" aria-label="Performance profile">
    {traits.map(({ label, value }, index) => (
      <div key={label}>
        <dt>{label}</dt>
        <dd>
          <span className="profile-track" aria-hidden="true"><i style={{ width: `${scores[index]}%` }} /></span>
          <span className="sr-only">{value}%</span>
        </dd>
      </div>
    ))}
  </dl>;
}

export function PlayLobby({ deck, opponentDeck, availableDecks, customDecks, deckValidations, choosingOpponent, difficulty, checkpoint, reducedMotion, onBrowse, onNext, onBack, onPlay, navigate }) {
  const active = choosingOpponent ? opponentDeck : deck;
  const choices = choosingOpponent ? prebuiltDecks : [...availableDecks, ...customDecks];
  const index = choices.findIndex((entry) => entry.id === active.id);
  const adjacent = (offset) => choices[(index + offset + choices.length) % choices.length];
  const previous = adjacent(-1);
  const next = adjacent(1);
  const step = choosingOpponent ? "Choose opponent’s deck" : "Choose your deck";
  const validation = deckValidations.get(active.id);
  const draft = validation?.isValid === false;
  const saved = checkpoint?.state;
  const savedDeck = saved && (saved.localMatch?.playerDeckSnapshot ?? getPlayableDeckById(saved.selectedDeckId));
  const stage = useRef(null);
  const gesture = useRef(null);
  const previousStep = useRef(choosingOpponent);
  const [motion, setMotion] = useState(null);

  useEffect(() => {
    for (const neighbor of [previous, next]) {
      const image = new Image();
      image.src = deckArtwork(neighbor);
    }
  }, [previous, next]);

  useEffect(() => {
    if (previousStep.current !== choosingOpponent) {
      previousStep.current = choosingOpponent;
      stage.current?.focus({ preventScroll: true });
    }
  }, [choosingOpponent]);

  function browse(offset) {
    setMotion({ leaving: active, backwards: offset < 0 });
    onBrowse(offset < 0 ? previous : next);
  }

  function pickDeck(id) {
    if (id === "new") return navigate("deck/new");
    const selectedIndex = choices.findIndex((entry) => entry.id === id);
    if (selectedIndex < 0 || selectedIndex === index) return;
    setMotion({ leaving: active, backwards: selectedIndex < index });
    onBrowse(choices[selectedIndex]);
  }

  function changeStep(backwards) {
    setMotion({ leaving: active, backwards });
    if (backwards) onBack();
    else onNext();
  }

  function startSwipe(event) {
    if (!event.isPrimary || event.button !== 0 || event.target.closest("button")) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function finishSwipe(event) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    gesture.current = null;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.3) browse(dx < 0 ? 1 : -1);
  }

  return <section className="match-lobby" aria-labelledby="lobby-deck">
    <div className="deck-gallery">
      <div className="deck-stage" ref={stage} role="group" aria-roledescription="carousel" aria-label={step} aria-describedby="lobby-deck" tabIndex={0}
        onPointerDown={startSwipe} onPointerUp={finishSwipe} onPointerCancel={() => { gesture.current = null; }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          browse(event.key === "ArrowLeft" ? -1 : 1);
        }}>
        <span className="deck-plinth" aria-hidden="true"><i /></span>
        <div key={`${step}-${active.id}`} className={`deck-art${motion?.backwards ? " deck-art-backwards" : ""}`}>
          {motion && motion.leaving.id !== active.id && <img className="lobby-box box-leaving" src={deckArtwork(motion.leaving)} alt="" draggable="false" />}
          <img className={`lobby-box${motion ? " box-entering" : ""}`} src={deckArtwork(active)} alt="" draggable="false" onAnimationEnd={() => setMotion(null)} />
        </div>
        {choices.length > 1 && <><button className="deck-arrow deck-prev" aria-label="Previous deck" onClick={() => browse(-1)}><Icon name="chevron" /></button>
        <button className="deck-arrow deck-next" aria-label="Next deck" onClick={() => browse(1)}><Icon name="chevron" /></button></>}
      </div>
      <div className="deck-pagination" aria-hidden="true">{choices.length <= 14
        ? choices.map((entry) => <i key={entry.id} className={entry.id === active.id ? "current" : ""} />)
        : <span>{index + 1} / {choices.length}</span>}</div>
    </div>
    <div className="lobby-controls">
      <div className="lobby-heading-row">
        <div className="deck-label"><Icon name={choosingOpponent ? "computer" : "decks"} />{step}</div>
        {!choosingOpponent && <label className="lobby-deck-list">
          My decks<Icon name="chevron" />
          <select aria-label="My decks" value={active.id} onChange={(event) => pickDeck(event.target.value)}>
            {customDecks.length > 0 && <optgroup label="Custom decks">{customDecks.map((entry) =>
              <option key={entry.id} value={entry.id}>{entry.name}{deckValidations.get(entry.id).isValid ? "" : " · Draft"}</option>
            )}</optgroup>}
            <optgroup label="Complete decks">{availableDecks.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</optgroup>
            <option value="new">Create custom deck…</option>
          </select>
        </label>}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <div key={`${step}-${active.id}`} className={motion ? "deck-details-entering" : undefined}>
          <h1 id="lobby-deck">{active.name}</h1>
          <span className="sr-only">Deck {index + 1} of {choices.length}</span>
        </div>
      </div>
      <DeckProfile cards={active.cards} reducedMotion={reducedMotion} />
      <div className="match-controls">
        <div className="opponent-row">
          <Icon name={choosingOpponent || draft ? "decks" : "computer"} />
          {draft ? <span><strong>Draft</strong> · {validation.errors[0]}</span> : choosingOpponent ? <span>Your deck <strong>{deck.name}</strong></span> : <span>Vs. computer · <strong>{getOpponentDifficultyProfile(difficulty).label}</strong></span>}
        </div>
        {draft ? (
          <button className="match-play" onClick={() => navigate(`deck/${active.id}`)}>Edit draft<Icon name="arrow" /></button>
        ) : <>
          <button className="match-play" onClick={choosingOpponent ? onPlay : () => changeStep(false)}>
            {choosingOpponent ? <><Icon name="play" />Play match</> : <>Choose opponent<Icon name="arrow" /></>}
          </button>
          <div className={`lobby-tools${choosingOpponent || active.custom ? " with-back" : ""}`}>
            {choosingOpponent && <button className="match-back" onClick={() => changeStep(true)}><Icon name="chevron" />Back</button>}
            {active.custom && <button className="match-back" onClick={() => navigate(`deck/${active.id}`)}>Edit deck</button>}
            <button className="match-setup" onClick={() => navigate("setup")}><Icon name="tune" />Match setup</button>
          </div>
        </>}
      </div>
      {savedDeck && <button className="lobby-resume" onClick={() => navigate("play")} aria-label="Resume match" aria-describedby="resume-deck">
        <Icon name="play" /><span>Resume match</span><small id="resume-deck">{savedDeck.name} · {saved.round > 0 ? `Round ${saved.round}` : "Setup"}</small><Icon name="chevron" />
      </button>}
    </div>
  </section>;
}

export function DeckPicker({ activeDeck, collection, onTemplate, onSelect, customDecks = [], playableCustomDecks = [], onCreate, onEdit }) {
  const playableIds = new Set(playableCustomDecks.map(({ id }) => id));
  return <section className="library-view" aria-labelledby="decks-title">
    <header className="library-heading deck-library-heading"><h1 id="decks-title">Decks</h1><button className="primary-button" onClick={onCreate}>Create custom deck</button></header>
    <div className="deck-grid">{[...customDecks, ...prebuiltDecks].map((deck) => {
      const active = deck.id === activeDeck.id;
      const progress = !deck.custom && deckProgress(deck, collection.cards);
      const locked = progress && !progress.ready;
      const draft = deck.custom && !playableIds.has(deck.id);
      return <div className="deck-library-item" key={deck.id}>
        <button className="deck-option" aria-label={`${locked ? "View template for" : draft ? "Edit draft" : "Use"} ${deck.name}`} aria-pressed={draft || locked ? undefined : active} onClick={() => locked ? onTemplate(deck) : draft ? onEdit(deck) : onSelect(deck)}>
          <span className="deck-thumbnail"><img src={deckArtwork(deck)} alt="" draggable="false" /></span>
          <span className="deck-caption"><strong>{deck.name}</strong><small>{locked ? progress.filled + " / " + progress.size + " · View template" : <>{draft ? "Draft · " : deck.custom ? "Custom · " : deck.id === "open-ocean-hunt" ? "Pelagic Zone · " : ""}{deckSize(deck)} cards</>}</small>{locked && <progress value={progress.filled} max={progress.size} />}</span>
          {active && !draft && <span className="deck-selected"><Icon name="check" />Active</span>}
        </button>
        {deck.custom && !draft && <button className="deck-library-edit" onClick={() => onEdit(deck)} aria-label={`Edit ${deck.name}`}>Edit deck</button>}
      </div>;
    })}</div>
  </section>;
}

export function LessonLibrary({ progress, navigate }) {
  const nextLesson = SIMULATOR_V2_LESSONS.find(lesson => !progress.completedLessonIds.includes(lesson.id));
  return <section className="library-view" aria-labelledby="learn-title">
    <header className="library-heading"><h1 id="learn-title">Learn</h1><span>{progress.completedLessonIds.length} / {SIMULATOR_V2_LESSONS.length} complete</span></header>
    <div className="lesson-list">{SIMULATOR_V2_LESSONS.map((lesson) => {
      const complete = progress.completedLessonIds.includes(lesson.id);
      return <button key={lesson.id} aria-current={lesson.id === nextLesson?.id ? "step" : undefined} onClick={() => navigate(`lesson/${lesson.id}`)}>
        <span className="lesson-index">{complete ? <Icon name="check" /> : lesson.number}</span>
        <span className="lesson-info"><strong>{lesson.title}</strong><small>{lesson.duration}{complete ? " · Completed" : lesson.id === nextLesson?.id ? " · Up next" : ""}</small></span>
        <Icon name="chevron" />
      </button>;
    })}</div>
    <button className="rule-link" onClick={() => navigate("rules")}><Icon name="learn" />Rulebook<Icon name="chevron" /></button>
  </section>;
}
