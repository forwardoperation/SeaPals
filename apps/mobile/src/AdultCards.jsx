import { useEffect, useRef, useState } from "react";
import { cardsById, getCardImage } from "@/data/cards";
import { SHOP_ITEMS, hasEnoughCopies } from "./digitalShop.mjs";

export default function AdultCards({ purchases, collection, close }) {
  const dialog = useRef(null);
  const [step, setStep] = useState("start");
  const [code, setCode] = useState("");
  const [query, setQuery] = useState("");
  const [item, setItem] = useState(null);
  const [price, setPrice] = useState(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (step !== "adult") return;
    const relock = () => { if (document.hidden) close(); };
    const timer = setTimeout(close, 5 * 60 * 1000);
    document.addEventListener("visibilitychange", relock);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", relock); };
  }, [step, close]);

  async function run(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch (error) { setMessage(error.message || "Please try again."); }
    finally { pending.current = false; setBusy(false); }
  }
  function pick(card) {
    setItem(card);
    setPrice(null);
    if (!purchases.unlocked.includes(card.id) && !hasEnoughCopies(card, collection.cards)) run(async () => {
      const offer = await purchases.price(card.productId);
      if (!offer.allowed) throw new Error("Purchases are disabled on this device.");
      setPrice(offer.displayPrice);
    });
  }
  async function buy() {
    const result = await purchases.buy(item.productId, price);
    setPrice(null);
    setMessage({
      delivered: "Card saved to this SeaRealm account.",
      pending: "Waiting for Apple approval. The card will arrive after approval.",
      cancelled: "Purchase cancelled.",
      revoked: "This purchase was refunded or revoked.",
    }[result]);
    setStep("done");
  }
  return <dialog className="app-modal adult-cards" aria-label="Grown-ups" ref={dialog}
    onCancel={event => { event.preventDefault(); close(); }}>
    <button type="button" className="modal-close" aria-label="Close" onClick={close}>×</button>
    {step === "start" && <>
      <h2>For grown-ups</h2>
      <p>Hand the device to the adult who manages this account. We’ll send a one-time code to their verified email.</p>
      <button className="primary-button" disabled={busy} onClick={() => run(async () => {
        await purchases.send(); setStep("code");
      })}>Send adult code</button>
    </>}
    {step === "code" && <form onSubmit={event => {
      event.preventDefault();
      run(async () => { await purchases.verify(code); setCode(""); setStep("adult"); });
    }}>
      <h2>Check your email</h2>
      <label>Adult verification code<input type="text" value={code} inputMode="numeric" autoComplete="off"
        onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 10))} /></label>
      <button className="primary-button" disabled={busy || code.length < 6}>Verify code</button>
    </form>}
    {step === "adult" && !item && <>
      <h2>Individual digital cards</h2>
      <p>One permanent copy per card and Apple Account, linked to this SeaRealm player. Extra copies come from play. Every card can be earned for free.</p>
      <button className="secondary-button" disabled={busy} onClick={() => run(async () => {
        await purchases.restore(); setMessage("Finished checking Apple purchases for this player.");
      })}>Restore purchases</button>
      <input type="search" aria-label="Find a digital card" value={query} placeholder="Find a digital card" onChange={e => setQuery(e.target.value)} />
      <div className="adult-card-list">{SHOP_ITEMS.filter(card => card.label.toLowerCase().includes(query.trim().toLowerCase())).map(card =>
        <button key={card.id} disabled={busy} onClick={() => pick(card)}>{card.label}
          <small>{purchases.unlocked.includes(card.id) ? "Purchased" : (collection.cards[card.id] ?? 0) + " owned"}</small>
        </button>)}</div>
    </>}
    {step === "adult" && item && <>
      <img className="shop-card-art" src={getCardImage(cardsById[item.cardId])} alt="" />
      <h2>{item.label}</h2>
      <p>One digital copy · {collection.cards[item.id] ?? 0} already owned</p>
      {item.type === "Condition" && <p>This shared Condition card is for the collection only.</p>}
      {purchases.unlocked.includes(item.id) ? <p>You already purchased this card.</p> :
        hasEnoughCopies(item, collection.cards) ? <p>You already have every copy you can use.</p> :
        price && <button className="primary-button" disabled={busy} onClick={() => run(buy)}>Buy with Apple · {price}</button>}
      <button className="text-button" disabled={busy} onClick={() => { setItem(null); setMessage(""); }}>Back to cards</button>
    </>}
    {step === "done" && <h2>{item.label}</h2>}
    <p role="status">{busy ? "Checking…" : message}</p>
    {step === "done" && <button className="primary-button" onClick={close}>Done</button>}
  </dialog>;
}
