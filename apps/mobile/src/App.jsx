import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { allCards, cardsById, getCardImage } from "@/data/cards";
import { DEFAULT_PREBUILT_DECK_ID, getPlayableDeckById, getPrebuiltDeckById, prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { getPlayableSimulatorCheckpoint } from "@/app/simulator/playableSimulatorCheckpoint.js";
import { Icon } from "./Icon.jsx";
import { PlayLobby, DeckPicker, LessonLibrary } from "./PlayLobby.jsx";
import { SIMULATOR_V2_LESSONS, SIMULATOR_V2_LESSON_PROGRESS_KEY, parseSimulatorV2LessonProgress } from "@/app/simulator/simulatorV2Lessons.mjs";
import { CORE_RULES } from "@/lib/rulesAssistant.mjs";
import { COLLECTION_KEY, CARDS_PER_PACK, readCollection, grantPack, openPack, deviceRandom } from "./collection.mjs";

const Simulator = lazy(() => import("@/app/simulator/SimulatorV2Experience.jsx"));
const STARTER = prebuiltDecks.find((deck) => deck.id === "coral-garden");
const PACK_POOL = [...new Set(prebuiltDecks.flatMap((deck) => deck.cards.map(({ cardId }) => cardId)))].filter((id) => cardsById[id]);
const LESSONS = new Map(SIMULATOR_V2_LESSONS.map((lesson) => [lesson.id, lesson]));
const SETTINGS_KEY = "searealm.settings.v1";
const ACTIVE_DECK_KEY = "searealm.active-deck.v1";
const OPPONENT_DECK_KEY = "searealm.opponent-deck.v1";
const TABS = [
  { route: "home", label: "Play", icon: "play" },
  { route: "decks", label: "Decks", icon: "decks" },
  { route: "learn", label: "Learn", icon: "learn" },
  { route: "collection", label: "Collection", icon: "collection" },
];
const ROUTES = new Set([...TABS.map((tab) => tab.route), "opponent", "settings", "rules", "play", "setup"]);
function currentRoute() {
  const route = window.location.hash.slice(1);
  if (route.startsWith("lesson/")) return LESSONS.has(route.slice(7)) ? route : "learn";
  return ROUTES.has(route) ? route : "home";
}
function navigate(route) { window.location.hash = route; }
function openLearn() { navigate("learn"); }

function CardArt({ id, className = "", ...props }) {
  const card = cardsById[id];
  return <img className={className} src={getCardImage(card)} alt={card?.name ?? "SeaRealm card"} draggable="false" {...props} />;
}

function Modal({ title, onClose, children, className = "" }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    dialog.showModal();
    return () => { dialog.close(); previous?.focus?.(); };
  }, []);
  return <dialog ref={ref} className={`app-modal ${className}`} aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button className="modal-close" onClick={onClose} aria-label="Close">×</button>
    {children}
  </dialog>;
}

export default function App({ storage }) {
  const [route, setRoute] = useState(currentRoute);
  const [customSetupVisible, setCustomSetupVisible] = useState(() => currentRoute() === "setup");
  const [activeDeck, setActiveDeck] = useState(() => getPrebuiltDeckById(storage.getItem(ACTIVE_DECK_KEY)) ?? STARTER);
  const [opponentDeck, setOpponentDeck] = useState(() => getPrebuiltDeckById(storage.getItem(OPPONENT_DECK_KEY)) ?? getPrebuiltDeckById(DEFAULT_PREBUILT_DECK_ID));
  const [showReplaceMatch, setShowReplaceMatch] = useState(false);
  const newMatchRequest = useRef(false);
  function selectDeck(deck) {
    storage.setItem(ACTIVE_DECK_KEY, deck.id);
    setActiveDeck(deck);
  }
  function selectOpponent(deck) {
    storage.setItem(OPPONENT_DECK_KEY, deck.id);
    setOpponentDeck(deck);
  }
  function startMatch() {
    setShowReplaceMatch(false);
    newMatchRequest.current = true;
    navigate("play");
  }
  const [collection, setCollection] = useState(() => {
    let value = grantPack(readCollection(storage.getItem(COLLECTION_KEY), STARTER.cards), "welcome", "Welcome to SeaRealm");
    const progress = parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
    for (const id of progress.completedLessonIds) value = grantPack(value, `lesson:${id}`, LESSONS.get(id)?.title ?? "Lesson complete");
    return value;
  });
  // Keep the drawn cards for every save retry. Publish them when storage confirms the write.
  const stagedCollection = useRef(collection);
  const [settings, setSettings] = useState(() => {
    try {
      const value = JSON.parse(storage.getItem(SETTINGS_KEY) ?? "{}");
      return { reducedMotion: value.reducedMotion === true || window.matchMedia("(prefers-reduced-motion: reduce)").matches, textSpeed: ["normal", "fast", "instant"].includes(value.textSpeed) ? value.textSpeed : "normal" };
    } catch { return { reducedMotion: false, textSpeed: "normal" }; }
  });
  const [saveError, setSaveError] = useState(storage.getError());
  const [message, setMessage] = useState("");
  const [revealed, setRevealed] = useState(null);
  const [inspected, setInspected] = useState(null);
  const [search, setSearch] = useState("");
  const [pendingPackId, setPendingPackId] = useState(null);

  useEffect(() => {
    const update = () => {
      const nextRoute = currentRoute();
      if (nextRoute !== "play") newMatchRequest.current = false;
      setShowReplaceMatch(false);
      setCustomSetupVisible(nextRoute === "setup");
      setRoute(nextRoute);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  useEffect(() => {
    const unsubscribe = storage.subscribe((error) => {
      setSaveError(error);
      if (!error) setCollection(stagedCollection.current);
    });
    storage.setItem(COLLECTION_KEY, JSON.stringify(stagedCollection.current));
    return unsubscribe;
  }, [storage]);
  useEffect(() => {
    const savedPack = collection.packs[pendingPackId];
    if (!pendingPackId || !savedPack?.cardIds) return;
    if (currentRoute() === "collection") setRevealed(savedPack);
    setPendingPackId(null);
  }, [collection, pendingPackId]);
  useEffect(() => { storage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }, [settings, storage]);
  useEffect(() => {
    document.documentElement.dataset.reducedMotion = String(settings.reducedMotion);
  }, [settings.reducedMotion]);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 5500);
    return () => clearTimeout(timer);
  }, [message]);

  const onLessonComplete = useCallback((id) => {
    const lesson = LESSONS.get(id);
    if (!lesson) return;
    const next = grantPack(stagedCollection.current, `lesson:${id}`, lesson.title ?? "Lesson complete");
    if (next === stagedCollection.current) return;
    stagedCollection.current = next;
    storage.setItem(COLLECTION_KEY, JSON.stringify(next));
    setMessage("Lesson complete! A discovery pack is waiting in your collection.");
  }, [storage]);
  const runtime = useMemo(() => ({
    storage,
    consumeNewMatchRequest: () => {
      const requested = newMatchRequest.current;
      newMatchRequest.current = false;
      return requested;
    },
    onHome: () => navigate("home"),
    onLessonComplete,
    onSelectLesson: (id) => navigate(`lesson/${id}`),
    onCustomSetupVisibilityChange: setCustomSetupVisible,
    onMatchStart: () => {
      setCustomSetupVisible(false);
      if (currentRoute() === "setup") window.history.replaceState(window.history.state, "", "#play");
    },
    accessibilitySettings: settings,
  }), [storage, onLessonComplete, settings]);

  function revealPack(id) {
    if (pendingPackId) return;
    try {
      const next = openPack(stagedCollection.current, id, PACK_POOL, deviceRandom);
      if (next === stagedCollection.current) return;
      stagedCollection.current = next;
      setPendingPackId(id);
      storage.setItem(COLLECTION_KEY, JSON.stringify(next));
    } catch {
      setMessage("Your pack couldn’t open. Please try again.");
    }
  }

  const unopened = Object.entries(collection.packs).filter(([, pack]) => !pack.cardIds);
  const latestPack = Object.values(collection.packs).filter((pack) => pack.cardIds).at(-1);
  const owned = allCards.filter((card) => collection.cards[card.id] > 0);
  const shown = owned.filter((card) => card.name.toLowerCase().includes(search.toLowerCase()));
  const progress = parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
  const choosingOpponent = route === "opponent";
  const inLobby = route === "home" || choosingOpponent;
  const checkpoint = useMemo(() => inLobby ? getPlayableSimulatorCheckpoint(storage) : null, [inLobby, storage]);
  const lessonId = route.startsWith("lesson/") ? route.slice(7) : null;
  const playing = route === "play" || route === "setup" || Boolean(lessonId);
  const showMenuOcean = !playing || customSetupVisible;

  return <>
    {showMenuOcean && <picture className="menu-ocean" aria-hidden="true">
      <source media="(max-width: 700px)" srcSet="/images/backgrounds/ocean-dive-floor-mobile.webp" />
      <img src="/images/backgrounds/ocean-dive-floor.webp" alt="" />
    </picture>}
    {saveError ? <div className="save-alert" role="alert">{pendingPackId ? "Your pack hasn’t saved yet. Keep the app open and retry to see your cards." : "Your latest progress hasn’t saved yet. Keep the app open."} <button onClick={() => { void storage.flush().catch(() => {}); }}>Retry saving</button></div> : null}
    {message ? <div className="app-toast" role="status">{message}</div> : null}
    {playing ? <Suspense fallback={<div className={`boot-message${showMenuOcean ? " menu-loading" : ""}`} role="status">Loading game…</div>}>
      <Simulator key={route} initialDeckId={activeDeck.id} initialOpponentDeckId={opponentDeck.id} directMatch={route === "play"}
        initialLessonId={lessonId} onExitTutorial={openLearn} appRuntime={runtime} />
    </Suspense> : <div className={`mobile-app ${inLobby ? "lobby-screen" : "library-screen"}`}>
      <header className="app-header">
        <button className="brand-button" onClick={() => navigate("home")} aria-label="SeaRealm home"><img src="/images/brand/searealm-tcg-logo.png" alt="SeaRealm Trading Card Game" /></button>
        <button className="icon-button" onClick={() => navigate("settings")} aria-label="Settings"><Icon name="settings" /></button>
      </header>
      <main className={`app-content${route === "settings" ? " settings-content" : ""}`}>
        {inLobby && <PlayLobby deck={activeDeck} opponentDeck={opponentDeck} choosingOpponent={choosingOpponent}
          checkpoint={checkpoint} reducedMotion={settings.reducedMotion} onBrowse={choosingOpponent ? selectOpponent : selectDeck}
          onNext={() => navigate("opponent")} onBack={() => navigate("home")}
          onPlay={() => checkpoint ? setShowReplaceMatch(true) : startMatch()} navigate={navigate} />}
        {route === "decks" && <DeckPicker activeDeck={activeDeck} onSelect={(deck) => { selectDeck(deck); navigate("home"); }} />}
        {route === "learn" && <LessonLibrary progress={progress} navigate={navigate} />}
        {route === "collection" ? <>
          <div className="library-heading"><h1>Collection</h1><span>{owned.length} unique cards</span></div>
          <section className="pack-shelf" aria-label="Discovery packs"><div><h2>Discovery packs</h2><p>{unopened.length ? `${CARDS_PER_PACK} cards per pack` : "Complete a new lesson to earn a pack."}</p></div>
            {unopened.length ? <button className="primary-button" disabled={Boolean(pendingPackId)} onClick={() => revealPack(unopened[0][0])}>{pendingPackId ? "Saving pack…" : `Open a pack · ${unopened.length}`}<Icon name="arrow" /></button> : <button className="secondary-button" onClick={() => navigate("learn")}>Explore lessons</button>}
          </section>
          {latestPack ? <button className="text-button" onClick={() => setRevealed(latestPack)}>View your latest pack</button> : null}
          <label className="collection-search"><span>Find a card</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name" /></label>
          <div className="collection-grid">{shown.map((card) => <button className="collection-card" key={card.id} onClick={() => setInspected(card.id)} aria-label={`Inspect ${card.name}, ${collection.cards[card.id]} owned`}><CardArt id={card.id} loading="lazy" /><span>{card.name}</span><small>×{collection.cards[card.id]}</small></button>)}</div>
          {!shown.length ? <p className="quiet-note">No cards match that search.</p> : null}
        </> : null}
        {route === "settings" ? <>
          <div className="library-heading"><h1>Settings</h1></div>
          <section className="settings-panel"><label className="setting-row"><span><strong>Reduce motion</strong><small>Quieter celebrations and less movement.</small></span><input type="checkbox" checked={settings.reducedMotion} onChange={(event) => setSettings({ ...settings, reducedMotion: event.target.checked })} /></label>
            <label className="setting-row"><span><strong>Reading speed</strong><small>How quickly lesson dialogue appears.</small></span><select value={settings.textSpeed} onChange={(event) => setSettings({ ...settings, textSpeed: event.target.value })}><option value="normal">Normal</option><option value="fast">Fast</option><option value="instant">Instant</option></select></label>
          </section>
          <section className="settings-panel"><h2>Playing on this device</h2><p>{import.meta.env.BASE_URL === "/" ? "This version plays offline." : "Connect to the internet to load the game and its artwork."} Your matches, completed lessons, and collected cards are saved on this device.</p><p>Discovery packs are free rewards. There are no purchases, ads, accounts, or online chat in this version. Gameplay and collection data aren’t sent to SeaRealm.</p><button className="secondary-button" onClick={() => navigate("rules")}>Read the rules</button><p className="version-label">SeaRealm · Preview 0.1.0</p></section>
        </> : null}
        {route === "rules" ? <>
          <div className="page-heading"><h1>Rulebook</h1><button className="primary-button" onClick={() => navigate("learn")}>Try a guided lesson<Icon name="arrow" /></button></div>
          <section className="rules-list">{CORE_RULES.map((rule, index) => <details key={`${rule.title}:${index}`}><summary>{rule.title}</summary><p>{rule.text}</p></details>)}</section>
        </> : null}
      </main>
      <nav className="app-tabs" aria-label="Main navigation">{TABS.map((tab) =>
        <button key={tab.route} aria-current={route === tab.route || (choosingOpponent && tab.route === "home") ? "page" : undefined} onClick={() => navigate(tab.route)}>
          <span className="tab-symbol"><Icon name={tab.icon} />{tab.route === "collection" && unopened.length > 0 && <b aria-label={`${unopened.length} unopened ${unopened.length === 1 ? "pack" : "packs"}`}>{unopened.length}</b>}</span>
          <span>{tab.label}</span>
        </button>
      )}</nav>
    </div>}
    {choosingOpponent && showReplaceMatch && checkpoint && <Modal title="Replace saved match?" className="replace-match-modal" onClose={() => setShowReplaceMatch(false)}>
      <h2>Replace saved match?</h2>
      <p>Starting this match will replace your saved game between {getPlayableDeckById(checkpoint.state.selectedDeckId).name} and {getPlayableDeckById(checkpoint.state.selectedOpponentDeckId).name}.</p>
      <div className="replace-match-actions">
        <button className="secondary-button" onClick={() => setShowReplaceMatch(false)}>Cancel</button>
        <button className="primary-button" onClick={startMatch}>Replace and play</button>
      </div>
    </Modal>}
    {revealed ? <Modal title="Your discovery pack" className="pack-modal" onClose={() => setRevealed(null)}><h2>{revealed.label}</h2><p>Added to your collection</p><div className="pack-reveal-cards">{revealed.cardIds.map((id) => <div key={id}><CardArt id={id} /><strong>{cardsById[id]?.name}</strong></div>)}</div><button className="primary-button" onClick={() => setRevealed(null)}>Keep exploring<Icon name="arrow" /></button></Modal> : null}
    {inspected ? <Modal title={cardsById[inspected]?.name ?? "Card details"} className="card-modal" onClose={() => setInspected(null)}><CardArt id={inspected} /><h2>{cardsById[inspected]?.name}</h2><p>{cardsById[inspected]?.flavorText}</p><p>{collection.cards[inspected]} in your collection</p></Modal> : null}
  </>;
}
