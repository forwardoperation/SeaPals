import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { Icon } from "./Icon.jsx";
import "./HomeScreen.css";

export const HOME_MODES = [
  { id: "ranked", label: "Ranked", art: "/images/promo/home-ranked.webp", icon: "trophy" },
  { id: "casual", label: "Casual", art: "/images/promo/home-casual.webp", icon: "computer" },
  { id: "learn", label: "Learn", art: "/images/promo/home-learn.webp", icon: "learn" },
  { id: "build", label: "Build & Battle", art: "/images/promo/home-build.webp", icon: "decks" },
];

export function HomeBalances({ cards, packs, points, navigate }) {
  return <div className="home-balances" aria-label="Player progress">
    {[
      ["collection", "Cards", cards, "collection"],
      ["pack", "Packs", packs, "collect"],
      ["trophy", "Rank points", points, "profile"],
    ].map(([icon, label, value, route]) => <button key={label} onClick={() => navigate(route)} aria-label={`${value} ${(value === 1 ? label.slice(0, -1) : label).toLowerCase()}`}>
      <Icon name={icon} /><span><b>{value}</b><small>{label}</small></span>
    </button>)}
  </div>;
}

export default function HomeScreen({ mode, onMode, onStart, activeDeck, matchSummary, completedLessonIds, unopened, owned, checkpoint, navigate }) {
  const selected = HOME_MODES.find((option) => option.id === mode) ?? HOME_MODES[0];
  const nextLesson = SIMULATOR_V2_LESSONS.find((lesson) => !completedLessonIds.includes(lesson.id));
  const { points, rank, nextRank, nextRankPoints, rankFloor } = matchSummary;
  const copy = {
    ranked: { label: "Local CPU ladder", title: rank, action: "Play", detail: nextRank ? `${nextRank} at ${nextRankPoints} RP` : "Highest rank", progress: nextRank ? (points - rankFloor) / (nextRankPoints - rankFloor) : 1 },
    casual: { label: "Practice vs. computer", title: "Casual match", action: "Play", detail: activeDeck.name },
    learn: { label: nextLesson ? "Next lesson" : "Lesson library", title: nextLesson?.title ?? "Guided lessons", action: nextLesson ? "Start lesson" : "Review lessons", detail: `${completedLessonIds.length} of ${SIMULATOR_V2_LESSONS.length} lessons complete`, progress: completedLessonIds.length / SIMULATOR_V2_LESSONS.length },
    build: { label: "Build & Battle", title: "Deck workshop", action: "Build a deck", detail: "Swap cards and test your deck against the computer." },
  }[selected.id];
  return <section className="game-home" aria-label="SeaRealm home">
    <div className="home-modes" role="group" aria-label="Game mode">
      {HOME_MODES.map((option) => <button key={option.id} aria-pressed={selected.id === option.id} onClick={() => onMode(option.id)}>{option.label}</button>)}
    </div>
    <div className={`home-stage mode-${selected.id}`}>
      <img className="home-scene" key={selected.art} src={selected.art} alt="" fetchPriority="high" />
      <div className="home-stage-controls">
        <span className="mode-crest" aria-hidden="true"><i/><Icon name={selected.icon}/></span>
        <div className="home-mode-info" aria-live="polite" aria-atomic="true">
          <p className="home-mode-label">{copy.label}</p>
          <h1>{copy.title}</h1>
          {copy.progress !== undefined && <span className="home-progress-line" aria-hidden="true"><i style={{width: `${Math.min(100, Math.max(0, copy.progress * 100))}%`}} /></span>}
          <p className="home-mode-detail">{selected.id === "ranked" && <b>{points} RP <span>·</span> </b>}{copy.detail}</p>
        </div>
        <button className="home-play" onClick={() => onStart(selected.id, nextLesson?.id)}><Icon name={selected.id === "build" ? "decks" : "play"} />{copy.action}<Icon name="chevron"/></button>
      </div>
    </div>
    {checkpoint && <button className="home-continue" onClick={() => navigate("play")}><Icon name="play"/>Resume match<Icon name="chevron"/></button>}
    <nav className="home-library" aria-label="Cards and decks">
      <button className="home-tile dex-tile" onClick={() => navigate("collection")}>
        <span className="tile-objects dex-objects" aria-hidden="true"><img src="/images/cards/apex/Reef/hammerhead.png" alt=""/><img src="/images/cards/filter-feeders/Reef/manta-ray.png" alt=""/></span>
        <span className="tile-text"><strong>Card Dex</strong><small>{owned} discovered</small></span>
      </button>
      <button className="home-tile deck-tile" onClick={() => navigate("decks")}>
        <span className="tile-objects" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}deck-boxes/${activeDeck.id}.webp`} alt=""/></span>
        <span className="tile-text"><strong>Decks</strong><small>{activeDeck.name}</small></span>
      </button>
      <button className="home-tile collect-tile" onClick={() => navigate("collect")}>
        <span className="tile-objects" aria-hidden="true"><img src="/images/store/print-thumbnails/dive-pack-reef.webp" alt=""/></span>
        <span className="tile-text"><strong>Collect</strong><small>{unopened === 1 ? "1 pack ready" : unopened ? `${unopened} packs ready` : "Discovery packs"}</small></span>
      </button>
    </nav>
    <nav className="home-utilities" aria-label="Player menu">
      {[["profile", "Profile"], ["menu", "Menu"], ["inbox", "Inbox"], ["shop", "Shop"]].map(([route, label]) =>
        <button key={route} onClick={() => navigate(route)}><Icon name={route}/><span>{label}</span></button>)}
    </nav>
  </section>;
}
