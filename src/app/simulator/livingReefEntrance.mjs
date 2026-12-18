// Wait only for newly played swimmers with On Play text. A swimmer can be
// replaced with its authored mesh midway through loading, restarting its pose.
// A sibling with the same catalog id must never finish that entrance for it.
export function createEntranceGate(onChange) {
  const pending = new Map();
  let active = false;
  function publish() {
    if (active === Boolean(pending.size)) return;
    active = !active;
    onChange(active);
  }
  function clear() {
    pending.clear();
    publish();
  }
  return {
    clear,
    sync(plays, entries, enabled, canSwim, clock) {
      if (!enabled) return clear();
      for (const id of pending.keys()) {
        if (!entries.some(entry => entry.id === id)) pending.delete(id);
      }
      for (const entry of entries) {
        if (plays.has(entry.id) && !pending.has(entry.id) && canSwim(entry)) {
          pending.set(entry.id, { started: clock, settled: null });
        }
      }
      publish();
    },
    frame(records, ready, clock) {
      if (!active) return;
      for (const [id, wait] of pending) {
        const actor = records.get(id);
        if (!actor || !ready(actor.entry, actor)) {
          // Never hold up a decision for a missing asset or a slow download.
          if (clock - wait.started >= 1.5) pending.delete(id);
        } else if (!actor.pose || actor.pose.arriving) {
          wait.settled = null;
        } else {
          wait.settled ??= clock;
          if (clock - wait.settled >= .16) pending.delete(id);
        }
      }
      publish();
    },
  };
}
