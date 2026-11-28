"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./WorkshopMenu";
import styles from "./StationTourPointer.module.css";

const margin = 12;
const gap = 34;
const ringPadding = 4;
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

function placePointer(dialog, card, target) {
  const viewport = dialog.getBoundingClientRect();
  const { width, height } = viewport;
  const cardWidth = card.offsetWidth;
  const copy = card.getElementsByClassName(styles.copy)[0];
  // Include any copy behind the panel's scroll boundary when checking whether
  // another placement could display the whole description.
  let cardHeight = Math.min(height - 70, card.offsetHeight + Math.max(0, copy.scrollHeight - copy.clientHeight));
  const box = target?.isConnected ? target.getBoundingClientRect() : null;
  if (!box || !box.width || !box.height || box.bottom <= viewport.top || box.top >= viewport.bottom ||
      box.right <= viewport.left || box.left >= viewport.right) {
    return { card: { left: (width - cardWidth) / 2, top: (height - cardHeight) / 2 } };
  }

  const left = clamp(box.left - viewport.left - ringPadding, 2, width - 2);
  const right = clamp(box.right - viewport.left + ringPadding, left, width - 2);
  const top = clamp(box.top - viewport.top - ringPadding, 2, height - 2);
  const bottom = clamp(box.bottom - viewport.top + ringPadding, top, height - 2);
  const focus = { left, top, width: right - left, height: bottom - top };
  const centerX = (left + right) / 2, centerY = (top + bottom) / 2;
  const spaceBelow = height - margin - bottom, spaceAbove = top - margin;
  const spaceRight = width - margin - right, spaceLeft = left - margin;
  let side, crowded = false;
  if (spaceBelow >= cardHeight + gap) side = "below";
  else if (spaceAbove >= cardHeight + gap) side = "above";
  else if (spaceRight >= cardWidth + gap) side = "right";
  else if (spaceLeft >= cardWidth + gap) side = "left";
  else {
    crowded = true;
    side = spaceBelow >= spaceAbove ? "below" : "above";
  }

  const room = Math.max(spaceAbove, spaceBelow);
  const arrowGap = crowded ? clamp(room - 144, 12, gap) : gap;
  const available = room - arrowGap;
  const shrinkPanel = crowded && available >= 104 && available < cardHeight;
  if (shrinkPanel) cardHeight = available;

  let cardLeft = clamp(centerX - cardWidth / 2, margin, width - cardWidth - margin);
  let cardTop = clamp(centerY - cardHeight / 2, margin, height - cardHeight - margin);
  let tipX = centerX, tipY = centerY, rotation = 0;
  if (side === "above" || side === "below") {
    const below = side === "below";
    cardTop = clamp(below ? bottom + arrowGap : top - arrowGap - cardHeight, margin, height - cardHeight - margin);
    // On a short screen a tall section can span the viewport. Keep the arrow
    // visible, pointing into the exposed part of that section beside the card.
    tipY = below ? Math.min(bottom + 1, cardTop - arrowGap + 1) : Math.max(top - 1, cardTop + cardHeight + arrowGap - 1);
    rotation = below ? 0 : 180;
  } else {
    const toRight = side === "right";
    cardLeft = toRight ? right + gap : left - gap - cardWidth;
    tipX = toRight ? right + 1 : left - 1;
    rotation = toRight ? -90 : 90;
  }
  return { crowded, focus, card: { left: cardLeft, top: cardTop, maxHeight: shrinkPanel ? available : undefined },
    arrow: { x: tipX, y: tipY, rotation, length: arrowGap - 2 } };
}

export default function StationTourPointer({ target, title, description, index, total, isExample = false, onBack, onNext, onClose }) {
  const dialog = useRef(null);
  const card = useRef(null);
  const heading = useRef(null);
  const id = useId();
  const [layout, setLayout] = useState(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    heading.current.focus({ preventScroll: true });
  }, [index]);

  useLayoutEffect(() => {
    const element = dialog.current, panel = card.current;
    let frame = 0;
    function measure() {
      setLayout(placePointer(element, panel, target));
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    if (target?.isConnected) {
      const scroll = { block: "nearest", inline: "nearest", behavior: "instant" };
      target.scrollIntoView(scroll);
      if (placePointer(element, panel, target).crowded) target.scrollIntoView({ ...scroll, block: "start" });
    }
    measure();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    observer.observe(panel);
    if (target) observer.observe(target);
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
    };
  }, [target, index, title, description, isExample]);

  function handleKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      if (event.key === "ArrowRight") onNext();
      else if (index > 0) onBack();
    }
  }
  const arrow = layout?.arrow;
  const arrowPath = arrow && `M0 ${arrow.length}V2 M-7 10 0 2 7 10`;
  const last = index === total - 1;
  return <dialog ref={dialog} className={styles.overlay} aria-labelledby={`${id}-title`}
    aria-describedby={`${id}-step ${id}-description`} onKeyDown={handleKey}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    {layout?.focus ? <div aria-hidden="true" className={styles.spotlight} style={layout.focus} /> :
      <div aria-hidden="true" className={styles.scrim} />}
    {arrow && <svg className={styles.arrow} aria-hidden="true">
      <g transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.rotation})`}>
        <path d={arrowPath} className={styles.arrowOutline} />
        <path d={arrowPath} />
      </g>
    </svg>}
    <section ref={card} className={styles.card} style={layout?.card}>
      <div className={styles.header}>
        <span id={`${id}-step`}>Station tour <span aria-hidden="true">·</span> Step {index + 1} of {total}{isExample && <> <span aria-hidden="true">·</span> Sample data</>}</span>
        <button type="button" className={styles.close} aria-label="Close tour" onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      <div className={styles.copy}>
        <h2 id={`${id}-title`} ref={heading} tabIndex={-1} aria-describedby={`${id}-step ${id}-description`}>{title}</h2>
        <p id={`${id}-description`}>{description}</p>
      </div>
      <footer className={styles.controls}>
        <button type="button" className={styles.back} disabled={index === 0} onClick={onBack}><Icon name="left" size={16} />Back</button>
        <button type="button" className={styles.next} onClick={onNext}>{last ? "Finish tour" : "Next"}<Icon name={last ? "check" : "right"} size={16} /></button>
      </footer>
    </section>
  </dialog>;
}
