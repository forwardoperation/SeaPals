"use client";

import { useEffect, useRef, useState } from "react";
import { normalizeFriendCode } from "../../lib/friendCode.mjs";
import { FriendMatchList, friendMatchLink, useFriendMatches } from "./FriendMatchInvites";
import { usePlayerFriends } from "./useFriendRequestCount.js";
import "./player-friends.css";

export default function PlayerFriends({ accountId, friendCode, requestPlayer = fetch, playOnly = false, onRankedChange }) {
  const matchList = useFriendMatches({ accountId, requestPlayer, onRankedChange });
  const { friends, loadError, refresh, update } = usePlayerFriends(accountId, requestPlayer);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [copyMessage, setCopyMessage] = useState("");
  const ownCode = useRef(null);
  const active = useRef(null);
  const writing = useRef(false);
  useEffect(() => () => active.current?.abort(), [accountId]);

  async function request(action) {
    if (writing.current) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    writing.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await requestPlayer("/api/players/friends", {
        method: "POST",
        headers: { "X-SeaRealm-Player": accountId, "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
        body: JSON.stringify(action),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if ([401, 403, 409].includes(response.status)) update(null);
        throw new Error(result.error || "Couldn’t load friends.");
      }
      if (!Array.isArray(result.friends)) throw new Error("Couldn’t read the friends list.");
      update(result.friends);
      if (action.action === "request") {
        setCode("");
        const sent = result.friends.find(row => row.status === "sent" && !friends?.some(old => old.id === row.id));
        setNotice(sent ? { id: sent.id, text: "Request sent. Your friend can accept it in Profile." }
          : { text: "You’re already friends or a request is pending. Check your friends list." });
      }
      setConfirmRemove(null);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError || cause instanceof SyntaxError
        ? "Couldn’t connect to Friends. Check your connection and retry."
        : cause.message);
    } finally {
      writing.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(friendCode);
      setCopyMessage("Code copied.");
    } catch {
      ownCode.current?.focus();
      ownCode.current?.select();
      setCopyMessage("Select Copy to share your code.");
    }
  }

  async function challenge(friendship) {
    if (writing.current) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    writing.current = true;
    setBusy(true);
    try {
      const response = await requestPlayer("/api/players/matches", {
        method: "POST", credentials: "same-origin", signal: controller.signal,
        headers: { "Content-Type": "application/json", "X-SeaRealm-Player": accountId },
        body: JSON.stringify({ action: "invite", friendship }),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(result.error || "Couldn’t send the challenge.");
      window.location.assign(friendMatchLink(result.id));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError || cause instanceof SyntaxError ? "Couldn’t connect. Try your challenge again." : cause.message);
    } finally {
      writing.current = false;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const normalizedCode = normalizeFriendCode(code);
  const matches = playOnly ? matchList.matches.filter(row => ["invited", "selecting", "playing"].includes(row.status)) : matchList.matches;
  const playing = new Set(matches.map(row => row.friendship));
  const visibleFriends = playOnly ? friends?.filter(row => !playing.has(row.id)) : friends;
  function group(status, label) {
    const rows = visibleFriends?.filter((row) => row.status === status);
    if (!rows?.length) return null;
    return <div className="player-friend-group" key={status}>{(!playOnly || status !== "friend") && <h3>{label}</h3>}
      <ul>{rows.map(({ id, name }) => <li key={id}>
        <span>{name}</span><div>
          {status === "received" && <><button type="button" className="friend-primary" disabled={busy} onClick={() => void request({ action: "accept", id })}>Accept</button>
            <button type="button" disabled={busy} onClick={() => void request({ action: "decline", id })}>Decline</button></>}
          {status === "sent" && <button type="button" disabled={busy} onClick={() => void request({ action: "cancel", id })}>Cancel request</button>}
          {status === "friend" && confirmRemove !== id && <button type="button" className="friend-primary" disabled={busy}
            onClick={() => void challenge(id)}>Challenge</button>}
          {!playOnly && status === "friend" && (confirmRemove === id
            ? <><button type="button" disabled={busy} onClick={() => void request({ action: "remove", id })}>Remove friend</button>
              <button type="button" disabled={busy} onClick={() => setConfirmRemove(null)}>Keep</button></>
            : <button type="button" disabled={busy} onClick={() => setConfirmRemove(id)}>Remove</button>)}
        </div></li>)}</ul></div>;
  }

  return <section className="player-friends" aria-labelledby="player-friends-heading">
    <div className="player-friends-heading"><h2 id="player-friends-heading">{playOnly ? "Your friends" : "Friends"}</h2>
      <button type="button" disabled={busy} onClick={() => { setError(""); setNotice(""); void refresh(); void matchList.refresh(); }}>Refresh</button></div>
    {group("received", "Friend requests")}
    {!playOnly && <>
      <label htmlFor="your-friend-code">Your friend code</label>
      <div className="player-friends-entry"><input id="your-friend-code" ref={ownCode} readOnly value={friendCode.match(/.{1,4}/g)?.join("-") ?? friendCode}
        onFocus={(event) => event.target.select()} /><button type="button" onClick={copyCode}>Copy</button></div>
      {copyMessage && <small role="status">{copyMessage}</small>}
    </>}
    <FriendMatchList matches={matches} error={matchList.error} />
    <form onSubmit={(event) => { event.preventDefault(); if (friends && normalizedCode) void request({ action: "request", code: normalizedCode }); }}>
      <label htmlFor="add-player-code">Add a friend</label>
      <div className="player-friends-entry"><input id="add-player-code" maxLength={32} autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="characters"
        placeholder="Enter their friend code" value={code} disabled={busy}
        onChange={(event) => { setCode(event.target.value); setNotice(""); setError(""); }} />
        <button type="submit" disabled={busy || !friends || !normalizedCode}>Send request</button></div>
      {code && !normalizedCode && <small>Use the 12 characters from your friend’s code in Profile.</small>}
    </form>
    {notice && (!notice.id || friends?.some(row => row.id === notice.id && row.status === "sent")) &&
      <p role="status">{notice.text}</p>}
    {(error || loadError) && <p className="player-friends-error" role="alert">{error || loadError}</p>}
    {!friends && !error && !loadError && <p role="status">Loading friends…</p>}
    {friends?.length === 0 && <p>{playOnly ? "Enter a friend’s code above. Once they accept, you can challenge them here."
      : "Share your code with a friend to connect."}</p>}
    {group("sent", "Sent requests")}
    {group("friend", "Your friends")}
    {playOnly && <a className="text-button" href="#profile">Manage friends and find your code</a>}
  </section>;
}
