"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildReefSnapshot, reefTheme } from "./livingReefState.mjs";
import { reefStrikeCue, STRIKE_MAX_DURATION } from "./livingReefStrike.mjs";
import styles from "./LivingReefScene.module.css";

export default function LivingReefScene({ player, opponent, combatResult, condition, cardsById, persistentConditionIds, arena = "reef", cameraView = "top-down", reducedMotion = false, paused = false, onStatusChange, onEntryActive, entryActive = false }) {
  const host = useRef(null);
  const renderer = useRef(null);
  const [status, setStatus] = useState("loading");
  const snapshot = useMemo(() => buildReefSnapshot({ player, opponent, cardsById, persistentConditionIds }), [player, opponent, cardsById, persistentConditionIds]);
  const theme = reefTheme(condition, arena);
  const [playingStrike, setPlayingStrike] = useState(false);
  const strike = useMemo(() => reefStrikeCue(combatResult, snapshot.creatures, cardsById), [combatResult, snapshot, cardsById]);
  const striking = Boolean(playingStrike && strike && status === "ready" && !paused && !reducedMotion);
  const current = useRef(null);
  current.current = { snapshot, theme, arena, cameraView, reducedMotion, paused, strike, onStrikeActive: setPlayingStrike, requireBaked: true,
    onEntryActive, presentOnPlay: cardId => Boolean(onEntryActive && cardsById[cardId]?.onPlay?.length) };

  useEffect(() => { onStatusChange?.(status); }, [status, onStatusChange]);

  useEffect(() => {
    let disposed = false;
    import("./livingReefRenderer.mjs").then(({ createLivingReefRenderer }) => {
      if (disposed || !host.current) return;
      renderer.current = createLivingReefRenderer(host.current, current.current, setStatus);
    }).catch(() => { if (!disposed) setStatus("fallback"); });
    return () => { disposed = true; renderer.current?.dispose(); renderer.current = null; };
  }, []);

  useLayoutEffect(() => { renderer.current?.update(current.current); }, [snapshot, condition, arena, cameraView, reducedMotion, paused, strike, onEntryActive]);
  useLayoutEffect(() => () => { onEntryActive?.(false); }, [onEntryActive]);
  useEffect(() => {
    if (!entryActive) return;
    const finish = () => renderer.current?.skipEntrance();
    if (status !== "ready" || document.hidden || paused || reducedMotion) { finish(); return; }
    // Normally the pose releases this gate. Recover from a stalled rAF/WebGL.
    const timer = window.setTimeout(finish, 16000);
    const onKey = event => { if (event.key === "Escape") { event.stopPropagation(); finish(); } };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("visibilitychange", finish);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("visibilitychange", finish);
    };
  }, [entryActive, status, paused, reducedMotion]);
  useEffect(() => {
    if (!striking) return;
    // Restore the result even if WebGL loses its context or rAF is suspended.
    const finish = () => { renderer.current?.skipStrike(); setPlayingStrike(false); };
    const timer = window.setTimeout(finish, STRIKE_MAX_DURATION * 1000);
    const onKey = event => { if (event.key === "Escape") finish(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", finish);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", finish);
      document.querySelector("[data-combat-result-continue]")?.focus({ preventScroll: true });
    };
  }, [striking]);

  return (
    <>
    <div className={styles.scene} aria-hidden="true" data-living-reef-scene data-entry-active={entryActive ? "true" : undefined} data-strike-active={striking ? "true" : undefined} data-reef-status={status} data-reef-arena={arena}
      data-reef-condition={theme.id} data-reef-corals={snapshot.corals.length} data-reef-creatures={theme.hideCreatures ? 0 : snapshot.creatures.length}
      style={{ "--reef-water": theme.water }}>
      <div ref={host} className={styles.canvas} />
      <div className={styles.water} />
      <div className={styles.vignette} />
    </div>
    {entryActive && !striking && <button type="button" autoFocus className={styles.skip} onClick={() => renderer.current?.skipEntrance()}>Skip entrance</button>}
    {striking && <button type="button" autoFocus className={styles.skip} onClick={() => renderer.current?.skipStrike()}>Skip to results</button>}
    </>
  );
}
