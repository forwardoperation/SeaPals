import { useEffect, useRef, useState } from "react";
import { allCards, cardsById, getCardImage } from "@/data/cards";
import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import DiscoveryPack from "./DiscoveryPack.jsx";
import { CARDS_PER_PACK } from "./collection.mjs";
import { SHOP_ITEMS, WIN_CREDITS, newShopPurchaseId } from "./digitalShop.mjs";
import { deckArtwork } from "./PlayLobby.jsx";
import { Icon } from "./Icon.jsx";
import PlayerAccount from "./PlayerAccount.jsx";
import "./home-destinations.css";

function DestinationLink({ route, icon, children, detail, onClick }) {
  const Element = onClick ? "button" : "a";
  const action = onClick ? { type: "button", onClick } : { href: `#${route}` };
  return <Element className="destination-link" {...action}>
    <span className="destination-link-symbol"><Icon name={icon} /></span>
    <span className="destination-link-text"><strong>{children}</strong>{detail && <small>{detail}</small>}</span>
    <Icon name="chevron" className="destination-chevron" />
  </Element>;
}

function PlayerProfile({ ranked, onRankedChange, collection, completedLessonIds, activeDeck, matchSummary, storage }) {
  const owned = allCards.filter(({ id }) => collection.cards[id] > 0).length;
  return <>
    <PlayerAccount storage={storage} onRankedChange={onRankedChange} />
    <h2 className="player-device-title">Your progress</h2>
    <div className="destination-rank">
      <span className="destination-rank-mark"><Icon name="trophy" /></span>
      <div><span className="destination-label">Online rank</span><h2>{ranked ? ranked.place ? `#${ranked.place}` : "Unranked" : "—"}</h2></div>
      {ranked && <span className="destination-points"><strong>{ranked.rating}</strong> rating</span>}
    </div>
    <dl className="destination-record">
      <div><dt>Casual games</dt><dd>{matchSummary.played}</dd></div>
      <div><dt>Casual wins</dt><dd>{matchSummary.wins}</dd></div>
      <div><dt>Ranked wins</dt><dd>{ranked?.wins ?? "—"}</dd></div>
    </dl>
    <a href="#decks" className="destination-active-deck">
      <img src={deckArtwork(activeDeck)} alt="" />
      <span><small className="destination-label">Active deck</small><strong>{activeDeck.name}</strong></span>
      <Icon name="chevron" className="destination-chevron" />
    </a>
    <div className="destination-list" aria-label="Collection and lessons">
      <DestinationLink route="collection" icon="collection" detail={`${owned} of ${allCards.length} cards collected`}>Card Dex</DestinationLink>
      <DestinationLink route="learn" icon="learn" detail={`${completedLessonIds.length} of ${SIMULATOR_V2_LESSONS.length} lessons complete`}>Learn</DestinationLink>
    </div>
  </>;
}

function Inbox({ collection, onSelectPack }) {
  const packs = Object.entries(collection.packs).reverse();
  const ready = packs.filter(([, pack]) => !pack.cardIds);
  const opened = packs.filter(([, pack]) => pack.cardIds);
  return <>
    {ready.length > 0
      ? <section className="destination-section">
        <h2>Ready to collect <span>{ready.length}</span></h2>
        <div className="destination-list">{ready.map(([id, pack]) =>
          <DestinationLink key={id} icon="pack" onClick={() => onSelectPack(id)} detail="Discovery pack ready to open">{pack.label}</DestinationLink>
        )}</div>
      </section>
      : <div className="destination-clear"><Icon name="check" /><p>You’re all caught up.</p></div>}
    {opened.length > 0 && <section className="destination-section">
      <h2>Opened packs</h2>
      <ul className="destination-history">{opened.map(([id, pack]) =>
        <li key={id}><Icon name="check" /><div><strong>{pack.label}</strong><small>{pack.cardIds.length} cards added to your collection</small></div></li>
      )}</ul>
    </section>}
  </>;
}

function Menu() {
  return <nav className="destination-list" aria-label="App menu">
    <DestinationLink route="profile" icon="profile">Profile</DestinationLink>
    <DestinationLink route="inbox" icon="inbox">Inbox</DestinationLink>
    <DestinationLink route="collection" icon="collection">Card Dex</DestinationLink>
    <DestinationLink route="learn" icon="learn">Guided lessons</DestinationLink>
    <DestinationLink route="settings" icon="settings">Settings</DestinationLink>
    <DestinationLink route="rules" icon="learn">Rulebook</DestinationLink>
  </nav>;
}

function ShopArt({ item }) {
  if (item.cardId) return <img className="shop-card-art" alt="" src={getCardImage(cardsById[item.cardId])} />;
  return <span className="shop-pack-art"><DiscoveryPack /></span>;
}

function Checkout({ item, collection, wallet, onPurchase, onSelectPack, onClose, saveError, onRetrySave }) {
  const dialog = useRef(null);
  const [id] = useState(newShopPurchaseId);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const complete = Boolean(collection.receipts?.[id]);
  const missing = item.price - wallet.balance;
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  function buy() {
    if (submitted) return;
    try {
      onPurchase(item.id, id);
      setSubmitted(true);
    } catch (cause) {
      setError(cause.message);
    }
  }

  return <dialog ref={dialog} className="app-modal shop-checkout" aria-labelledby="checkout-title"
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <button className="modal-close" aria-label="Close" onClick={onClose}>×</button>
    <ShopArt item={item} />
    <h2 id="checkout-title">{item.label}</h2>
    {complete ? <>
      <p role="status">{item.cardId ? "One copy added to your collection." : "Your pack is ready to open."}</p>
      {item.cardId ? <a className="primary-button" href="#collection">View Card Dex<Icon name="arrow" /></a>
        : <button className="primary-button" onClick={() => onSelectPack(`shop:${id}`)}>Go to Collect<Icon name="arrow" /></button>}
    </> : <>
      <p>{item.cardId ? "Add one copy to your collection." : `Receive a digital pack of ${CARDS_PER_PACK} different cards.`}</p>
      <div className="shop-checkout-total"><span>Price</span><strong>{item.price} credits</strong></div>
      <div className="shop-checkout-total"><span>Your balance</span><strong>{wallet.balance} credits</strong></div>
      {error && <p role="alert">{error}</p>}
      {submitted && saveError ? <><p role="alert">This purchase is waiting to save.</p><button className="primary-button" onClick={onRetrySave}>Retry saving</button></> : <button type="button" className="primary-button" onClick={buy} disabled={submitted || missing > 0}>
        {submitted ? "Saving purchase…" : missing > 0 ? `Need ${missing} more credits` : `Buy for ${item.price} credits`}
      </button>}
    </>}
  </dialog>;
}

function Challenges({ wallet }) {
  return <section className="destination-section shop-challenges" aria-label="Credit challenges">
    <p>Completed challenges award credits automatically.</p>
    <ul className="destination-list">{wallet.challenges.map(({ id, label, reward, route, current, target }) =>
      <li key={id}>
        <span className="shop-challenge-progress" aria-label={`${current} of ${target} complete`}>{current === target ? <Icon name="check" /> : `${current}/${target}`}</span>
        <div><strong>{label}</strong><small>{reward} credits{current === target ? " earned" : ""}</small></div>
        {current < target && <a href={`#${route}`} aria-label={label}><Icon name="chevron" /></a>}
      </li>
    )}</ul>
  </section>;
}

function Shop({ wallet, collection, onPurchase, onSelectPack, saveError, onRetrySave }) {
  const ready = Object.values(collection.packs).filter(pack => !pack.cardIds).length;
  const [challenges, setChallenges] = useState(false);
  const [selected, setSelected] = useState(null);
  return <>
    <div className="destination-list">
      <DestinationLink route="collect" icon="pack" detail={ready ? `${ready} ${ready === 1 ? "pack" : "packs"} ready to open` : "View your discovery packs"}>Collect</DestinationLink>
    </div>
    <div className="destination-filters" role="group" aria-label="Shop sections">
      <button aria-pressed={!challenges} onClick={() => setChallenges(false)}>Digital items</button>
      <button aria-pressed={challenges} onClick={() => setChallenges(true)}>Challenges</button>
    </div>
    {challenges ? <Challenges wallet={wallet} /> : <div className="shop-shelf">
      {SHOP_ITEMS.map((item) => <button type="button" key={item.id} className={item.cardId ? "shop-item" : "shop-item shop-pack"}
        onClick={() => setSelected(item)} aria-label={`${item.label}, ${item.price} credits`}>
        <ShopArt item={item} />
        <span className="shop-item-info"><strong>{item.label}</strong>
          <small>{item.cardId ? `${collection.cards[item.cardId] ?? 0} owned` : `${CARDS_PER_PACK} digital cards`}</small>
          <b>{item.price} credits</b>
        </span>
      </button>)}
    </div>}
    {selected && <Checkout item={selected} collection={collection} wallet={wallet} onPurchase={onPurchase}
      onSelectPack={onSelectPack} saveError={saveError} onRetrySave={onRetrySave} onClose={() => setSelected(null)} />}
  </>;
}

const titles = { profile: "Profile", inbox: "Inbox", menu: "Menu", shop: "Shop" };

export function HomeDestinations({ route, ranked, onRankedChange, activeDeck, collection, completedLessonIds, matchSummary, onSelectPack, wallet, onPurchase, saveError, onRetrySave, storage }) {
  return <section className={`home-destination destination-${route}`} aria-labelledby="destination-title">
    <header className="library-heading">
      <h1 id="destination-title">{titles[route]}</h1>
      {route === "shop" && <div className="shop-wallet">
        <div><Icon name="credits"/><strong>{wallet.balance}</strong> credits</div>
        <span>{WIN_CREDITS} per Casual win</span>
      </div>}
    </header>
    {route === "profile" && <PlayerProfile ranked={ranked} onRankedChange={onRankedChange} activeDeck={activeDeck} collection={collection} storage={storage}
      completedLessonIds={completedLessonIds} matchSummary={matchSummary} />}
    {route === "inbox" && <Inbox collection={collection} onSelectPack={onSelectPack} />}
    {route === "menu" && <Menu />}
    {route === "shop" && <Shop wallet={wallet} collection={collection} onPurchase={onPurchase} onSelectPack={onSelectPack} saveError={saveError} onRetrySave={onRetrySave} />}
  </section>;
}
