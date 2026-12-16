import OceanFilm from "./OceanFilm.jsx";

export default function OceanBackdrop({ reducedMotion }) {
  return <div className="menu-ocean" aria-hidden="true">
    <OceanFilm reducedMotion={reducedMotion} />
  </div>;
}
