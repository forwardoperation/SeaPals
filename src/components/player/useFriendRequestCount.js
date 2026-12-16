"use client";

import { useEffect, useState } from "react";

// The dock and Friends view share one foreground poll. The feed forwards rows
// to mounted views only. It never caches names, codes or the list itself.
const feeds = new Map();

function createFeed(accountId, requestPlayer) {
  const listeners = new Set();
  let active;
  let timer;
  function stop() {
    clearTimeout(timer);
    active?.abort();
    active = null;
  }
  function publish(update, delay = 10000) {
    // A completed mutation takes priority over any older GET still in flight.
    stop();
    for (const listener of listeners) listener(update);
    if (!document.hidden && listeners.size) timer = setTimeout(refresh, delay);
  }
  async function refresh() {
    if (document.hidden || active) return;
    clearTimeout(timer);
    const controller = new AbortController();
    active = controller;
    try {
      const response = await requestPlayer("/api/players/friends", {
        headers: { "X-SeaRealm-Player": accountId },
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if ([401, 403, 409].includes(response.status)) {
        publish({ friends: null, error: data.error || "Open Profile to set up Friends." }, 60000);
      } else if (response.ok && Array.isArray(data.friends)) {
        publish({ friends: data.friends });
      } else {
        publish({ error: data.error || "Couldn’t load friends." });
      }
    } catch {
      if (!controller.signal.aborted) publish({ error: "Couldn’t refresh friends. Check your connection and retry." });
    }
  }
  function visible() {
    if (document.hidden) stop();
    else void refresh();
  }
  document.addEventListener("visibilitychange", visible);
  window.addEventListener("online", visible);
  window.addEventListener("pageshow", visible);
  return {
    refresh() { stop(); return refresh(); },
    publish,
    subscribe(listener, listView) {
      listeners.add(listener);
      // A new profile may have just been created while the dock was polling.
      if (listView) stop();
      void refresh();
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        stop();
        feeds.delete(accountId);
        document.removeEventListener("visibilitychange", visible);
        window.removeEventListener("online", visible);
        window.removeEventListener("pageshow", visible);
      };
    },
  };
}

function subscribe(accountId, requestPlayer, listener, listView = false) {
  if (!accountId) return;
  if (!feeds.has(accountId)) feeds.set(accountId, createFeed(accountId, requestPlayer));
  return feeds.get(accountId).subscribe(listener, listView);
}

export function useFriendRequestCount(accountId, requestPlayer = fetch) {
  const [inbox, setInbox] = useState(null);
  useEffect(() => subscribe(accountId, requestPlayer, ({ friends }) => {
    if (friends === undefined) return;
    const count = friends?.filter(row => row.status === "received").length ?? 0;
    setInbox(old => old?.accountId === accountId && old.count === count ? old : { accountId, count });
  }), [accountId, requestPlayer]);
  return inbox && inbox.accountId === accountId ? inbox.count : 0;
}

export function usePlayerFriends(accountId, requestPlayer) {
  const [state, setState] = useState(null);
  useEffect(() => subscribe(accountId, requestPlayer, update => {
    setState(old => ({ accountId, friends: old?.accountId === accountId ? old.friends : null, error: "", ...update }));
  }, true), [accountId, requestPlayer]);
  return {
    friends: state?.accountId === accountId ? state?.friends : null,
    loadError: state?.accountId === accountId ? state?.error : "",
    refresh: () => feeds.get(accountId)?.refresh(),
    update: friends => feeds.get(accountId)?.publish({ friends }),
  };
}
