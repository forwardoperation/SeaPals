import { useCallback, useEffect, useRef, useState } from "react";
import PlayerFriends from "@/components/player/PlayerFriends";
import { CANONICAL_SITE_ORIGIN } from "@/lib/siteIdentity.mjs";
import { Icon } from "./Icon.jsx";

function OnlineProfile({ account, profile, onChange, onRefresh }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(profile?.displayName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);

  async function submit(signOut = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(signOut ? "/api/players/signout" : "/api/players/profile", {
        method: "POST", cache: "no-store", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-SeaRealm-Player": account.id },
        body: JSON.stringify(signOut ? {} : { displayName: name.trim() }),
      });
      const result = await response.json();
      if ([401, 403, 409].includes(response.status)) { onRefresh(); return; }
      if (!response.ok) throw new Error(result.error || "Couldn’t save your changes.");
      if (signOut) {
        window.dispatchEvent(new Event("searealm-account-changed"));
        onChange(null);
        return;
      }
      onChange(result);
      setEditing(false);
    } catch (cause) {
      setError(cause instanceof TypeError ? "Couldn’t connect. Check your connection and try again." : cause.message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <>
    <section className="player-identity">
      <div className="player-identity-heading">
        <span className="player-avatar"><Icon name="profile" /></span>
        <div><h2>{profile?.displayName ?? "Create your player profile"}</h2><small>{account.email}</small></div>
        {profile && !editing && <button className="text-button" onClick={() => { setName(profile.displayName); setEditing(true); }}>Edit name</button>}
      </div>
      {(!profile || editing) && <form className="player-name-form" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label htmlFor="player-display-name">Player name</label>
        <input id="player-display-name" required maxLength={32} autoComplete="nickname" value={name} onChange={event => setName(event.target.value)} />
        <small>Your friends will see this name.</small>
        <div><button className="primary-button" type="submit" disabled={busy || !name.trim()}>{profile ? "Save name" : "Create profile"}</button>
          {editing && <button className="text-button" type="button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>}</div>
      </form>}
      {error && <p role="alert">{error}</p>}
      <button className="player-signout" disabled={busy} onClick={() => void submit(true)}>Sign out</button>
    </section>
    {profile && <PlayerFriends accountId={account.id} friendCode={profile.friendCode} />}
  </>;
}

export default function PlayerAccount({ storage }) {
  const hosted = window.location.pathname.startsWith("/app/");
  const [state, setState] = useState({ status: hosted ? "loading" : "guest" });
  const [sync, setSync] = useState(() => storage?.getSyncStatus?.());
  useEffect(() => storage?.subscribeSync?.(() => setSync(storage.getSyncStatus())), [storage]);
  const active = useRef(null);
  const update = useCallback(result => {
    active.current?.abort();
    setState(result ? { ...result, status: "online" } : { status: "guest" });
  }, []);
  const refresh = useCallback(async () => {
    if (!hosted) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await fetch("/api/players/profile", { credentials: "same-origin", cache: "no-store", signal: controller.signal });
      if (controller.signal.aborted) return;
      if (response.status === 401) { update(null); return; }
      if (response.status === 403) { setState({ status: "approval" }); return; }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!controller.signal.aborted) update(result);
    } catch {
      if (!controller.signal.aborted) setState({ status: "offline" });
    }
  }, [hosted, update]);
  useEffect(() => {
    void refresh();
    const visible = () => { if (!document.hidden) void refresh(); };
    window.addEventListener("pageshow", visible);
    document.addEventListener("visibilitychange", visible);
    return () => { active.current?.abort(); window.removeEventListener("pageshow", visible); document.removeEventListener("visibilitychange", visible); };
  }, [refresh]);
  if (state.status === "online") return <>
    <OnlineProfile key={state.account.id} account={state.account} profile={state.profile} onChange={update} onRefresh={refresh} />
    {sync && sync.state !== "guest" && <div className="player-sync-status">
      <span role="status">{sync.message}</span>
      {["offline", "error"].includes(sync.state) && <button className="text-button" onClick={() => void storage.syncNow()}>Retry sync</button>}
    </div>}
  </>;
  if (state.status === "loading") return <p className="player-identity" role="status">Opening profile…</p>;
  if (state.status === "offline") return <div className="player-identity"><p role="status">Your online profile couldn’t load.</p>
    <button className="secondary-button" onClick={refresh}>Try again</button></div>;
  const approval = state.status === "approval";
  return <section className="player-identity">
    <div className="player-identity-heading"><span className="player-avatar"><Icon name="profile" /></span>
      <div><h2>{approval ? "Finish account setup" : "Guest player"}</h2><small>{hosted
        ? "Sign in to share a friend code, challenge a friend and sync your progress."
        : "Friend matches open in your browser. Solo progress stays on this device."}</small></div></div>
    <a className="primary-button" href={hosted ? "/app/account" : `${CANONICAL_SITE_ORIGIN}/app/account`} target={hosted ? undefined : "_blank"} rel="noreferrer">
      {approval ? "Continue account setup" : "Sign in or create account"}<Icon name="arrow" /></a>
  </section>;
}
