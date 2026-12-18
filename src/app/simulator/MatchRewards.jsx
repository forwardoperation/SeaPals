export default function MatchRewards({ rewards }) {
  if (!rewards) return null;
  const { credits, rank, challenges } = rewards;
  return <section className="match-rewards" aria-label="Match rewards">
    <dl>
      <div><dt>Credits earned</dt><dd>{credits > 0 ? "+" : ""}{credits}</dd></div>
      {rank && <div><dt>Rank points</dt><dd>{rank.change > 0 ? "+" : ""}{rank.change} <small>· {rank.name} ({rank.points})</small></dd></div>}
      {rewards.pack && <div><dt>Dive Pack</dt><dd>+9 cards</dd></div>}
    </dl>
    {challenges.length > 0 && <ul aria-label="Challenges completed">{challenges.map((challenge) => <li key={challenge.id}>
      <span>{challenge.label}</span><strong>+{challenge.reward} credits</strong>
    </li>)}</ul>}
  </section>;
}
