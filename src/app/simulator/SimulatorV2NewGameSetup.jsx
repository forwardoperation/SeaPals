"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { cardsById } from "@/data/cards";
import { getDeckSimulationWarnings } from "@/lib/decks/deckSimulationWarnings.mjs";
import styles from "./SimulatorV2NewGameSetup.module.css";
import { SIMULATOR_V2_LESSONS } from "./simulatorV2Lessons.mjs";

function getDifficultyIndex(options, difficultyId) {
  const index = options.findIndex((option) => option.id === difficultyId);
  return index >= 0 ? index : Math.min(1, Math.max(0, options.length - 1));
}

export default function SimulatorV2NewGameSetup({
  decks,
  availableDecks = decks,
  customDecks = [],
  initialPlayerDeckId,
  initialOpponentDeckId,
  initialDifficulty,
  difficultyOptions,
  reducedMotion = false,
  onStart,
  onCancel = null,
  onTutorial = null,
  standalone = false,
  onHome = null,
  onVisibilityChange = null,
  initialVictoryTarget = 30,
  replacesMatch = false,
}) {
  const screenRef = useRef(null);
  const restoreFocusRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel ?? onHome;
  const playerDecks = [...availableDecks, ...customDecks];
  const [playerDeckId, setPlayerDeckId] = useState(() => playerDecks.some((deck) => deck.id === initialPlayerDeckId)
    ? initialPlayerDeckId : playerDecks[0]?.id);
  const [opponentDeckId, setOpponentDeckId] = useState(initialOpponentDeckId);
  const [victoryTarget, setVictoryTarget] = useState(initialVictoryTarget);
  const playerDeck = playerDecks.find((deck) => deck.id === playerDeckId);
  const opponentDeck = decks.find((deck) => deck.id === opponentDeckId);
  const simulationWarnings = [...new Set([
    ...getDeckSimulationWarnings(playerDeck, cardsById),
    ...getDeckSimulationWarnings(opponentDeck, cardsById),
  ])];
  const [difficultyIndex, setDifficultyIndex] = useState(() => (
    getDifficultyIndex(difficultyOptions, initialDifficulty)
  ));
  const selectedDifficulty = useMemo(
    () => difficultyOptions[difficultyIndex] ?? difficultyOptions[0],
    [difficultyIndex, difficultyOptions],
  );
  const difficultyProgress = difficultyOptions.length > 1
    ? (difficultyIndex / (difficultyOptions.length - 1)) * 100
    : 0;

  useLayoutEffect(() => {
    onVisibilityChange?.(true);
    return () => onVisibilityChange?.(false);
  }, [onVisibilityChange]);

  useEffect(() => {
    const screen = screenRef.current;
    const previousFocus = document.activeElement;
    const focusSelector = "a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])";
    const focusFrame = window.requestAnimationFrame(() => {
      screen?.querySelector("[data-v2-player-deck]")?.focus({ preventScroll: true });
    });
    const keepFocusInDialog = (event) => {
      if (event.key === "Escape" && onCancelRef.current) {
        event.preventDefault();
        restoreFocusRef.current = true;
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab" || !screen) return;
      const focusable = [...screen.querySelectorAll(focusSelector)];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !screen.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !screen.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", keepFocusInDialog);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener("keydown", keepFocusInDialog);
      if (restoreFocusRef.current && previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, []);

  function startMatch(event) {
    event.preventDefault();
    if (!selectedDifficulty || !playerDeck) return;
    onStart(playerDeckId, opponentDeckId, selectedDifficulty.id, victoryTarget);
  }

  function cancelSetup() {
    restoreFocusRef.current = true;
    onCancelRef.current?.();
  }

  return (
    <div
      ref={screenRef}
      className={`${styles.screen}${standalone ? ` ${styles.standalone}` : ""}${reducedMotion ? ` ${styles.reducedMotion}` : ""}`}
      data-v2-new-game-setup
      role="dialog"
      aria-modal="true"
      aria-labelledby="seapals-v2-setup-title"
      aria-describedby={standalone ? undefined : "seapals-v2-setup-description"}
    >
      {!standalone ? <div className={styles.oceanScene} data-v2-ocean-scene aria-hidden="true">
        <span className={styles.sunGlow} />
        <span className={styles.lightRays} />
        <span className={styles.caustics} />
        <span className={`${styles.bubble} ${styles.bubbleOne}`} />
        <span className={`${styles.bubble} ${styles.bubbleTwo}`} />
        <span className={`${styles.bubble} ${styles.bubbleThree}`} />
        <span className={`${styles.bubble} ${styles.bubbleFour}`} />
        <span className={`${styles.fish} ${styles.fishOne}`} />
        <span className={`${styles.fish} ${styles.fishTwo}`} />
        <span className={`${styles.fish} ${styles.fishThree}`} />
        <span className={styles.deepShade} />
      </div> : null}

      <div className={styles.layout}>
        <section className={styles.panel}>
          {!onCancel && onHome ? <button type="button" onClick={onHome} className={styles.cancelButton}>← Back to lobby</button> : null}
          {onCancel ? (
            <button type="button" onClick={cancelSetup} className={styles.cancelButton}>
              <span aria-hidden="true">&#8592;</span> Back to game
            </button>
          ) : null}

          <header className={styles.header}>
            {!standalone ? <img
              src="/images/brand/searealm-tcg-logo.png"
              alt="SeaRealm Trading Card Game"
              className={styles.logo}
            /> : null}
            {!standalone ? <p className={styles.eyebrow}>SeaRealm Simulator</p> : null}
            <h2 id="seapals-v2-setup-title" className={styles.title}>{standalone ? "Custom match" : "Choose your Decks"}</h2>
            {!standalone ? <p id="seapals-v2-setup-description" className={styles.subtitle}>
              Pick both decks, set the challenge, and dive in.
            </p> : null}
          </header>

          <form className={styles.form} onSubmit={startMatch}>
            <div className={styles.deckGrid}>
              <label className={`${styles.deckField} ${styles.playerField}`}>
                <span id="seapals-player-deck-label" className={styles.fieldLabel}>Your deck</span>
                <span className={styles.selectWrap}>
                  <select
                    value={playerDeckId}
                    onChange={(event) => setPlayerDeckId(event.currentTarget.value)}
                    className={styles.select}
                    data-v2-player-deck
                    aria-labelledby="seapals-player-deck-label"
                    aria-describedby={standalone ? undefined : "seapals-player-deck-description"}
                  >
                    {playerDecks.map((deck) => (
                      <option key={deck.id} value={deck.id}>{deck.name}</option>
                    ))}
                  </select>
                  <span className={styles.selectChevron} aria-hidden="true" />
                </span>
                {!standalone ? <span id="seapals-player-deck-description" className={styles.deckDescription}>
                  {playerDeck?.description}
                </span> : null}
              </label>

              <label className={`${styles.deckField} ${styles.opponentField}`}>
                <span id="seapals-opponent-deck-label" className={styles.fieldLabel}>Opponent deck</span>
                <span className={styles.selectWrap}>
                  <select
                    value={opponentDeckId}
                    onChange={(event) => setOpponentDeckId(event.currentTarget.value)}
                    className={styles.select}
                    data-v2-opponent-deck
                    aria-labelledby="seapals-opponent-deck-label"
                    aria-describedby={standalone ? undefined : "seapals-opponent-deck-description"}
                  >
                    {decks.map((deck) => (
                      <option key={deck.id} value={deck.id}>{deck.name}</option>
                    ))}
                  </select>
                  <span className={styles.selectChevron} aria-hidden="true" />
                </span>
                {!standalone ? <span id="seapals-opponent-deck-description" className={styles.deckDescription}>
                  {opponentDeck?.description}
                </span> : null}
              </label>
            </div>

            {simulationWarnings.length ? (
              <aside className={styles.simulationNote} aria-live="polite">
                <strong>Some card effects are still being added</strong>
                <ul>{simulationWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              </aside>
            ) : null}

            <fieldset className={styles.difficultyField}>
              <legend id="seapals-v2-difficulty-label" className={styles.fieldLabel}>
                Opponent difficulty
              </legend>
              <div className={styles.difficultySummary}>
                <output
                  htmlFor="seapals-v2-difficulty"
                  className={styles.difficultyValue}
                  aria-live="polite"
                >
                  {selectedDifficulty?.label}
                </output>
              </div>
              <div className={styles.sliderRow}>
                <input
                  id="seapals-v2-difficulty"
                  type="range"
                  min="0"
                  max={Math.max(0, difficultyOptions.length - 1)}
                  step="1"
                  value={difficultyIndex}
                  onChange={(event) => setDifficultyIndex(Number(event.currentTarget.value))}
                  aria-labelledby="seapals-v2-difficulty-label"
                  aria-valuetext={selectedDifficulty?.label}
                  className={styles.slider}
                  style={{ "--difficulty-progress": `${difficultyProgress}%` }}
                  data-v2-difficulty-slider
                />
              </div>
              <div className={styles.difficultyMarks} aria-hidden="true">
                {difficultyOptions.map((option, index) => (
                  <span
                    key={option.id}
                    className={index === difficultyIndex ? styles.activeMark : undefined}
                  >
                    {option.label}
                  </span>
                ))}
              </div>
            </fieldset>

            {standalone ? (
              <label className={styles.deckField}>
                <span className={styles.fieldLabel} id="searealm-victory-target-label">Victory target</span>
                <span className={styles.selectWrap}>
                  <select className={styles.select} aria-labelledby="searealm-victory-target-label" value={victoryTarget} onChange={(event) => setVictoryTarget(Number(event.target.value))}>
                    <option value={10}>10 VP · Quick</option>
                    <option value={26}>26 VP · Guided strategy</option>
                    <option value={30}>30 VP · Full game</option>
                  </select>
                  <span className={styles.selectChevron} aria-hidden="true" />
                </span>
              </label>
            ) : null}
            {replacesMatch ? <p className={styles.replacementNote}>Starting a new match replaces your saved match.</p> : null}
            <button type="submit" className={styles.startButton} data-v2-start-game>
              <span>{replacesMatch ? "Replace saved match" : "Start Match"}</span>
              <span className={styles.startIcon} aria-hidden="true">&#8594;</span>
            </button>

            {!standalone ? <div className={styles.tutorialChoice}>
              <span className={styles.tutorialQuestion}>New to SeaRealm?</span>
              {onTutorial ? (
                <button type="button" onClick={() => onTutorial(playerDeckId)} className={styles.tutorialButton} data-v2-tutorial-link>
                  <span>Learn to play · {SIMULATOR_V2_LESSONS.length} lessons</span>
                  <span className={styles.tutorialIcon} aria-hidden="true">&#8594;</span>
                </button>
              ) : <Link
                href={{
                  pathname: "/simulator",
                  query: { deck: playerDeckId, tutorial: "1" },
                }}
                className={styles.tutorialButton}
                data-v2-tutorial-link
              >
                <span>Learn to play · {SIMULATOR_V2_LESSONS.length} lessons</span>
                <span className={styles.tutorialIcon} aria-hidden="true">&#8594;</span>
              </Link>}
            </div> : null}
          </form>
          {!standalone ? <p className={styles.analyticsLink}>
            Completed matches contribute anonymous game statistics.
            {" "}<Link href="/simulator-v2/analytics">Explore simulator analytics &#8599;</Link>
          </p> : null}
        </section>
      </div>
    </div>
  );
}
