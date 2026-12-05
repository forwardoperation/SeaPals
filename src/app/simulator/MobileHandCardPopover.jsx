"use client";

import { useLayoutEffect, useRef, useState } from "react";

function handTransform(sourceElement, artwork) {
  if (!sourceElement?.isConnected) return null;
  const origin = sourceElement.getBoundingClientRect();
  const target = artwork.getBoundingClientRect();
  if (!origin.width || !origin.height || !target.width || !target.height) return null;
  const dx = origin.left + origin.width / 2 - (target.left + target.width / 2);
  const dy = origin.top + origin.height / 2 - (target.top + target.height / 2);
  return `translate(${dx}px, ${dy}px) scale(${origin.width / target.width}, ${origin.height / target.height})`;
}

function canAnimate(artwork, reducedMotion) {
  return artwork?.animate && !reducedMotion && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function MobileHandCardPopover({
  card,
  sourceElement,
  reducedMotion = false,
  classLabel,
  cost,
  playError = "",
  guidance = null,
  tutorialCloseClass = "",
  tutorialPlayClass = "",
  onClose,
  onPlay,
}) {
  const dialogRef = useRef(null);
  const artworkRef = useRef(null);
  const animationRef = useRef(null);
  const [closing, setClosing] = useState(false);

  useLayoutEffect(() => {
    const artwork = artworkRef.current;
    if (!canAnimate(artwork, reducedMotion)) return;
    const from = handTransform(sourceElement, artwork);
    if (from) {
      animationRef.current = artwork.animate(
        [{ transform: from }, { transform: "none" }],
        { duration: 340, easing: "cubic-bezier(.2,.8,.2,1)" },
      );
    }
    return () => animationRef.current?.cancel();
  }, [card?.id, sourceElement, reducedMotion]);

  if (!card) return null;

  const titleId = `seapals-hand-card-popover-${card.id ?? "card"}`;
  const errorId = playError ? `${titleId}-error` : undefined;

  function dismissPreview() {
    if (closing) return;
    const artwork = artworkRef.current;
    if (!canAnimate(artwork, reducedMotion)) return onClose();
    // A second tap can arrive before the lift finishes. Start the return from
    // the card's current pose and remeasure its slot in case the layout moved.
    const from = getComputedStyle(artwork).transform;
    animationRef.current?.cancel();
    const to = handTransform(sourceElement, artwork);
    if (!to) return onClose();
    setClosing(true);
    const animation = artwork.animate(
      [{ transform: from }, { transform: to }],
      { duration: 210, easing: "cubic-bezier(.4,0,.7,1)", fill: "forwards" },
    );
    animationRef.current = animation;
    animation.onfinish = () => onClose();
  }

  function keepFocusInDialog(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismissPreview();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...(dialogRef.current?.querySelectorAll("button:not(:disabled), [href], [tabindex]:not([tabindex='-1'])") ?? [])];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="seapals-hand-card-popover-layer" data-hand-card-popover data-closing={closing || undefined}>
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={dismissPreview}
        className="seapals-hand-card-popover-backdrop"
      />
      <section
        ref={dialogRef}
        className="seapals-hand-card-popover"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={errorId}
        onKeyDown={keepFocusInDialog}
      >
        <h2 id={titleId} className="sr-only">{card.name} preview</h2>
        <div className="seapals-hand-card-popover-art">
          <img ref={artworkRef} src={card.image} alt={card.name} draggable={false} />
        </div>

        <div className="seapals-hand-card-popover-details">
          {guidance ? <div className="seapals-hand-card-popover-guidance">{guidance}</div> : null}

          <div className="seapals-hand-card-popover-meta">
            <strong>{card.name}</strong>
            <span>{classLabel}</span>
            <span>{cost} RP</span>
            {Number(card.victoryPoints ?? 0) > 0 ? <span>{card.victoryPoints} VP</span> : null}
          </div>

          {playError ? <div id={errorId} className="seapals-hand-card-popover-error" role="alert">{playError}</div> : null}

          <div className="seapals-hand-card-popover-actions">
            <button
              type="button"
              disabled={Boolean(playError) || closing}
              onClick={onPlay}
              className={`seapals-hand-card-popover-play${tutorialPlayClass}`}
              data-tutorial-target="play-card"
            >
              Play Card
            </button>
            <button
              type="button"
              autoFocus
              aria-label="Close preview"
              onClick={dismissPreview}
              className={`seapals-hand-card-popover-close${tutorialCloseClass}`}
              data-tutorial-target="close-modal"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
