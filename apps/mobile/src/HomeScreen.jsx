import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { Icon } from "./Icon.jsx";
import "./HomeScreen.css";

export const HOME_MODES = [
  { id: "ranked", label: "Ranked", icon: "trophy" },
  { id: "casual", label: "Casual", icon: "friends" },
  { id: "learn", label: "Learn", icon: "learn" },
];

export default function HomeScreen({ mode: selected, onMode, onStart, ranked, completedLessonIds, checkpoint, navigate }) {
  const nextLesson = SIMULATOR_V2_LESSONS.find(lesson => !completedLessonIds.includes(lesson.id));
  const lesson = selected === "learn";
  const resume = selected === "casual" && checkpoint;
  const turns = ranked?.active?.filter(row => row.turn === row.seat).length ?? 0;
  const games = ranked?.active?.length ?? 0;
  const returning = selected === "ranked" && (games > 0 || ranked?.queued);
  const detail = {
    ranked: turns ? `Your turn in ${turns} ${turns === 1 ? "match" : "matches"}` :
      games ? `${games} ${games === 1 ? "match" : "matches"} in progress` :
      ranked?.queued ? "Finding an opponent · You can leave the app" : ranked?.place
        ? `Rank #${ranked.place}  ·  ${ranked.rating} rating` : "Play online at your own pace",
    casual: "Play against a friend or the computer",
    learn: nextLesson ? `${nextLesson.title}  ·  ${nextLesson.duration}` : "All lessons complete",
  }[selected];

  return <section className="game-home" aria-label="SeaRealm home">
    <div className="home-modes" role="group" aria-label="Game mode">
      {HOME_MODES.map(({ id, label, icon }) =>
        <button key={id} aria-pressed={selected === id} onClick={() => onMode(id)}>
          <Icon name={icon} />{label}
          {id === "ranked" && turns > 0 && <span className="home-turns" aria-label={`Your turn in ${turns}`}>{turns}</span>}
        </button>)}
    </div>
    <p className="home-detail" aria-live="polite">{detail}</p>
    <div className="home-actions">
      <button className="home-play" onClick={() => onStart(selected, nextLesson?.id)}>
        <Icon name="play" fill="currentColor" />{lesson ? nextLesson ? "Start lesson" : "Review lessons" : returning ? games ? "View matches" : "View search" : "Play"}
      </button>
      {resume && <button className="home-extra" onClick={() => navigate("play")}>Resume match</button>}
      {selected === "ranked" && <button className="home-extra home-rankings" onClick={() => navigate("rankings")}>
        <Icon name="standings" />Rankings
      </button>}
      {lesson && nextLesson && <button className="home-extra" onClick={() => navigate("learn")}>All lessons</button>}
    </div>
  </section>;
}
