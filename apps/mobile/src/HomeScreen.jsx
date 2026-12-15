import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { cardsById } from "@/data/cards";
import { Icon } from "./Icon.jsx";
import DiscoveryPack from "./DiscoveryPack.jsx";
import { deckArtwork } from "./PlayLobby.jsx";
import "./HomeScreen.css";

export const HOME_MODES = [
  { id: "ranked", label: "Ranked", cardId: "tiger-shark", art: "/images/promo/tiger-shark-scene.webp", scene: "Tiger Shark swimming just beneath a moonlit ocean surface", icon: "trophy" },
  { id: "casual", label: "Casual", cardId: "manta-ray", art: "/images/promo/reef-manta-scene.webp", scene: "Reef Manta Ray breaching the water at sunset", icon: "computer" },
  { id: "learn", label: "Learn", cardId: "french-angelfish", art: "/images/promo/french-angelfish-scene.webp", scene: "French Angelfish swimming above golden reef coral", icon: "learn" },
];

export function HomeBalances({ cards, packs, credits, navigate }) {
  return <div className="home-balances" aria-label="Player progress">
    {[
      ["collection", "Cards", cards, "collection"],
      ["pack", "Packs", packs, "collect"],
      ["credits", "Credits", credits, "shop"],
    ].map(([icon, label, value, route]) => <button key={label} onClick={() => navigate(route)} aria-label={`${value} ${(value === 1 ? label.slice(0, -1) : label).toLowerCase()}`}>
      <Icon name={icon} /><span><b>{value}</b><small>{label}</small></span>
    </button>)}
  </div>;
}

export default function HomeScreen({ mode, onMode, onStart, onInspect, activeDeck, matchSummary, completedLessonIds, unopened, owned, checkpoint, navigate }) {
  const welcome = mode === "welcome" && !completedLessonIds.length && !matchSummary.played && !checkpoint;
  const selected = HOME_MODES.find((option) => option.id === (welcome ? "learn" : mode)) ?? HOME_MODES[0];
  const nextLesson = SIMULATOR_V2_LESSONS.find((lesson) => !completedLessonIds.includes(lesson.id));
  const { points, rank, nextRank, nextRankPoints, rankFloor } = matchSummary;
  const copy = {
    ranked: { label: "Local CPU ladder", title: rank, action: "Play", detail: nextRank ? `${nextRank} at ${nextRankPoints} RP` : "Highest rank", progress: nextRank ? (points - rankFloor) / (nextRankPoints - rankFloor) : 1 },
    casual: { label: "Practice vs. computer", title: "Casual match", action: "Play", detail: activeDeck.name },
    learn: { label: welcome ? "First lesson" : nextLesson ? "Next lesson" : "Lesson library", title: nextLesson?.title ?? "Guided lessons", action: nextLesson ? "Start lesson" : "Review lessons", detail: welcome ? "Earn your first lesson pack." : `${completedLessonIds.length} of ${SIMULATOR_V2_LESSONS.length} lessons complete`, progress: welcome ? undefined : completedLessonIds.length / SIMULATOR_V2_LESSONS.length },
  }[selected.id];
  return <section className="game-home" aria-label="SeaRealm home">
    <div className="home-modes" role="group" aria-label="Game mode">
      {HOME_MODES.map((option) => <button key={option.id} aria-pressed={selected.id === option.id} onClick={() => onMode(option.id)}><Icon name={option.icon} />{option.label}</button>)}
    </div>
    <div className={`home-stage mode-${selected.id}`}>
      <button className="home-scene" onClick={() => onInspect(selected.cardId)} aria-label={`Discover ${cardsById[selected.cardId].name}`} aria-haspopup="dialog">
        <img key={selected.id} src={selected.art} alt={selected.scene} fetchPriority="high" />
        <span><Icon name="fish"/>{cardsById[selected.cardId].name}<Icon name="chevron"/></span>
      </button>
      <div className="home-stage-controls">
        {selected.id === "ranked" && <button className="mode-crest" onClick={() => navigate("profile")} aria-label={`${points} rank points`}><i/><Icon name="trophy"/></button>}
        <div className="home-mode-info" aria-live="polite" aria-atomic="true">
          <p className="home-mode-label">{copy.label}{selected.id === "learn" && nextLesson && ` · ${nextLesson.duration}`}</p>
          <h1>{copy.title}</h1>
          {copy.progress !== undefined && <span className="home-progress-line" aria-hidden="true"><i style={{width: `${Math.min(100, Math.max(0, copy.progress * 100))}%`}} /></span>}
          <p className="home-mode-detail">{selected.id === "ranked" && <b>{points} RP <span>·</span> </b>}{copy.detail}</p>
        </div>
        <button className="home-play" onClick={() => onStart(selected.id, nextLesson?.id)}><Icon name="play" />{copy.action}<Icon name="chevron"/></button>
        <div className="home-shortcuts">
          {checkpoint ? <button onClick={() => navigate("play")}><Icon name="play"/>Resume match</button>
            : welcome ? <button onClick={() => onStart("casual")}><Icon name="computer"/>Jump into a match</button>
            : <button onClick={() => navigate("learn")}><Icon name="learn"/>All lessons</button>}
          <button onClick={() => navigate("profile")}><Icon name="friends"/>Play a friend</button>
        </div>
      </div>
    </div>
    <nav className="home-library" aria-label="Cards and decks">
      <button className="home-tile dex-tile" onClick={() => navigate("collection")}>
        <span className="tile-objects dex-objects" aria-hidden="true"><img src="/images/cards/apex/Reef/hammerhead.png" alt=""/><img src="/images/cards/filter-feeders/Reef/manta-ray.png" alt=""/></span>
        <span className="tile-text"><strong>Card Dex</strong><small>{owned} discovered</small></span>
      </button>
      <button className="home-tile deck-tile" onClick={() => navigate("decks")}>
        <span className="tile-objects" aria-hidden="true"><img src={deckArtwork(activeDeck)} alt=""/></span>
        <span className="tile-text"><strong>Decks</strong><small>{activeDeck.name}</small></span>
      </button>
      <button className="home-tile collect-tile" data-ready={unopened > 0} onClick={() => navigate("collect")}>
        <span className="tile-objects" aria-hidden="true"><DiscoveryPack /></span>
        <span className="tile-text"><strong>Collect</strong><small>{unopened === 1 ? "1 pack ready" : unopened ? `${unopened} packs ready` : "Discovery packs"}</small></span>
      </button>
    </nav>
  </section>;
}
