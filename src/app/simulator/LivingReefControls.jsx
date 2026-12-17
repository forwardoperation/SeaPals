"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./LivingReefControls.module.css";
import { REEF_VIEWS, reefCameraViewForArena } from "./livingReefPreferences.mjs";

export const REEF_ARENA_STORAGE_KEY = "searealm.reef-arena.v1";
export const REEF_ARENAS = [
  { id: "reef", label: "Reef" },
  { id: "open-ocean", label: "Open ocean" },
  { id: "deep", label: "The deep" },
];

export function ReefSceneOptions({ arena, cameraView = "top-down", cardsHidden, sceneStatus = "unconfigured", onArenaChange, onViewChange, onToggleCards }) {
  return (
    <div className={styles.options} role="group" aria-label="Underwater scene controls" data-reef-controls>
      {arena === "reef" ? <label className={styles.option}>
        <span>View</span>
        <select aria-label="View" value={reefCameraViewForArena(cameraView, arena)} onChange={event => onViewChange?.(event.target.value)}>
          {REEF_VIEWS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </label> : null}
      <label className={styles.option}>
        <span>Arena</span>
        <select aria-label="Underwater arena" value={arena} onChange={event => onArenaChange(event.target.value)}>
          {REEF_ARENAS.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
        </select>
      </label>
      <button type="button" className={styles.toggle} onClick={onToggleCards} disabled={sceneStatus !== "ready"}
        aria-label={cardsHidden ? "Show cards" : "Hide cards and explore your reef"} aria-pressed={cardsHidden} aria-controls="seapals-game-interface">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        {cardsHidden ? "Show cards" : "Hide cards"}
      </button>
      {sceneStatus !== "ready" ? <p className={styles.status} role="status">{["loading", "connecting"].includes(sceneStatus) ? "Preparing your reef…" : "Live reef unavailable"}</p> : null}
    </div>
  );
}

export default function LivingReefControls(props) {
  const { cardsHidden, onToggleCards, onExit } = props;
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef(null), panel = useRef(null);
  useEffect(() => {
    if (!open) return;
    const button = trigger.current;
    panel.current?.querySelector("select, button")?.focus();
    function onKeyDown(event) {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); setOpen(false); return;
      }
      if (event.key !== "Tab") return;
      const choices = [...(panel.current?.querySelectorAll("button:not(:disabled), select:not(:disabled)") ?? [])];
      const first = choices[0], last = choices.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); if (button?.isConnected) button.focus({ preventScroll: true }); };
  }, [open]);

  const toggleCards = () => { setOpen(false); onToggleCards(); };
  return <>
    <div className={`${styles.controls}${cardsHidden ? ` ${styles.exploring}` : ""}`} data-reef-camera-control onPointerDown={event => event.stopPropagation()}>
      {cardsHidden ? <button type="button" className={styles.exit} onClick={onExit} aria-label="Exit simulator">Back</button> : null}
      <button ref={trigger} type="button" className={styles.camera} aria-label="Camera and scene options" title="Camera and scene options"
        aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h4l2-3h4l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>
      </button>
      {cardsHidden ? <button type="button" className={styles.toggle} onClick={toggleCards} aria-controls="seapals-game-interface">Show cards</button> : null}
    </div>
    {cardsHidden ? <div className={styles.caption}>Your living ocean<span>Press Show cards to return to the game.</span></div> : null}
    {open && typeof document !== "undefined" ? createPortal(
      <div className={styles.overlay} onPointerDown={event => event.stopPropagation()}>
        <button type="button" className={styles.backdrop} aria-label="Dismiss scene options" tabIndex={-1} onClick={() => setOpen(false)} />
        <section ref={panel} id={id} className={styles.panel} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}>
          <header><h2 id={`${id}-title`}>Scene options</h2><button type="button" className={styles.close} aria-label="Close scene options" onClick={() => setOpen(false)}>×</button></header>
          <ReefSceneOptions {...props} onToggleCards={toggleCards} />
        </section>
      </div>, document.body,
    ) : null}
  </>;
}
