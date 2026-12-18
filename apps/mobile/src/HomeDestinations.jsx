import { useCallback, useEffect, useRef, useState } from "react";
import AdultCards from "./AdultCards.jsx";
import { BadgeShelf } from "./Progression.jsx";
import { allCards, cardsById, getCardImage } from "@/data/cards";
import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { SHOP_ITEMS, SHOP_BY_ID, hasEnoughCopies, MATCH_CREDITS, newShopPurchaseId } from "./digitalShop.mjs";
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
    <BadgeShelf collection={collection} lessons={completedLessonIds} matches={matchSummary} />
    <h2 className="player-device-title">Your progress</h2>
    <div className="destination-rank">
      <span className="destination-rank-mark"><Icon name="trophy" /></span>
      <div><span className="destination-label">Online rank</span><h2>{ranked ? ranked.place ? `#${ranked.place}` : "Unranked" : "—"}</h2></div>
      {ranked && <span className="destination-points"><strong>{ranked.rating}</strong> rating</span>}
    </div>
    <dl className="destination-record">
      <div><dt>Games played</dt><dd>{matchSummary.played}</dd></div>
      <div><dt>Total wins</dt><dd>{matchSummary.wins}</dd></div>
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
          <DestinationLink key={id} icon="pack" onClick={() => onSelectPack(id)} detail="Dive Pack ready to open">{pack.label}</DestinationLink>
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
  return <img className="shop-card-art" alt="" loading="lazy" src={getCardImage(cardsById[item.cardId])} />;
}

function Checkout({ item, returnDeck, collection, wallet, onPurchase, onClose, saveError, onRetrySave }) {
  const dialog = useRef(null);
  const [id] = useState(newShopPurchaseId);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const complete = Boolean(collection.receipts?.[id]);
  const missing = item.price - wallet.balance;
  const enough = hasEnoughCopies(item, collection.cards);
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
      <p role="status">One copy added to your collection.</p>
      <a className="primary-button" href="#collection">View Card Dex<Icon name="arrow" /></a>
    </> : <>
      <p>One digital copy · {collection.cards[item.cardId] ?? 0} owned</p>
      {item.type === "Condition" && <p>For your collection only. Conditions are shared during play.</p>}
      <div className="shop-checkout-total"><span>Price</span><strong>{item.price} credits</strong></div>
      <div className="shop-checkout-total"><span>Your balance</span><strong>{wallet.balance} credits</strong></div>
      {error && <p role="alert">{error}</p>}
      {enough && !submitted ? <p>You already have every copy you can use.</p> : submitted && saveError ? <><p role="alert">This purchase is waiting to save.</p><button className="primary-button" onClick={onRetrySave}>Retry saving</button></> : <button type="button" className="primary-button" onClick={buy} disabled={submitted || missing > 0}>
        {submitted ? "Saving purchase…" : missing > 0 ? `Need ${missing} more credits` : `Buy for ${item.price} credits`}
      </button>}
    </>}
    {returnDeck && <a className="text-button" href={"#" + returnDeck}>Back to deck</a>}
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

function Shop({ wallet, collection, onPurchase, shopCard, purchases, saveError, onRetrySave }) {
  const ready = Object.values(collection.packs).filter(pack => !pack.cardIds).length;
  const [challenges, setChallenges] = useState(false);
  const [selected, setSelected] = useState(() => SHOP_BY_ID.get(shopCard?.id));
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All cards");
  const [adult, setAdult] = useState(false);
  const close = useCallback(() => setAdult(false), []);
  const shown = SHOP_ITEMS.filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase())
    && (filter === "All cards" || (filter === "Missing" && !collection.cards[item.id])
      || (filter === "Affordable" && wallet.balance >= item.price) || filter === item.rarity));
  return <>
    <div className="destination-list">
      <DestinationLink route="collect" icon="pack" detail={ready ? ready + (ready === 1 ? " pack" : " packs") + " ready to open" : "Earn a Dive Pack with each finished match"}>Collect</DestinationLink>
    </div>
    <div className="destination-filters" role="group" aria-label="Shop sections">
      <button aria-pressed={!challenges} onClick={() => setChallenges(false)}>Cards</button>
      <button aria-pressed={challenges} onClick={() => setChallenges(true)}>Challenges</button>
    </div>
    {challenges ? <Challenges wallet={wallet} /> : <>
      <div className="single-filters">
        <label className="collection-search"><Icon name="search" /><input type="search" aria-label="Find a card in the shop" placeholder="Search by name" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <select value={filter} aria-label="Filter shop" onChange={e => setFilter(e.target.value)}>
          {["All cards", "Missing", "Affordable", "Common", "Uncommon", "Rare", "Holo Rare"].map(option => <option key={option}>{option}</option>)}
        </select>
      </div>
      <div className="shop-caption"><small role="status">{shown.length} cards · Earn credits by playing</small>
        {purchases.enabled && <button className="text-button" onClick={() => setAdult(true)}>Grown-ups</button>}
      </div>
      <div className="shop-shelf">{shown.map(item =>
        <button type="button" key={item.id} className="shop-item" onClick={() => setSelected(item)}
          aria-label={item.label + ", " + item.price + " credits"}>
          <ShopArt item={item} />
          <span className="shop-item-info"><strong>{item.label}</strong>
            <small>{item.rarity} · {collection.cards[item.cardId] ?? 0} owned</small>
            <b><Icon name="credits" />{item.price} credits</b>
          </span>
        </button>)}
      </div>
      {!shown.length && <div className="quiet-note">No cards match these filters.
        <button className="secondary-button" onClick={() => { setQuery(""); setFilter("All cards"); }}>Show all cards</button>
      </div>}
    </>}
    {selected && <Checkout item={selected} returnDeck={selected.id === shopCard?.id && shopCard.returnDeck} collection={collection} wallet={wallet} onPurchase={onPurchase}
      saveError={saveError} onRetrySave={onRetrySave} onClose={() => setSelected(null)} />}
    {purchases.enabled && adult && <AdultCards purchases={purchases} collection={collection} close={close} />}
  </>;
}

const titles = { profile: "Profile", inbox: "Inbox", menu: "Menu", shop: "Shop" };

export function HomeDestinations({ route, shopCard, purchases, ranked, onRankedChange, activeDeck, collection, completedLessonIds, matchSummary, onSelectPack, wallet, onPurchase, saveError, onRetrySave, storage }) {
  return <section className={`home-destination destination-${route}`} aria-labelledby="destination-title">
    <header className="library-heading">
      <h1 id="destination-title">{titles[route]}</h1>
      {route === "shop" && <div className="shop-wallet">
        <div><Icon name="credits"/><strong>{wallet.balance}</strong> credits</div>
        <span>{MATCH_CREDITS} per finished match</span>
      </div>}
    </header>
    {route === "profile" && <PlayerProfile ranked={ranked} onRankedChange={onRankedChange} activeDeck={activeDeck} collection={collection} storage={storage}
      completedLessonIds={completedLessonIds} matchSummary={matchSummary} />}
    {route === "inbox" && <Inbox collection={collection} onSelectPack={onSelectPack} />}
    {route === "menu" && <Menu />}
    {route === "shop" && <Shop shopCard={shopCard} purchases={purchases} wallet={wallet} collection={collection} onPurchase={onPurchase} saveError={saveError} onRetrySave={onRetrySave} />}
  </section>;
}
