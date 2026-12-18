import styles from "./ReefResults.module.css";

// Use the illustration window in the actual printed card. Reuse the board's
// cached image so an effect never has to wait for a second portrait download.
export function ReefPortrait({ card }) {
  return card?.image ? (
    <span className={styles.portrait} aria-hidden="true">
      <img src={card.image} alt="" />
    </span>
  ) : null;
}

export default function ReefActionResult({ event, cardsById, opponent, titleId, messageId }) {
  const source = cardsById[event.sourceCardId];
  const target = cardsById[event.defenderCardId];
  const flip = event.opponentCoinFlip?.result;
  const title = event.title?.replace(/^(?:Opponent|Player)['’]s /, "") ?? source?.name;
  return (
    <>
      <div className={styles.body}>
        <header className={styles.heading}>
          <ReefPortrait card={source} />
          <div>
            <div className={styles.eyebrow}>
              {opponent ? "Opponent" : "Your card"}
              {event.resultText && flip && <span>{flip === "heads" ? "Heads" : "Tails"}</span>}
              {event.resultText && event.actionCost != null && <span>{event.actionCost} RP</span>}
            </div>
            <h2 id={titleId}>{title}</h2>
          </div>
        </header>
        {event.message && <p id={messageId}>{event.resultText || event.message}</p>}
      </div>
      {target && (
        <div className={styles.target}>
          <ReefPortrait card={target} />
          <div><small>{event.success === false ? "Target" : "Affected"}</small><strong>{target.name}</strong></div>
        </div>
      )}
    </>
  );
}
