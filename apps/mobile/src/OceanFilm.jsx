import { useEffect, useRef, useState } from "react";
import landscape from "./media/ocean-sunset-landscape.mp4?url";
import portrait from "./media/ocean-sunset-portrait.mp4?url";

// Keep the menu's vertical crop on the movie clock, even when iOS
// suspends playback, the network stalls or the movie loops.
function syncFraming({ currentTarget: video, type }) {
  const shot = video.getAnimations?.().find(item => item.animationName === "follow-swimmers");
  if (!shot) return;
  shot.currentTime = video.currentTime * 1000;
  if (video.paused || type === "waiting") shot.pause();
  else shot.play();
}

// Keep the habitat art visible until an actual frame plays, including when
// Low Power Mode blocks playback or the browser cannot decode the movie.
function Loop({ src }) {
  const ref = useRef(null);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const video = ref.current;
    function followVisibility() {
      if (document.hidden) video.pause();
      else video.play().catch(() => { if (video.paused) setPlaying(false); });
    }
    document.addEventListener("visibilitychange", followVisibility);
    followVisibility();
    return () => {
      document.removeEventListener("visibilitychange", followVisibility);
      video.pause();
    };
  }, []);

  return <video ref={ref} className="ocean-film" src={src} muted playsInline loop
    preload="none" disablePictureInPicture aria-hidden="true" tabIndex={-1}
    data-playing={playing} onPlaying={event => { syncFraming(event); setPlaying(true); }}
    onPause={syncFraming} onWaiting={syncFraming} onSeeked={syncFraming}
    onError={() => setPlaying(false)} />;
}

export default function OceanFilm({ reducedMotion = false }) {
  const [source, setSource] = useState(null);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const tall = window.matchMedia("(orientation: portrait)");
    const connection = navigator.connection;
    // Pick a single URL before mounting the video. Rotating the device can
    // change the framing, but switching between menu pages keeps the loop.
    function update() {
      setSource(motion.matches || connection?.saveData ? null : tall.matches ? portrait : landscape);
    }
    const queries = [motion, tall, connection].filter(target => target?.addEventListener);
    queries.forEach(query => query.addEventListener("change", update));
    update();
    return () => queries.forEach(query => query.removeEventListener("change", update));
  }, []);

  return !reducedMotion && source ? <Loop key={source} src={source} /> : null;
}
