"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FriendMatchInvites, friendMatchLink } from "./FriendMatchInvites";
import "./player-friends.css";

const GROUPS = [
  { status: "received", label: "Friend requests" },
  { status: "friend", label: "Your friends" },
  { status: "sent", label: "Sent requests" },
];

export default function PlayerFriends({ accountId, friendCode, requestPlayer = fetch }) {
  const [friends, setFriends] = useState(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [copyMessage, setCopyMessage] = useState("");
  const ownCode = useRef(null);
  const active = useRef(null);
  const writing = useRef(false);
  const request = useCallback(async (action = null) => {
    if (writing.current) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    if (action) { writing.current = true; setBusy(true); }
    try {
      const response = await requestPlayer("/api/players/friends", {
        method: action ? "POST" : "GET",
        headers: { "X-SeaRealm-Player": accountId, ...(action && { "Content-Type": "application/json" }) },
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
        ...(action && { body: JSON.stringify(action) }),
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if ([401, 403, 409].includes(response.status)) setFriends(null);
        throw new Error(result.error || "Couldn’t load friends.");
      }
      if (!Array.isArray(result.friends)) throw new Error("Couldn’t read the friends list.");
      setFriends(result.friends);
      setError("");
      if (action?.action === "request") setCode("");
      if (action) setConfirmRemove(null);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof TypeError || cause instanceof SyntaxError
        ? "Couldn’t connect to Friends. Check your connection and retry."
        : cause.message);
    } finally {
      if (action) {
        writing.current = false;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [accountId, requestPlayer]);

  useEffect(() => {
    void request();
    const refresh = () => { if (document.visibilityState === "visible") void request(); };
    const interval = window.setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active.current?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [request]);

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
    writing.current = true;
    setBusy(true);
    try {
      const response = await requestPlayer("/api/players/matches", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-SeaRealm-Player": accountId },
        body: JSON.stringify({ action: "invite", friendship }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Couldn’t send the challenge.");
      window.location.assign(friendMatchLink(result.id));
    } catch (cause) {
      setError(cause instanceof TypeError || cause instanceof SyntaxError ? "Couldn’t connect. Try your challenge again." : cause.message);
    } finally { writing.current = false; setBusy(false); }
  }

  const normalizedCode = code.replace(/[\s-]/g, "").toUpperCase();
  return <section className="player-friends" aria-labelledby="player-friends-heading">
    <div className="player-friends-heading"><h2 id="player-friends-heading">Friends</h2>
      <button type="button" disabled={busy} onClick={() => void request()}>Refresh</button></div>
    <label htmlFor="your-friend-code">Your friend code</label>
    <div className="player-friends-entry"><input id="your-friend-code" ref={ownCode} readOnly value={friendCode.match(/.{1,4}/g)?.join("-") ?? friendCode}
      onFocus={(event) => event.target.select()} /><button type="button" onClick={copyCode}>Copy</button></div>
    {copyMessage && <small role="status">{copyMessage}</small>}
    <FriendMatchInvites accountId={accountId} requestPlayer={requestPlayer} />
    <form onSubmit={(event) => { event.preventDefault(); if (/^[A-F0-9]{12}$/.test(normalizedCode)) void request({ action: "request", code: normalizedCode }); }}>
      <label htmlFor="add-player-code">Add a friend</label>
      <div className="player-friends-entry"><input id="add-player-code" maxLength={16} autoComplete="off" spellCheck={false} autoCapitalize="characters"
        placeholder="Enter their friend code" value={code} onChange={(event) => setCode(event.target.value)} />
        <button type="submit" disabled={busy || !/^[A-F0-9]{12}$/.test(normalizedCode)}>Send request</button></div>
    </form>
    {error && <p className="player-friends-error" role="alert">{error}</p>}
    {!friends && !error && <p role="status">Loading friends…</p>}
    {friends?.length === 0 && <p>Share your code with a friend to connect.</p>}
    {GROUPS.map(({ status, label }) => {
      const rows = friends?.filter((row) => row.status === status);
      if (!rows?.length) return null;
      return <div className="player-friend-group" key={status}><h3>{label}</h3>
        <ul>{rows.map(({ id, name }) => <li key={id}>
          <span>{name}</span><div>
            {status === "received" && <><button type="button" className="friend-primary" disabled={busy} onClick={() => void request({ action: "accept", id })}>Accept</button>
              <button type="button" disabled={busy} onClick={() => void request({ action: "decline", id })}>Decline</button></>}
            {status === "sent" && <button type="button" disabled={busy} onClick={() => void request({ action: "cancel", id })}>Cancel request</button>}
            {status === "friend" && confirmRemove !== id && <button type="button" className="friend-primary" disabled={busy}
              onClick={() => void challenge(id)}>Challenge</button>}
            {status === "friend" && (confirmRemove === id
              ? <><button type="button" disabled={busy} onClick={() => void request({ action: "remove", id })}>Remove friend</button>
                <button type="button" disabled={busy} onClick={() => setConfirmRemove(null)}>Keep</button></>
              : <button type="button" disabled={busy} onClick={() => setConfirmRemove(id)}>Remove</button>)}
          </div></li>)}</ul></div>;
    })}
  </section>;
}
