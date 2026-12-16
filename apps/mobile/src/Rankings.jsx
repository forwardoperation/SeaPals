import { useEffect, useState } from "react";
import { getPrebuiltDeckById } from "@/data/decks/prebuiltDecks";
import { Icon } from "./Icon.jsx";
import { deckArtwork } from "./PlayLobby.jsx";
import { playerRequest } from "./playerRequest.mjs";
import "./rankings.css";

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const fmt = n => Number.isFinite(n) ? number.format(n) : "—";
const percent = n => Number.isFinite(n) ? fmt(n) + "%" : "—";
const rate = (wins, total) => total ? wins * 100 / total : null;
const recordLabel = (count, win) => fmt(count) + (win ? count === 1 ? " win" : " wins" : count === 1 ? " loss" : " losses");
const outcomes = [["normal", "Played out"], ["concede", "Concessions"], ["timeout", "Timeouts"]];

// The private leaderboard and public game counts can fail independently.
// Never substitute the earlier mixed multiplayer report for Ranked totals.
function useReport(path, accountId) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState({ loading: true });
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 16000);
    let mounted = true;
    setResult(previous => ({ data: previous.data, loading: true }));
    async function read() {
      try {
        const response = await playerRequest(path, { signal: controller.signal,
          headers: accountId ? { "X-SeaRealm-Player": accountId } : {} });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (accountId ? !data.player || !Array.isArray(data.leaderboard) :
          !data.available || data.scope !== "ranked") throw new Error();
        if (mounted) setResult({ data });
      } catch {
        if (mounted) setResult({ error: true });
      } finally { clearTimeout(timeout); }
    }
    void read();
    return () => { mounted = false; clearTimeout(timeout); controller.abort(); };
  }, [accountId, path, revision]);
  return { ...result, refresh: () => setRevision(n => n + 1) };
}

function Status({ report, name }) {
  if (report.error) return <div className="standings-note" role="alert">
    <p>Couldn’t load {name}. Check your connection and try again.</p>
    <button onClick={report.refresh}>Try again</button>
  </div>;
  return <p className="standings-note" role="status">Loading {name}…</p>;
}

function Place({ place }) {
  if (place > 3) return <span className="standings-place">{place}</span>;
  return <span className="standings-medal" data-place={place}>
    <svg viewBox="0 0 32 36" aria-hidden="true">
      <path d="M7 18h18l3 16-12-6-12 6Z" fill="currentColor" opacity=".58" />
      <path d="M16 1 27 5l3 10-5 10-9 4-9-4-5-10L5 5Z" fill="currentColor" />
      <circle cx="16" cy="15" r="11" fill="#092438" />
      <circle cx="16" cy="15" r="9.5" fill="none" stroke="currentColor" opacity=".52" />
    </svg>
    <b>{place}</b>
  </span>;
}

function Leaderboard({ report }) {
  const [expanded, setExpanded] = useState(false);
  const board = report.data?.leaderboard;
  const top = 5;
  const mine = board?.findIndex(row => row.self);
  const cutoff = !expanded && board?.length > top;
  const visible = cutoff ? board.slice(0, top) : board;
  const row = entry => <tr key={entry.alias} className={entry.self ? "standings-self" : undefined}>
    <td><Place place={entry.place} /></td>
    <th scope="row">{entry.alias}{entry.self && <small>You</small>}</th>
    <td>{entry.wins}–{entry.losses}</td>
    <td>{fmt(entry.rating)}</td>
  </tr>;
  return <section className="standings-card standings-table" aria-labelledby="board-title">
    <div className="standings-title">
      <h2 id="board-title">Leaderboard</h2>
      {!!board?.length && <span>{board.length} {board.length === 1 ? "player" : "players"}</span>}
    </div>
    {!board ? <Status report={report} name="the leaderboard" /> : !board.length ?
      <div className="standings-note"><p>Be the first on the board. Finish a rated match to earn a place.</p>
        <a href="#ranked">Play Ranked <Icon name="arrow" /></a></div> : <>
      <table aria-label="Ranked leaderboard">
        <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col" aria-label="Wins and losses">W–L</th><th scope="col">Rating</th></tr></thead>
        <tbody>{visible.map(row)}</tbody>
        {cutoff && mine >= top && <tbody>{row(board[mine])}</tbody>}
      </table>
      {board.length > top && <button className="standings-expand" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {expanded ? "Show top five" : "All " + board.length + " players"}<Icon name="chevron" /></button>}
      {mine === -1 && <p className="standings-foot">Finish a rated match to join the leaderboard.</p>}
    </>}
  </section>;
}

function Totals({ items }) {
  return <dl className="standings-totals">{items.map(([name,value]) =>
    <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function DeckStats({ decks, personal = false }) {
  return <section className="standings-card">
    <h3>Deck performance</h3>
    {!decks.length && <p className="standings-note">{personal ? "Play a match without a timeout to see your decks." : "No deck has enough results to show yet."}</p>}
    {decks.map(row => {
      const total = row.wins + row.losses;
      const starter = row.id !== "custom" && getPrebuiltDeckById(row.id);
      const winRate = rate(row.wins,total);
      return <div className="standings-deck" key={row.id}>
        {starter ? <img src={deckArtwork(starter)} loading="lazy" alt="" /> : <Icon name="decks" />}
        <div><strong>{row.name}</strong><small>{recordLabel(row.wins,true)} · {recordLabel(row.losses,false)}</small>
          <div className="standings-meter" aria-hidden="true"><i style={{ width: (winRate ?? 0) + "%" }} /></div>
        </div>
        <div><strong>{percent(winRate)}</strong><small>Win rate</small></div>
      </div>;
    })}
    <p className="standings-foot">Timeouts are excluded. Custom decks share one row.{!personal && " If both players bring the same deck, it records one win and one loss."}</p>
  </section>;
}

function MyStats({ report }) {
  const player = report.data?.player;
  if (!player) return <div className="standings-card"><Status report={report} name="your stats" /></div>;
  const total = player.wins + player.losses;
  if (!total) return <div className="standings-card standings-note">
    <p>Your first rated match will start your record. Everyone starts at 1,000 rating.</p>
    <a href="#ranked">Play Ranked <Icon name="arrow" /></a>
  </div>;
  const streak = player.currentStreak;
  return <>
    <section className="standings-card">
      <div className="standings-title"><h3>Your record</h3><span>#{player.place} · {fmt(player.rating)} rating</span></div>
      <Totals items={[["Win rate",percent(rate(player.wins,total))],["Wins",fmt(player.wins)],["Losses",fmt(player.losses)]]} />
      <div className="standings-label"><strong>Last {player.recent.length} {player.recent.length === 1 ? "match" : "matches"}</strong><small>Newest first</small></div>
      <ol className="standings-form">{player.recent.map((result, i) =>
        <li key={i} data-win={result === "W"} aria-label={result === "W" ? "Win" : "Loss"}>{result}</li>)}</ol>
      <div className="standings-line"><span>Current streak</span><b>{recordLabel(streak.count,streak.result === "W")}</b></div>
      <div className="standings-line"><span>Best win streak</span><b>{fmt(player.bestWinStreak)}</b></div>
    </section>
    <section className="standings-card">
      <h3>How your games ended</h3>
      {outcomes.map(([key, label]) => <div className="standings-line" key={key}>
        <span>{label}</span><b>{player.outcomes[key].wins} W · {player.outcomes[key].losses} L</b>
      </div>)}
    </section>
    <DeckStats decks={player.decks} personal />
  </>;
}

function AllStats({ report }) {
  const data = report.data;
  if (!data) return <div className="standings-card"><Status report={report} name="Ranked stats" /></div>;
  if (!data.ready || !data.overall) return <div className="standings-card standings-note">
    <p>Ranked stats appear after {data.minimumGames} finished games across {data.minimumPlayers} different players. You can check your own results in My stats.</p>
  </div>;
  const stats = data.overall;
  const results = [stats.normalWins,stats.concessions,stats.timeouts];
  return <>
    <section className="standings-card">
      <h3>Match results</h3>
      <Totals items={[["Finished",fmt(stats.games)],["Avg. rounds",fmt(stats.averageRounds)],["Timeout rate",percent(rate(stats.timeouts,stats.games))]]} />
      <div className="standings-stack" aria-hidden="true">{results.map((value,i) => <i key={i} style={{flex:value}} />)}</div>
      {outcomes.map(([key,label],i) => <div key={key} className="standings-line">
        <span><i data-tone={i} />{label}</span><b>{fmt(results[i])} <small>{percent(rate(results[i],stats.games))}</small></b>
      </div>)}
      <p className="standings-foot">In {fmt(stats.unansweredStarts)} of {fmt(stats.games + stats.unansweredStarts)} pairings, time ran out before both players moved. These pairings are excluded from finished games.</p>
    </section>
    {stats.firstGames > 0 && <section className="standings-card">
      <h3>Does going first help?</h3>
      <div className="standings-label"><span>First player <b>{percent(stats.firstWinRate)}</b></span><span>Second player <b>{percent(stats.secondWinRate)}</b></span></div>
      <div className="standings-stack" aria-hidden="true"><i style={{flex:stats.firstWinRate}} /><i style={{flex:stats.secondWinRate}} /></div>
      <p className="standings-foot">Win rates across {fmt(stats.firstGames)} matches without timeouts.</p>
    </section>}
    <DeckStats decks={data.decks} />
    {data.matchups.length > 0 && <section className="standings-card">
      <h3>Deck matchups</h3>
      {data.matchups.map(row => <div className="standings-pair" key={row.deckId + "/" + row.opponentDeckId}>
        <div><strong>{row.deckName}</strong><b>{row.wins} W</b></div>
        <div><strong>{row.opponentDeckName}</strong><b>{row.losses} W</b></div>
        <div className="standings-stack" aria-hidden="true"><i style={{flex:row.wins}} /><i style={{flex:row.losses}} /></div>
        <small>{fmt(row.games)} meetings · {percent(row.winRate)} won by {row.deckName}</small>
      </div>)}
    </section>}
    <p className="standings-fine">Deck and matchup results need at least {data.minimumGames} matches and {data.minimumPlayers} players per deck. A dash means there isn’t enough data yet.</p>
  </>;
}

export default function Rankings({ accountId }) {
  const board = useReport("/api/players/rankings", accountId);
  const stats = useReport("/api/simulator/multiplayer");
  const [personal, setPersonal] = useState(false);
  return <div className="standings">
    <div className="standings-bar">
      <a href="#home" className="choices-back"><Icon name="chevron" />Home</a>
      <button aria-label="Refresh rankings" onClick={() => { board.refresh(); stats.refresh(); }} disabled={!!(board.loading || stats.loading)}><Icon name="refresh" /></button>
    </div>
    <h1><Icon name="trophy" />Rankings</h1>
    <Leaderboard report={board} />
    <div className="standings-stats">
      <div className="standings-title"><h2>Ranked stats</h2><span>All time</span></div>
      <div className="standings-switch" role="group" aria-label="Ranked statistics">
        <button aria-pressed={!personal} onClick={() => setPersonal(false)}>All players</button>
        <button aria-pressed={personal} onClick={() => setPersonal(true)}>My stats</button>
      </div>
      {personal ? <MyStats report={board} /> : <AllStats report={stats} />}
      <details className="standings-info"><summary>How rankings work</summary>
        <p>Finish a Ranked match to appear under a sea creature alias. Your name and deck list stay private. All players start at 1,000. A win against a higher-rated opponent earns more points. Ties share a place.</p>
        <p>Conceding counts as a loss. A timeout changes ratings only after both players have moved. Only Ranked results count here.</p>
      </details>
    </div>
  </div>;
}
