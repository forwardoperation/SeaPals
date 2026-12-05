import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { allCards } from "@/data/cards";
import { storeLaunchProductIds, storeProductDefinitions } from "@/data/store/products";
import { getStoreProductPath } from "@/lib/store/productDetails.mjs";
import { SIMULATOR_V2_LESSONS } from "@/app/simulator/simulatorV2Lessons.mjs";
import { Icon } from "./Icon.jsx";
import "./home-destinations.css";

const products = storeProductDefinitions.filter(({ id }) => storeLaunchProductIds.includes(id));
const starterKit = products.find(({ id }) => id === "starter-kit");
const shopSections = [
  { label: "Decks", categories: ["expansion-decks"] },
  { label: "Dive packs", categories: ["dive-packs"] },
  { label: "Accessories", categories: ["game-accessories", "storage"] },
];
const catalogImages = {
  "starter-kit": "/images/store/print-thumbnails/starter-kit-v2.webp",
  "oceanic-dive-pack": "/images/store/print-thumbnails/dive-pack-oceanic.webp",
  "reef-dive-pack": "/images/store/print-thumbnails/dive-pack-reef.webp",
  "deep-dive-pack": "/images/store/print-thumbnails/dive-pack-deep.webp",
  "accessory-set": "/images/store/print-thumbnails/accessories-dice.webp",
  "card-binder": "/images/store/print-thumbnails/searealm-binder.webp",
};

function deckBox(id) {
  return `${import.meta.env.BASE_URL}deck-boxes/${id}.webp`;
}

function DestinationLink({ route, icon, children, detail, onClick }) {
  const Element = onClick ? "button" : "a";
  const action = onClick ? { type: "button", onClick } : { href: `#${route}` };
  return <Element className="destination-link" {...action}>
    <span className="destination-link-symbol"><Icon name={icon} /></span>
    <span className="destination-link-text"><strong>{children}</strong>{detail && <small>{detail}</small>}</span>
    <Icon name="chevron" className="destination-chevron" />
  </Element>;
}

function PlayerProfile({ collection, completedLessonIds, activeDeck, matchSummary }) {
  const owned = allCards.filter(({ id }) => collection.cards[id] > 0).length;
  const opened = Object.values(collection.packs).filter(({ cardIds }) => cardIds).length;
  return <>
    <div className="destination-rank">
      <span className="destination-rank-mark"><Icon name="trophy" /></span>
      <div><span className="destination-label">Local rank</span><h2>{matchSummary.rank}</h2></div>
      <span className="destination-points"><strong>{matchSummary.points}</strong> points</span>
    </div>
    <dl className="destination-record">
      <div><dt>Matches played</dt><dd>{matchSummary.played}</dd></div>
      <div><dt>Matches won</dt><dd>{matchSummary.wins}</dd></div>
      <div><dt>Ranked wins</dt><dd>{matchSummary.rankedWins}</dd></div>
    </dl>
    <a href="#decks" className="destination-active-deck">
      <img src={deckBox(activeDeck.id)} alt="" />
      <span><small className="destination-label">Active deck</small><strong>{activeDeck.name}</strong></span>
      <Icon name="chevron" className="destination-chevron" />
    </a>
    <div className="destination-list" aria-label="Collection and lessons">
      <DestinationLink route="collection" icon="collection" detail={`${owned} of ${allCards.length} cards collected`}>Card Dex</DestinationLink>
      <DestinationLink route="collect" icon="pack" detail={`${opened} ${opened === 1 ? "pack" : "packs"} opened`}>Collect</DestinationLink>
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
    <DestinationLink route="shop" icon="shop">Shop</DestinationLink>
    <DestinationLink route="settings" icon="settings">Settings</DestinationLink>
    <DestinationLink route="rules" icon="learn">Rulebook</DestinationLink>
  </nav>;
}

function ShopItem({ product, featured }) {
  const src = product.deckId ? deckBox(product.deckId) : catalogImages[product.id];
  const isKit = product.id === "starter-kit" || product.id === "accessory-set";
  return <details className={`destination-product${featured ? " destination-featured" : ""}`}>
    <summary>
      <span className="destination-product-art"><img src={src} alt="" loading={featured ? "eager" : "lazy"} /></span>
      <span className="destination-product-name">
        {featured && <small className="destination-label">Two-player tabletop game</small>}
        <strong>{product.shortName}</strong>
      </span>
      <Icon name="chevron" className="destination-chevron" />
    </summary>
    <div className="destination-product-detail">
      <p>{isKit ? product.details : product.description}</p>
      {!Capacitor.isNativePlatform() && <a href={`https://searealm.com${getStoreProductPath(product.id)}`} target="_blank" rel="noopener noreferrer">
        View in SeaRealm store <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span>
      </a>}
    </div>
  </details>;
}

function Shop() {
  const [section, setSection] = useState(shopSections[0]);
  const visible = products.filter(({ category }) => section.categories.includes(category));
  return <>
    {starterKit && <ShopItem product={starterKit} featured />}
    <div className="destination-filters" role="group" aria-label="Product categories">{shopSections.map((item) =>
      <button key={item.label} type="button" aria-pressed={section === item} onClick={() => setSection(item)}>{item.label}</button>
    )}</div>
    <div className="destination-products" aria-label={section.label}>{visible.map((product) =>
      <ShopItem key={product.id} product={product} />
    )}</div>
  </>;
}

const titles = { profile: "Profile", inbox: "Inbox", menu: "Menu", shop: "Shop" };

export function HomeDestinations({ route, activeDeck, collection, completedLessonIds, matchSummary, onSelectPack }) {
  return <section className={`home-destination destination-${route}`} aria-labelledby="destination-title">
    <header className="library-heading"><h1 id="destination-title">{titles[route]}</h1></header>
    {route === "profile" && <PlayerProfile activeDeck={activeDeck} collection={collection}
      completedLessonIds={completedLessonIds} matchSummary={matchSummary} />}
    {route === "inbox" && <Inbox collection={collection} onSelectPack={onSelectPack} />}
    {route === "menu" && <Menu />}
    {route === "shop" && <Shop />}
  </section>;
}
