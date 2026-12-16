import { useEffect, useRef, useState } from "react";
import landscape from "./media/ocean-sunset-landscape.mp4?url";
import portrait from "./media/ocean-sunset-portrait.mp4?url";

import still from "./media/ocean-still.webp?url";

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
    data-playing={playing} onPlaying={() => setPlaying(true)}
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

  return <>
    <img className="ocean-still" src={still} alt="" fetchPriority="high" />
    {!reducedMotion && source && <Loop key={source} src={source} />}
  </>;
}
