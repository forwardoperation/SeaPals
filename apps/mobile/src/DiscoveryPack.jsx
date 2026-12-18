import { CARDS_PER_PACK } from "./collection.mjs";
import "./discovery-pack.css";

export default function DiscoveryPack() {
  return <span className="discovery-pack" aria-hidden="true">
    <img className="discovery-shark" src="/images/promo/home-ranked.webp" alt="" />
    <img className="discovery-logo" src="/images/brand/searealm-tcg-logo.png" alt="" />
    <span className="discovery-imprint">Dive Pack<small>{CARDS_PER_PACK} digital cards</small></span>
  </span>;
}
