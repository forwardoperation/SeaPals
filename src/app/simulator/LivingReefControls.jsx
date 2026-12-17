"use client";

import styles from "./LivingReefControls.module.css";
import { REEF_VIEWS, reefCameraViewForArena } from "./livingReefPreferences.mjs";

export const REEF_ARENA_STORAGE_KEY = "searealm.reef-arena.v1";
export const REEF_ARENAS = [
  { id: "reef", label: "Reef" },
  { id: "open-ocean", label: "Open ocean" },
  { id: "deep", label: "The deep" },
];

export default function LivingReefControls({ arena, cameraView = "top-down", cardsHidden, sceneStatus = "unconfigured", onArenaChange, onViewChange, onToggleCards, onExit }) {
  return (
    <>
      <div className={`${styles.controls}${cardsHidden ? ` ${styles.exploring}` : ""}`} role="group" aria-label="Underwater scene controls" data-reef-controls>
        <label className={styles.arena}>
          <span className={styles.srOnly}>Underwater arena</span>
          <select value={arena} onChange={(event) => onArenaChange(event.target.value)}>
            {REEF_ARENAS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
        </label>
        {arena === "reef" ? (
          <label className={`${styles.arena} ${styles.view}`}>
            <span className={styles.viewLabel}>View</span>
            <select aria-label="View" value={reefCameraViewForArena(cameraView, arena)} onChange={(event) => onViewChange?.(event.target.value)}>
              {REEF_VIEWS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </select>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7.5 5 5 5-5" /></svg>
          </label>
        ) : null}
        <button
          type="button"
          className={styles.toggle}
          onClick={onToggleCards}
          disabled={sceneStatus !== "ready"}
          aria-label={cardsHidden ? "Show cards" : "Hide cards and explore your reef"}
          aria-pressed={cardsHidden}
          aria-controls="seapals-game-interface"
          title={cardsHidden ? "Show cards (Escape)" : "Hide cards and explore your reef"}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {!cardsHidden ? <path d="m3 3 18 18" /> : null}
          </svg>
          {cardsHidden ? <span>Show cards</span> : null}
        </button>
        {sceneStatus !== "ready" ? <span className={styles.status} role="status">{["loading", "connecting"].includes(sceneStatus) ? "Preparing your reef…" : "Live reef unavailable"}</span> : null}
      </div>
      {cardsHidden ? (
        <>
          <button className={styles.exit} type="button" onClick={onExit} aria-label="Exit simulator">Back</button>
          <div className={styles.caption} role="status">Your living ocean<span>Press Show cards to return to the game.</span></div>
        </>
      ) : null}
    </>
  );
}
