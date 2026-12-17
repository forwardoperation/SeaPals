"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { buildReefSnapshot, reefTheme } from "./livingReefState.mjs";
import styles from "./LivingReefScene.module.css";

export default function LivingReefScene({ player, opponent, condition, cardsById, arena = "reef", cameraView = "top-down", reducedMotion = false, paused = false, onStatusChange }) {
  const host = useRef(null);
  const renderer = useRef(null);
  const [status, setStatus] = useState("loading");
  const snapshot = useMemo(() => buildReefSnapshot({ player, opponent, cardsById }), [player, opponent, cardsById]);
  const theme = reefTheme(condition, arena);
  const current = useRef(null);
  current.current = { snapshot, theme, arena, cameraView, reducedMotion, paused, requireBaked: true };

  useEffect(() => { onStatusChange?.(status); }, [status, onStatusChange]);

  useEffect(() => {
    let disposed = false;
    import("./livingReefRenderer.mjs").then(({ createLivingReefRenderer }) => {
      if (disposed || !host.current) return;
      renderer.current = createLivingReefRenderer(host.current, current.current, setStatus);
    }).catch(() => { if (!disposed) setStatus("fallback"); });
    return () => { disposed = true; renderer.current?.dispose(); renderer.current = null; };
  }, []);

  useEffect(() => { renderer.current?.update(current.current); }, [snapshot, condition, arena, cameraView, reducedMotion, paused]);

  return (
    <div className={styles.scene} aria-hidden="true" data-living-reef-scene data-reef-status={status} data-reef-arena={arena}
      data-reef-condition={theme.id} data-reef-corals={snapshot.corals.length} data-reef-creatures={theme.hideCreatures ? 0 : snapshot.creatures.length}
      style={{ "--reef-water": theme.water }}>
      <div ref={host} className={styles.canvas} />
      <div className={styles.water} />
      <div className={styles.vignette} />
    </div>
  );
}
