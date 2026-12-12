import { useCallback, useEffect, useRef, useState } from "react";
import { TOUR } from "../data/tour";
import { TourPlayer } from "./TourPlayer";

/* Full-screen intro around the supplied cinematic (turbine-assembly.mp4, 1280×720, 12 s).
   Plays once, muted, inline; holds its final frame; never cropped (object-fit: contain on a matching
   stage gradient). Reduced motion or a load failure shows the extracted final frame (poster).
   The video is cinematic media, not a simulation result (ASSUMPTIONS A-12). */
const SRC = "/media/turbine-assembly.mp4";
const POSTER = "/media/turbine-poster.jpg";
/* Playback speed requested by Jean (2026-11-27): 12 s source plays in 8 s. The file itself is untouched. */
const PLAYBACK_RATE = 1.5;

export function Hero({ leaving, onEnter, onGame }: { leaving: boolean; onEnter: () => void; onGame: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const cta = useRef<HTMLButtonElement>(null);
  const [mode, setMode] = useState<"video" | "poster">(() =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "poster" : "video",
  );
  const [ended, setEnded] = useState(false);
  const [tour, setTour] = useState<{ index: number; playAll: boolean } | null>(null);
  const closeTour = useCallback(() => setTour(null), []);

  useEffect(() => {
    cta.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onEnter();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnter]);

  useEffect(() => {
    const v = video.current;
    if (mode !== "video" || !v) return;
    v.defaultPlaybackRate = PLAYBACK_RATE;
    v.playbackRate = PLAYBACK_RATE;
    v.play().catch(() => setMode("poster")); // autoplay refused → poster, no error shown
  }, [mode]);

  return (
    <section className={`hero${leaving ? " is-leaving" : ""}${ended || mode === "poster" ? " is-held" : ""}`} aria-label="GridLab 3D introduction">
      <div className="hero__media" aria-hidden>
        {mode === "video" ? (
          <video
            ref={video}
            src={SRC}
            poster={POSTER}
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            onEnded={() => setEnded(true)}
            onError={() => setMode("poster")}
          />
        ) : (
          <img src={POSTER} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
        )}
      </div>

      <header className="hero__nav">
        <span className="wordmark">GRIDLAB <i>3D</i></span>
        <button className="hero__skip" onClick={onEnter}>Skip intro</button>
      </header>

      <div className="hero__copy">
        <h1 className="hero__title">GRIDLAB&nbsp;3D</h1>
        <p className="hero__line">Power in <em>motion.</em></p>
        <p className="hero__lede">An interactive laboratory for exploring the dynamics and control of electrical power systems.</p>
        <div className="hero__ctas">
          <button ref={cta} className="btn btn--primary hero__cta" onClick={onEnter}>
            Enter Laboratory <span aria-hidden>→</span>
          </button>
          <button className="btn hero__game" onClick={onGame} title="Guess whether a run stays stable, then watch the solver's answer">
            Play: Stable or not?
          </button>
        </div>

        <nav className="hero__tour" aria-label="How it works: one explainer video per component">
          <div className="hero__tourhead">
            <span className="hero__tourlabel">How it works, part by part</span>
            <button className="hero__playall" onClick={() => setTour({ index: 0, playAll: true })}>
              <span aria-hidden>▶</span> Play all {TOUR.length}
            </button>
          </div>
          <ol className="hero__parts">
            {TOUR.map((v, i) => (
              <li key={v.id}>
                <button onClick={() => setTour({ index: i, playAll: false })}>
                  <span className="no">{v.id}</span> {v.title}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <p className="hero__note">Cinematic intro, not a simulation</p>

      {tour && (
        <TourPlayer index={tour.index} playAll={tour.playAll} onIndex={(index) => setTour((t) => (t ? { ...t, index } : t))} onClose={closeTour} />
      )}
    </section>
  );
}
