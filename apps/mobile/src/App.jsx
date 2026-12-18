import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { visiblePackCards } from "./collectibleCards.mjs";
import { cardsById, getCardImage } from "@/data/cards";
import { DEFAULT_PREBUILT_DECK_ID, getPlayableDeckById, getPrebuiltDeckById, prebuiltDecks } from "@/data/decks/prebuiltDecks";
import { getPlayableSimulatorCheckpoint } from "@/app/simulator/playableSimulatorCheckpoint.js";
import { Icon } from "./Icon.jsx";
import OceanBackdrop from "./OceanBackdrop.jsx";
import { StarterChoice, DeckTemplate } from "./Progression.jsx";
import { CARD_IDS, CARD_SETS, deckGoal, deckProgress, withCardUnlocks } from "./progression.mjs";
import { useCardPurchases } from "./useCardPurchases.jsx";
import DiscoveryPack from "./DiscoveryPack.jsx";
import { PlayLobby, DeckPicker, LessonLibrary } from "./PlayLobby.jsx";
import HomeScreen, { HOME_MODES } from "./HomeScreen.jsx";
import { CasualSetup, FriendsSetup, RankedSetup } from "./MatchSetup.jsx";
import { HomeDestinations } from "./HomeDestinations.jsx";
import { FriendMatchInvites } from "@/components/player/FriendMatchInvites";
import { useFriendRequestCount } from "@/components/player/useFriendRequestCount.js";
import { playerRequest } from "./playerRequest.mjs";
import CustomDeckEditor from "./CustomDeckEditor.jsx";
import { readCustomDecks, saveCustomDeck, customDeckSnapshot, validateCustomDeck } from "./customDecks.mjs";
import { readProgress } from "./accountProgress.mjs";
import { getMatchRewards, getShopWallet, purchaseShopItem } from "./digitalShop.mjs";
import { LOCAL_MATCHES_KEY, createLocalMatch, readLocalMatches, recordLocalMatchResult, summarizeLocalMatches } from "./localMatches.mjs";
import { SIMULATOR_V2_LESSONS, SIMULATOR_V2_LESSON_PROGRESS_KEY, parseSimulatorV2LessonProgress } from "@/app/simulator/simulatorV2Lessons.mjs";
import { CORE_RULES } from "@/lib/rulesAssistant.mjs";
import { COLLECTION_KEY, CARDS_PER_PACK, chooseStarter, readCollection, grantPack, openPack, deviceRandom } from "./collection.mjs";

const Simulator = lazy(() => import("@/app/simulator/SimulatorV2Experience.jsx"));
const FriendMatch = lazy(() => import("./FriendMatch.jsx"));
const Rankings = lazy(() => import("./Rankings.jsx"));
const FieldNotes = lazy(() => import("./FieldNotes.jsx"));
const dexCards = CARD_IDS.map(id => cardsById[id]);
const LESSONS = new Map(SIMULATOR_V2_LESSONS.map((lesson) => [lesson.id, lesson]));
const GOAL_KEY = "searealm.deck-goal.v1";
const LAST_PACK_KEY = "searealm.last-opened-pack.v1";
const SETTINGS_KEY = "searealm.settings.v1";
const ACTIVE_DECK_KEY = "searealm.active-deck.v1";
const OPPONENT_DECK_KEY = "searealm.opponent-deck.v1";
const HOME_MODE_KEY = "searealm.home-mode.v1";
const DIFFICULTY_KEY = "searealm.cpu-difficulty.v1";
const DESTINATIONS = ["profile", "menu", "inbox", "shop"];
const TABS = [
  { route: "home", label: "Home", icon: "home" },
  { route: "decks", label: "Decks", icon: "decks" },
  { route: "collection", label: "Card Dex", icon: "collection" },
  { route: "shop", label: "Shop", icon: "shop" },
  { route: "profile", label: "Profile", icon: "profile" },
];
const ROUTES = new Set([...TABS.map((tab) => tab.route), ...DESTINATIONS, ...CARD_SETS.map(group => group.route), "casual", "friends", "ranked", "rankings", "lobby", "opponent", "settings", "rules", "play", "setup", "collect", "learn"]);
function currentRoute() {
  const route = window.location.hash.slice(1);
  if (/^friend-match\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(route)) return route;
  if (route.startsWith("template/") && getPrebuiltDeckById(route.slice(9))) return route;
  if (route.startsWith("deck/copy/") && getPrebuiltDeckById(route.slice(10))) return route;
  if (route === "build") return "decks";
  if (route === "deck/new" || /^deck\/custom-[\w-]+$/.test(route)) return route;
  if (route.startsWith("lesson/")) return LESSONS.has(route.slice(7)) ? route : "learn";
  return ROUTES.has(route) ? route : "home";
}
function navigate(route) { window.location.hash = route; }
function openLearn() { navigate("learn"); }

function CardArt({ id, className = "", ...props }) {
  const card = cardsById[id];
  return <img className={className} src={getCardImage(card)} alt={card?.name ?? "SeaRealm card"} draggable="false" {...props} />;
}

function CardDex({ collection, group, filter, setFilter, search, setSearch, inspect }) {
  const query = search.trim().toLowerCase();
  const cards = group ? dexCards.filter(card => group.ids.has(card.id)) : dexCards;
  const ownedCount = cards.filter(card => collection.cards[card.id] > 0).length;
  const shown = cards.filter(card => {
    const owned = collection.cards[card.id] > 0;
    return (filter === "All cards" || owned === (filter === "Owned")) && card.name.toLowerCase().includes(query);
  });
  return <>
    <div className="library-heading dex-heading">
      <h1>Card Dex</h1>
      <span>{ownedCount} / {cards.length} collected<progress value={ownedCount} max={cards.length} aria-label="Collection progress" /></span>
    </div>
    <select className="dex-set" aria-label="Card set" value={group?.route ?? "collection"} onChange={event => navigate(event.target.value)}>
      <option value="collection">All sets</option>
      {CARD_SETS.map(entry => <option key={entry.route} value={entry.route}>{entry.name}</option>)}
    </select>
    <div className="dex-tools">
      <label className="collection-search"><Icon name="search"/><span className="sr-only">Find a card</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by name" />
      </label>
      <div className="dex-filter" role="group" aria-label="Card ownership">
        {["All cards", "Owned", "Missing"].map(label =>
          <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label}</button>)}
      </div>
    </div>
    <p className="sr-only" role="status">{shown.length} cards shown</p>
    <div className="collection-grid">{shown.map(card => {
      const count = collection.cards[card.id] ?? 0;
      return <button className="collection-card" key={card.id} onClick={() => inspect(card.id)}
        aria-haspopup="dialog" aria-label={`Inspect ${card.name}, ${count} owned`}>
        <CardArt id={card.id} loading="lazy" />
        <span>{card.name}</span><small>{count ? `×${count}` : "—"}</small>
      </button>;
    })}</div>
    {!shown.length && <div className="quiet-note">
      <p>{query ? "No cards match that search." : filter === "Missing" ? (group ? "You’ve collected every card here!" : "You’ve collected every card!") : "Open a pack to start your collection."}</p>
      <button className="secondary-button" onClick={() => { setSearch(""); setFilter("All cards"); }}>Show all cards</button>
    </div>}
  </>;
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

export default function App({ storage, notice }) {
  const [route, setRoute] = useState(currentRoute);
  const [customSetupVisible, setCustomSetupVisible] = useState(() => currentRoute() === "setup");
  const [customDecks, setCustomDecks] = useState(() => readCustomDecks(storage, prebuiltDecks));
  const [activeDeckId, setActiveDeckId] = useState(() => storage.getItem(ACTIVE_DECK_KEY));
  const [shopCard, setShopCard] = useState(null);
  const purchases = useCardPurchases(storage);
  const [opponentDeck, setOpponentDeck] = useState(() => getPrebuiltDeckById(storage.getItem(OPPONENT_DECK_KEY)) ?? getPrebuiltDeckById(DEFAULT_PREBUILT_DECK_ID));
  const [homeMode, setHomeMode] = useState(() => {
    if (route === "rankings" || route === "ranked") return "ranked";
    const saved = storage.getItem(HOME_MODE_KEY);
    if (HOME_MODES.some(({ id }) => id === saved)) return saved;
    // Account sync may already have persisted empty collections and records
    // by first paint. Use actual player progress to choose the first mode.
    if (getPlayableSimulatorCheckpoint(storage)) return "casual";
    const lessons = parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
    return readLocalMatches(storage.getItem(LOCAL_MATCHES_KEY)).length || lessons.completedLessonIds.length ? "ranked" : "learn";
  });
  const [ranked, setRanked] = useState(null);
  const incoming = useFriendRequestCount(storage.accountId, playerRequest);
  const [difficulty, setDifficulty] = useState(() => {
    const saved = storage.getItem(DIFFICULTY_KEY);
    return ["easy", "medium", "hard"].includes(saved) ? saved : "medium";
  });
  function chooseDifficulty(value) {
    storage.setItem(DIFFICULTY_KEY, value);
    setDifficulty(value);
  }
  const [matches, setMatches] = useState(() => readLocalMatches(storage.getItem(LOCAL_MATCHES_KEY)));
  const matchSummary = useMemo(() => summarizeLocalMatches(matches), [matches]);
  const [showReplaceMatch, setShowReplaceMatch] = useState(false);
  const newMatchRequest = useRef(false);
  function chooseMode(mode) {
    storage.setItem(HOME_MODE_KEY, mode);
    setHomeMode(mode);
  }
  function enterMode(mode, lessonId) {
    chooseMode(mode);
    if (mode === "learn") return navigate(lessonId ? `lesson/${lessonId}` : "learn");
    navigate(mode);
  }
  function selectDeck(deck) {
    storage.setItem(ACTIVE_DECK_KEY, deck.id);
    setActiveDeckId(deck.id);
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
  const [earnedCollection, setCollection] = useState(() => {
    let value = readProgress(storage).collection;
    if (!value.starterId) return value;
    value = grantPack(value, "welcome", "Welcome to SeaRealm");
    for (const [i, match] of matches.entries()) value = grantPack(value, "match:" + match.id, "Match " + (i + 1));
    const progress = parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
    for (const id of progress.completedLessonIds) value = grantPack(value, `lesson:${id}`, LESSONS.get(id)?.title ?? "Lesson complete");
    return value;
  });
  // Keep the drawn cards for every save retry. Publish them when storage confirms the write.
  const stagedCollection = useRef(earnedCollection);
  const collection = useMemo(() => withCardUnlocks(earnedCollection, purchases.unlocked), [earnedCollection, purchases.unlocked]);
  const starter = getPrebuiltDeckById(collection.starterId);
  const availableDecks = useMemo(() => prebuiltDecks.filter(deck => deckProgress(deck, collection.cards).ready), [collection.cards]);
  const [goalId, setGoalId] = useState(() => storage.getItem(GOAL_KEY));
  const goal = useMemo(() => deckGoal(collection.cards, goalId), [collection.cards, goalId]);
  const openingGoal = useRef(null);
  function selectGoal(id) {
    setGoalId(id);
    storage.setItem(GOAL_KEY, id);
  }
  function startCollection(id) {
    if (stagedCollection.current.starterId) return;
    stagedCollection.current = chooseStarter(stagedCollection.current, id);
    selectDeck(getPrebuiltDeckById(id));
    storage.setItem(COLLECTION_KEY, JSON.stringify(stagedCollection.current));
  }
  useEffect(() => storage.subscribeAccountProgress?.(() => {
    const next = readCollection(storage.getItem(COLLECTION_KEY));
    stagedCollection.current = next;
    setCollection(next);
    setCustomDecks(readCustomDecks(storage));
    setMatches(readLocalMatches(storage.getItem(LOCAL_MATCHES_KEY)));
  }), [storage]);
  const deckValidations = useMemo(() => new Map(customDecks.map((deck) =>
    [deck.id, validateCustomDeck(deck, collection.cards, cardsById)])), [customDecks, collection.cards]);
  const playableCustomDecks = useMemo(() => customDecks.filter((deck) => deckValidations.get(deck.id).isValid), [customDecks, deckValidations]);
  const activeDeck = customDecks.find((deck) => deck.id === activeDeckId) ?? availableDecks.find(deck => deck.id === activeDeckId) ?? starter ?? prebuiltDecks[0];
  const draftSelected = deckValidations.get(activeDeck.id)?.isValid === false;
  async function saveDeck(deck) {
    const editingRoute = currentRoute();
    const saved = saveCustomDeck(storage, deck);
    storage.setItem(ACTIVE_DECK_KEY, saved.id);
    await storage.flush();
    setCustomDecks(readCustomDecks(storage));
    setActiveDeckId(storage.getItem(ACTIVE_DECK_KEY));
    if (currentRoute() === editingRoute) navigate("lobby");
  }
  const [settings, setSettings] = useState(() => {
    try {
      const value = JSON.parse(storage.getItem(SETTINGS_KEY) ?? "{}");
      return { reducedMotion: value.reducedMotion === true || window.matchMedia("(prefers-reduced-motion: reduce)").matches, textSpeed: ["normal", "fast", "instant"].includes(value.textSpeed) ? value.textSpeed : "normal" };
    } catch { return { reducedMotion: false, textSpeed: "normal" }; }
  });
  const [saveError, setSaveError] = useState(storage.getError());
  const [message, setMessage] = useState(notice ?? "");
  const [revealed, setRevealed] = useState(null);
  const [inspected, setInspected] = useState(null);
  const [dexFilter, setDexFilter] = useState("All cards");
  const [search, setSearch] = useState("");
  const [pendingPackId, setPendingPackId] = useState(null);
  const [selectedPackId, setSelectedPackId] = useState(null);
  const earnedPackToOpen = useRef(null);

  useEffect(() => {
    const update = () => {
      const nextRoute = currentRoute();
      if (nextRoute.startsWith("collection/")) {
        setSearch("");
        setDexFilter("All cards");
      }
      if (nextRoute !== "play") newMatchRequest.current = false;
      if (nextRoute === "rankings" || nextRoute === "ranked") setHomeMode("ranked");
      setShowReplaceMatch(false);
      setRevealed(null);
      setInspected(null);
      if (nextRoute !== "shop") setShopCard(null);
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
    storage.setItem(LAST_PACK_KEY, pendingPackId);
    const before = openingGoal.current;
    if (currentRoute() === "collect") {
      const after = before && deckProgress(before.deck, collection.cards);
      const update = after && after.filled > before.filled
        ? before.deck.name + (after.ready ? " is ready to play!" : " · " + after.filled + " / " + after.size + " cards")
        : null;
      setRevealed({ ...savedPack, update });
    }
    openingGoal.current = null;
    setPendingPackId(null);
  }, [collection, pendingPackId, storage]);
  function updateSettings(next) {
    storage.setItem(SETTINGS_KEY, JSON.stringify(next));
    setSettings(next);
  }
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
  }, [storage]);
  const onLocalMatchResult = useCallback((result) => {
    const previous = readLocalMatches(storage.getItem(LOCAL_MATCHES_KEY));
    const next = recordLocalMatchResult(previous, result);
    if (next === previous) return;
    stagedCollection.current = grantPack(stagedCollection.current, "match:" + result.id, "Match " + next.length);
    storage.setItem(COLLECTION_KEY, JSON.stringify(stagedCollection.current));
    storage.setItem(LOCAL_MATCHES_KEY, JSON.stringify(next));
    setMatches(next);
  }, [storage]);
  const runtime = useMemo(() => ({
    storage,
    consumeNewMatchRequest: () => {
      const requested = newMatchRequest.current;
      newMatchRequest.current = false;
      return requested;
    },
    onHome: () => navigate(currentRoute() === "setup" ? "lobby" : "home"),
    availableDecks,
    customDecks: playableCustomDecks,
    opponentDifficulty: difficulty,
    startLocalMatch: (context) => {
      const selected = playableCustomDecks.find((deck) => deck.id === context.playerDeckId);
      const snapshot = selected && context.kind !== "rematch" ? customDeckSnapshot(selected, collection.cards, cardsById) : null;
      return createLocalMatch(context, "casual", snapshot);
    },
    onLocalMatchResult,
    getMatchRewards: (id) => getMatchRewards(matches, id),
    onEditMatchDeck: (id, snapshot) => {
      if (getPrebuiltDeckById(id)) return navigate(`deck/copy/${id}`);
      if (!readCustomDecks(storage).some((deck) => deck.id === id) && snapshot?.id === id) {
        saveCustomDeck(storage, snapshot);
        setCustomDecks(readCustomDecks(storage));
      }
      navigate(`deck/${id}`);
    },
    onLessonComplete,
    hasLessonPack: (id) => LESSONS.has(id) && !stagedCollection.current.packs[`lesson:${id}`]?.cardIds,
    onOpenLessonPack: (id) => {
      const key = `lesson:${id}`;
      onLessonComplete(id);
      setSelectedPackId(key);
      earnedPackToOpen.current = key;
      navigate("collect");
    },
    onSelectLesson: (id) => navigate(`lesson/${id}`),
    onCustomSetupVisibilityChange: setCustomSetupVisible,
    onMatchStart: () => {
      setCustomSetupVisible(false);
      if (currentRoute() === "setup") window.history.replaceState(window.history.state, "", "#play");
    },
    accessibilitySettings: settings,
  }), [storage, onLessonComplete, settings, difficulty, matches, onLocalMatchResult, availableDecks, playableCustomDecks, collection]);

  function revealPack(id) {
    if (pendingPackId) return;
    try {
      const next = openPack(stagedCollection.current, id, CARD_IDS, deviceRandom, collection.cards, goal?.deck.id);
      if (next === stagedCollection.current) return;
      stagedCollection.current = next;
      openingGoal.current = goal;
      setPendingPackId(id);
      storage.setItem(COLLECTION_KEY, JSON.stringify(next));
    } catch {
      setMessage("Your pack couldn’t open. Please try again.");
    }
  }
  useEffect(() => {
    if (route !== "collect" || !earnedPackToOpen.current) return;
    const id = earnedPackToOpen.current;
    earnedPackToOpen.current = null;
    revealPack(id);
  }, [route]);

  const unopened = Object.entries(collection.packs).filter(([, pack]) => !pack.cardIds);
  const nextPack = unopened.find(([id]) => id === selectedPackId) ?? unopened[0];
  const lastOpened = collection.packs[storage.getItem(LAST_PACK_KEY)];
  const latestPack = lastOpened?.cardIds ? lastOpened : Object.values(collection.packs).filter((pack) => pack.cardIds).at(-1);
  const cardSet = CARD_SETS.find(group => group.route === route);
  const progress = parseSimulatorV2LessonProgress(storage.getItem(SIMULATOR_V2_LESSON_PROGRESS_KEY));
  const wallet = getShopWallet(collection, matchSummary, progress.completedLessonIds);
  function buyItem(itemId, purchaseId) {
    const previous = stagedCollection.current;
    const next = purchaseShopItem(previous, matchSummary, progress.completedLessonIds, itemId, purchaseId, purchases.unlocked.includes(itemId) ? 1 : 0);
    if (previous === next) return;
    stagedCollection.current = next;
    storage.setItem(COLLECTION_KEY, JSON.stringify(next));
  }
  const choosingOpponent = route === "opponent" && !draftSelected;
  useEffect(() => {
    if (route === "opponent" && draftSelected) window.location.replace("#lobby");
  }, [route, draftSelected]);
  const home = route === "home";
  const inLobby = route === "lobby" || route === "opponent";
  const checkpoint = useMemo(() => home || inLobby ? getPlayableSimulatorCheckpoint(storage) : null, [home, inLobby, storage]);
  const lessonId = route.startsWith("lesson/") ? route.slice(7) : null;
  const playing = route === "play" || route === "setup" || Boolean(lessonId);
  const showMenuOcean = !playing || customSetupVisible;
  const editor = route.startsWith("deck/");
  const template = route.startsWith("deck/copy/") ? getPrebuiltDeckById(route.slice(10)) : null;
  const editingDeck = template ? { name: `${template.name} · Custom`, cards: template.cards }
    : editor ? customDecks.find((deck) => deck.id === route.slice(5)) : null;
  const navRoute = cardSet ? "collection" : TABS.some((tab) => tab.route === route) ? route :
    editor || route.startsWith("template/") ? "decks" : route === "collect" ? "shop" : inLobby || playing || route.startsWith("friend-match/") ||
      ["casual", "friends", "ranked", "rankings", "learn"].includes(route) ? "home" : "profile";

  if (!starter) return <><OceanBackdrop reducedMotion={settings.reducedMotion} />
    {message && <div className="app-toast" role="status">{message}</div>}
    <StarterChoice onChoose={startCollection} saveError={saveError} onRetry={() => void storage.flush().catch(() => {})} /></>;
  function findSingle(id) { setShopCard({ id, returnDeck: route.startsWith("template/") ? route : null }); navigate("shop"); }
  return <>
    {showMenuOcean && <OceanBackdrop reducedMotion={settings.reducedMotion} />}
    {saveError ? <div className="save-alert" role="alert">{pendingPackId ? "Your pack hasn’t saved yet. Keep the app open and retry to see your cards." : "Your latest progress hasn’t saved yet. Keep the app open."} <button onClick={() => { void storage.flush().catch(() => {}); }}>Retry saving</button></div> : null}
    {message ? <div className="app-toast" role="status">{message}</div> : null}
    {route.startsWith("friend-match/") ? <Suspense fallback={<div className="boot-message" role="status">Opening match…</div>}>
      <FriendMatch key={route} matchId={route.slice("friend-match/".length)} decks={[...availableDecks, ...playableCustomDecks]} runtime={runtime} />
    </Suspense> : playing ? <div className="app-game-viewport"><Suspense fallback={<div className={`boot-message${showMenuOcean ? " menu-loading" : ""}`} role="status">Loading game…</div>}>
      <Simulator key={route} initialDeckId={draftSelected ? starter.id : activeDeck.id} initialOpponentDeckId={opponentDeck.id} directMatch={route === "play"}
        initialLessonId={lessonId} onExitTutorial={openLearn} appRuntime={runtime} />
    </Suspense></div> : <div className={`mobile-app ${home ? "home-screen" : inLobby ? "lobby-screen" : "library-screen"}`} data-page={route.split("/")[0]}>
      <header className="app-header">
        {home ? <h1 className="home-welcome">
          <span>Welcome to</span>
          <img src="/images/brand/searealm-tcg-logo.png" alt="SeaRealm Trading Card Game" fetchPriority="high" />
        </h1> : <>
          <button className="brand-button" onClick={() => navigate("home")} aria-label="SeaRealm home"><img src="/images/brand/searealm-tcg-logo.png" alt="SeaRealm Trading Card Game" /></button>
          {route === "profile" || route === "settings" ? <button className="icon-button" onClick={() => navigate("menu")} aria-label="Menu"><Icon name="menu" /></button>
            : <button className="icon-button" onClick={() => navigate("settings")} aria-label="Settings"><Icon name="settings" /></button>}
        </>}
      </header>
      <main className={`app-content${route === "settings" ? " settings-content" : ""}`}>
        {home && <FriendMatchInvites activeOnly onRankedChange={setRanked} accountId={storage.accountId} requestPlayer={playerRequest} />}
        {home && <HomeScreen mode={homeMode} onMode={chooseMode} onStart={enterMode} ranked={ranked}
          completedLessonIds={progress.completedLessonIds} checkpoint={checkpoint} navigate={navigate} />}
        {route === "casual" && <CasualSetup difficulty={difficulty} onChange={chooseDifficulty} navigate={navigate} />}
        {route === "friends" && <FriendsSetup accountId={storage.accountId} onRankedChange={setRanked} />}
        {route === "rankings" && <Suspense fallback={<p role="status">Opening rankings…</p>}>
          <Rankings key={storage.accountId} accountId={storage.accountId} />
        </Suspense>}
        {route === "ranked" && <RankedSetup storage={storage} ranked={ranked} onRankedChange={setRanked}
          decks={[...availableDecks, ...playableCustomDecks]} initialDeckId={activeDeck.id} />}
        {DESTINATIONS.includes(route) && <HomeDestinations route={route} shopCard={shopCard} purchases={purchases} ranked={ranked} onRankedChange={setRanked} activeDeck={activeDeck} collection={collection} completedLessonIds={progress.completedLessonIds} matchSummary={matchSummary} wallet={wallet} onPurchase={buyItem}
          storage={storage} saveError={saveError} onRetrySave={() => { void storage.flush().catch(() => {}); }}
          onSelectPack={(id) => { setSelectedPackId(id); navigate("collect"); }}/>}
        {editor && (editingDeck || route === "deck/new"
          ? <CustomDeckEditor key={route} deck={editingDeck} collection={collection} onSave={saveDeck} onCancel={() => navigate("decks")} />
          : <div className="page-heading"><h1>Deck unavailable</h1><button className="secondary-button" onClick={() => navigate("decks")}>Back to decks</button></div>)}
        {inLobby && <PlayLobby availableDecks={availableDecks} deck={activeDeck} opponentDeck={opponentDeck} choosingOpponent={choosingOpponent} difficulty={difficulty} customDecks={customDecks} deckValidations={deckValidations}
          checkpoint={checkpoint} reducedMotion={settings.reducedMotion} onBrowse={choosingOpponent ? selectOpponent : selectDeck}
          onNext={() => navigate("opponent")} onBack={() => navigate("lobby")}
          onPlay={() => checkpoint ? setShowReplaceMatch(true) : startMatch()} navigate={navigate} />}
        {route.startsWith("template/") && <DeckTemplate deck={getPrebuiltDeckById(route.slice(9))} collection={collection}
          onCollect={id => { selectGoal(id); navigate("collect"); }}
          onShop={findSingle} onUse={() => { selectDeck(getPrebuiltDeckById(route.slice(9))); navigate("lobby"); }}
          onFace={() => { if (draftSelected) selectDeck(starter); selectOpponent(getPrebuiltDeckById(route.slice(9))); navigate("opponent"); }} />}
        {route === "decks" && <DeckPicker collection={collection} onTemplate={deck => navigate("template/" + deck.id)} activeDeck={activeDeck} customDecks={customDecks} playableCustomDecks={playableCustomDecks}
          onCreate={() => navigate("deck/new")} onEdit={(deck) => navigate(`deck/${deck.id}`)}
          onSelect={(deck) => { selectDeck(deck); navigate("lobby"); }} />}
        {route === "learn" && <LessonLibrary progress={progress} navigate={navigate} />}
        {route === "collect" && <>
          <div className="library-heading"><h1>Collect</h1></div>
          <section className="pack-shelf" aria-label="Dive Packs">
            <span className="collect-pack-art"><DiscoveryPack /></span>
            <div><h2>{nextPack?.[1].label ?? "Dive Packs"}</h2><p>{nextPack ? `Dive Pack · ${CARDS_PER_PACK} cards` : "Finish a match or a new lesson to earn a pack."}</p></div>
            {nextPack ? <button className="primary-button" disabled={Boolean(pendingPackId)} onClick={() => revealPack(nextPack[0])}>{pendingPackId ? "Saving pack…" : `Open a pack · ${unopened.length}`}<Icon name="arrow" /></button> : <button className="secondary-button" onClick={() => navigate("learn")}>Explore lessons</button>}
          </section>
          {goal && <section className="pack-goal">
            <label>Collect for
              <select value={goal.deck.id} onChange={event => selectGoal(event.target.value)}>
                {prebuiltDecks.filter(deck => !availableDecks.includes(deck)).map(deck =>
                  <option key={deck.id} value={deck.id}>{deck.name}</option>)}
              </select>
            </label>
            <a href={"#template/" + goal.deck.id}>{goal.filled} / {goal.size} cards <Icon name="chevron" /></a>
            <p>Each pack saves four spots for cards this deck needs. When it’s ready, we’ll help with another deck.</p>
          </section>}
          <div className="pack-links">
            {latestPack && visiblePackCards(latestPack).length > 0 && <button className="rule-link" onClick={() => setRevealed(latestPack)}><Icon name="pack"/>View your latest pack<Icon name="chevron"/></button>}
            <button className="rule-link" onClick={() => navigate("decks")}><Icon name="decks"/>Deck progress<Icon name="chevron"/></button>
            <button className="rule-link" onClick={() => navigate("collection")}><Icon name="collection"/>Card Dex<Icon name="chevron"/></button>
          </div>
        </>}
        {(route === "collection" || cardSet) && <CardDex collection={collection} group={cardSet} filter={dexFilter}
          setFilter={setDexFilter} search={search} setSearch={setSearch} inspect={setInspected} />}
        {route === "settings" ? <>
          <div className="library-heading"><h1>Settings</h1></div>
          <section className="settings-panel"><label className="setting-row"><span><strong>Reduce motion</strong><small>Quieter celebrations and less movement.</small></span><input type="checkbox" checked={settings.reducedMotion} onChange={(event) => updateSettings({ ...settings, reducedMotion: event.target.checked })} /></label>
            <label className="setting-row"><span><strong>Reading speed</strong><small>How quickly lesson dialogue appears.</small></span><select value={settings.textSpeed} onChange={(event) => updateSettings({ ...settings, textSpeed: event.target.value })}><option value="normal">Normal</option><option value="fast">Fast</option><option value="instant">Instant</option></select></label>
          </section>
          <section className="settings-panel"><h2>Player progress</h2><p>Your decks, cards, credits, and match results sync across devices when you’re online. Check Profile for your sync status.</p><p>Finish matches and challenges to earn credits for individual cards. Dive Packs are free rewards for playing.</p><button className="secondary-button" onClick={() => navigate("rules")}>Read the rules</button><p className="version-label">SeaRealm · Preview 0.1.0</p></section>
        </> : null}
        {route === "rules" ? <>
          <div className="page-heading"><h1>Rulebook</h1><button className="primary-button" onClick={() => navigate("learn")}>Try a guided lesson<Icon name="arrow" /></button></div>
          <section className="rules-list">{CORE_RULES.map((rule, index) => <details key={`${rule.title}:${index}`}><summary>{rule.title}</summary><p>{rule.text}</p></details>)}</section>
        </> : null}
      </main>
    </div>}
    <nav className="app-tabs" aria-label="Main navigation">{TABS.map((tab) =>
      <button key={tab.route} aria-current={navRoute === tab.route ? "page" : undefined} onClick={() => navigate(tab.route)}
        aria-describedby={tab.route === "profile" && incoming > 0 ? "incoming-friends" : undefined}>
        <span className="tab-symbol"><Icon name={tab.icon} />
          {tab.route === "shop" && unopened.length > 0 && <b className="friend-request-badge pack-ready-dot" aria-hidden="true" />}
          {tab.route === "profile" && incoming > 0 && <b className="friend-request-badge" aria-hidden="true">{incoming > 99 ? "99+" : incoming}</b>}
        </span>
        <span>{tab.label}</span>
      </button>
    )}</nav>
    <span className="sr-only" aria-live="polite" aria-atomic="true" id="incoming-friends">{incoming > 0 && `${incoming} pending friend request${incoming === 1 ? "" : "s"}`}</span>
    {choosingOpponent && showReplaceMatch && checkpoint && <Modal title="Replace saved match?" className="replace-match-modal" onClose={() => setShowReplaceMatch(false)}>
      <h2>Replace saved match?</h2>
      <p>Starting this match will replace your saved game between {checkpoint.state.localMatch?.playerDeckSnapshot?.name ?? getPlayableDeckById(checkpoint.state.selectedDeckId)?.name ?? "your deck"} and {getPlayableDeckById(checkpoint.state.selectedOpponentDeckId).name}.</p>
      <div className="replace-match-actions">
        <button className="secondary-button" onClick={() => setShowReplaceMatch(false)}>Cancel</button>
        <button className="primary-button" onClick={startMatch}>Replace and play</button>
      </div>
    </Modal>}
    {revealed && <Modal title="Your Dive Pack" className="pack-modal" onClose={() => setRevealed(null)}>
      <h2>{revealed.label}</h2>
      <p>{revealed.update || "Added to your collection"}</p>
      <div className="pack-reveal-cards">{visiblePackCards(revealed).map(id => {
        const first = collection.cards[id] === 1;
        return <button key={id} type="button" aria-label={"Inspect " + cardsById[id]?.name} onClick={() => setInspected(id)}>
          <span className="reveal-face"><CardArt id={id} />{first && <small>New</small>}</span>
          <strong>{cardsById[id]?.name}</strong>
        </button>;
      })}</div>
      <button className="primary-button" onClick={() => setRevealed(null)}>Keep exploring<Icon name="arrow" /></button>
    </Modal>}
    {inspected && <Modal title={cardsById[inspected]?.name ?? "Card details"} className="card-modal" onClose={() => setInspected(null)}>
      <CardArt id={inspected} />
      <div className="card-description">
        <h2>{cardsById[inspected]?.name}</h2>
        <small>{collection.cards[inspected] ?? 0} in your collection</small>
        <button className="text-button" onClick={() => findSingle(inspected)}>Find in credit shop</button>
        {cardsById[inspected]?.flavorText && <p>{cardsById[inspected].flavorText}</p>}
        {cardsById[inspected]?.kind === "creature" && <Suspense fallback={null}><FieldNotes cardId={inspected}/></Suspense>}
      </div>
    </Modal>}
  </>;
}
