import { useEffect, useRef, useState } from "react";
import { observeOceanFootage } from "@/components/layout/oceanVideoPlayback.mjs";

const PHONE_QUERY = "(max-width: 700px)";
const FLOOR = "/images/backgrounds/ocean-dive-floor.webp";
const PHONE_FLOOR = "/images/backgrounds/ocean-dive-floor-mobile.webp";

function useMediaMatch(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    update();
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function ReefFootage({ src, poster }) {
  const video = useRef(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => observeOceanFootage(video.current, src), [src]);
  return <video ref={video} poster={poster} muted playsInline loop preload="none" tabIndex={-1}
    disablePictureInPicture disableRemotePlayback data-playing={playing}
    onPlaying={() => setPlaying(true)} onError={() => setPlaying(false)} onEmptied={() => setPlaying(false)} />;
}

export function MenuOcean({ reducedMotion }) {
  const phone = useMediaMatch(PHONE_QUERY);
  const systemReducedMotion = useMediaMatch("(prefers-reduced-motion: reduce)");
  const src = phone ? "/media/ocean-dive-floor-mobile.mp4" : "/media/ocean-dive-floor.mp4";
  return <div className="menu-ocean" aria-hidden="true">
    <picture>
      <source media={PHONE_QUERY} srcSet={PHONE_FLOOR} />
      <img src={FLOOR} alt="" />
    </picture>
    {!reducedMotion && !systemReducedMotion && <ReefFootage key={src} src={src} poster={phone ? PHONE_FLOOR : FLOOR} />}
  </div>;
}
