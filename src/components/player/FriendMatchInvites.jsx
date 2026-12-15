"use client";

import { useEffect, useState } from "react";

export function friendMatchLink(id) {
  const insideApp = window.location.protocol === "capacitor:" || /^\/app\/(?:index\.html)?$/.test(window.location.pathname);
  return `${insideApp ? "" : "/app/"}#friend-match/${encodeURIComponent(id)}`;
}

export function FriendMatchInvites({ accountId, activeOnly = false, requestPlayer = fetch }) {
  const [matches, setMatches] = useState([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    let loading = false;
    async function refresh() {
      clearTimeout(timer);
      if (document.hidden || loading || controller.signal.aborted) return;
      loading = true;
      let delay = 8000;
      try {
        const reply = await requestPlayer("/api/players/matches", { credentials: "same-origin", cache: "no-store",
          headers: accountId ? { "X-SeaRealm-Player": accountId } : {}, signal: controller.signal });
        if ([401,403,409].includes(reply.status)) {
          setMatches([]);
          setError("");
          delay = 60000;
        } else {
          if (!reply.ok) throw new Error();
          const { matches: rows } = await reply.json();
          if (!Array.isArray(rows)) throw new Error();
          if (!controller.signal.aborted) { setMatches(rows); setError(""); }
        }
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t refresh friend matches. Reconnecting…");
      } finally {
        loading = false;
        if (!controller.signal.aborted && !document.hidden) timer = setTimeout(refresh, delay);
      }
    }
    void refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [accountId, requestPlayer]);
  const visible = activeOnly ? matches.filter(row => (row.status === "invited" && row.seat === 1)
    || row.status === "playing" || row.status === "selecting") : matches;
  if (!visible.length) return error && !activeOnly ? <p role="status">{error}</p> : null;
  return <section className="player-friend-matches" aria-label="Friend matches">
    {visible.map(row => {
      const peer = row.names[1 - row.seat];
      const label = row.status === "finished" ? (row.seat === row.winner ? "Victory" : "Defeat")
        : row.status === "playing" ? "Resume match" : row.status === "selecting" ? "Deck selection"
        : row.seat === 1 ? "Match invitation" : "Invitation sent";
      return <a key={row.id} href={friendMatchLink(row.id)}><span><small>{label}</small><strong>{peer}</strong></span>
        <span aria-hidden="true">→</span></a>;
    })}
    {error && <p role="status">{error}</p>}
  </section>;
}
