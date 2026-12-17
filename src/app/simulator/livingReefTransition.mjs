const clamp = value => Math.max(0, Math.min(1, value));

// A single opaque midpoint hides asynchronous arena swaps without a second
// rendered scene or retained screen texture. New requests coalesce while loading.
export function createReefTransition({ commit, onError = () => {} }) {
  let phase = 'idle', amount = 0, pending = false, disposed = false;
  function beginCommit() {
    pending = false; phase = 'loading';
    Promise.resolve().then(()=>{if(!disposed)return commit();}).catch(onError).finally(() => {
      if (!disposed) phase = pending ? 'out' : 'in';
    });
  }
  return {
    request() {
      if (disposed) return;
      pending = true;
      if (phase !== 'loading') phase = 'out';
    },
    update(seconds, immediate = false) {
      if (disposed) return 0;
      const dt = Math.max(0, Math.min(.1, Number(seconds) || 0));
      if (phase === 'out') {
        amount = immediate ? 1 : clamp(amount + dt / .36);
        if (amount === 1 && pending) beginCommit();
      } else if (phase === 'in') {
        amount = immediate ? 0 : clamp(amount - dt / .66);
        if (!amount) phase = 'idle';
      }
      return amount * amount * (3 - 2 * amount);
    },
    get active() { return phase !== 'idle'; },
    get phase() { return phase; },
    dispose() { disposed = true; pending = false; phase = 'idle'; amount = 0; },
  };
}
