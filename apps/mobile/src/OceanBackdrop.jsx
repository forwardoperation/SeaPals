import OceanFilm from "./OceanFilm.jsx";

// Keep literal paths so the offline asset collector includes each habitat.
const habitats = {
  shallows: "/images/adventure/aquarium-reef-community-v1.webp",
  ruins: "/images/adventure/aquarium-reef-apex-v1.webp",
  open: "/images/adventure/aquarium-oceanic-apex-v1.webp",
  twilight: "/images/adventure/aquarium-deep-apex-v1.webp",
  vents: "/images/adventure/aquarium-deep-community-v1.webp",
  whale: "/images/promo/home-learn.webp",
};

const scenes = {
  home: "ruins", decks: "ruins", deck: "ruins", collection: "shallows", collect: "shallows",
  shop: "vents", profile: "whale", menu: "open", inbox: "vents", learn: "whale",
  rules: "twilight", settings: "open", "friend-match": "open",
};

function Shoal() {
  return <svg className="ocean-shoal" viewBox="0 0 240 105" fill="currentColor" focusable="false">
    <defs>
      <path id="reef-fish" d="M0 8Q6 2 16 3L21 0L20 4Q26 5 31 8L39 3L37 9L39 15L31 10Q24 12 20 12L18 15L14 12Q5 13 0 8Z" />
    </defs>
    <use href="#reef-fish" transform="translate(1 62) rotate(-9) scale(.8)" />
    <use href="#reef-fish" transform="translate(36 32) rotate(-6) scale(.5)" />
    <use href="#reef-fish" transform="translate(52 54) rotate(-12) scale(.95)" />
    <use href="#reef-fish" transform="translate(83 20) rotate(-6) scale(.64)" />
    <use href="#reef-fish" transform="translate(96 40) rotate(-4) scale(.58)" />
    <use href="#reef-fish" transform="translate(100 72) rotate(-10) scale(.7)" />
    <use href="#reef-fish" transform="translate(130 50) rotate(-8) scale(.82)" />
    <use href="#reef-fish" transform="translate(135 15) rotate(-5) scale(.42)" />
    <use href="#reef-fish" transform="translate(165 30) rotate(-10) scale(.5)" />
    <use href="#reef-fish" transform="translate(173 61) rotate(-4) scale(.42)" />
    <use href="#reef-fish" transform="translate(201 39) rotate(-7) scale(.35)" />
  </svg>;
}

export default function OceanBackdrop({ route, reducedMotion }) {
  const scene = scenes[route.split("/")[0]];
  return <div className="menu-ocean" data-habitat={scene ?? "floor"} aria-hidden="true">
    {scene ? <img key={scene} src={habitats[scene]} alt="" /> : <picture>
      <source media="(max-width: 700px)" srcSet="/images/backgrounds/ocean-dive-floor-mobile.webp" />
      <img src="/images/backgrounds/ocean-dive-floor.webp" alt="" />
    </picture>}
    <OceanFilm reducedMotion={reducedMotion} />
    {["open", "ruins", "shallows"].includes(scene) && <Shoal />}
  </div>;
}
