import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { STORE_CACHE, cardRequest, deliverCard } from "./cardStore.mjs";

const native = Capacitor.getPlatform() === "ios" ? registerPlugin("CardStore") : null;

export function useCardPurchases(storage) {
  const [cached, setCached] = useState(() => storage.getItem(STORE_CACHE));
  const [enabled, setEnabled] = useState(storage.cardSales === true);
  const queue = useRef(Promise.resolve());
  const deliver = useCallback(tx => {
    const next = queue.current.then(() => deliverCard(storage, native, tx));
    queue.current = next.catch(() => {});
    return next;
  }, [storage]);
  const recover = useCallback(async (restore = false) => {
    const { transactions } = await native.recover({ restore });
    for (const tx of transactions) if (tx.accountId === storage.accountId) await deliver(tx);
    await storage.syncNow?.();
  }, [storage, deliver]);

  useEffect(() => {
    function update() {
      setCached(storage.getItem(STORE_CACHE));
      setEnabled(storage.cardSales === true);
    }
    update();
    const unsubscribe = storage.subscribe(error => { if (!error) update(); });
    const status = storage.subscribeSync?.(update);
    return () => { unsubscribe(); status?.(); };
  }, [storage]);

  useEffect(() => {
    if (!native) return;
    const listener = native.addListener("transaction", tx => {
      if (tx.accountId === storage.accountId) void deliver(tx).catch(() => {});
    });
    // Ask to Buy approvals and interrupted deliveries remain unfinished until acknowledged.
    const retry = () => { if (!document.hidden) void recover().catch(() => {}); };
    retry();
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
      void listener.then(handle => handle.remove());
    };
  }, [storage, deliver, recover]);

  const unlocked = useMemo(() => {
    try {
      const value = JSON.parse(cached ?? "[]");
      return Array.isArray(value) ? value : [];
    } catch { return []; }
  }, [cached]);
  return {
    enabled: Boolean(native && enabled), unlocked,
    send: () => cardRequest(storage.accountId, { action: "send" }),
    verify: async code => {
      const result = await cardRequest(storage.accountId, { action: "verify", code });
      if (!result.approved) throw new Error("Please try the code again.");
    },
    restore: () => recover(true),
    price: productId => native.price({ productId }),
    async buy(productId, displayPrice) {
      const tx = await native.buy({ productId, displayPrice, accountId: storage.accountId, environment: storage.cardEnvironment });
      if (tx.status === "pending" || tx.status === "cancelled") return tx.status;
      if (tx.productId !== productId) throw new Error("Please restore purchases to confirm this card.");
      return (await deliver(tx)) ? "delivered" : "revoked";
    },
  };
}
