import { useEffect, useRef } from "react";
import { TOUR } from "../data/tour";

/* Full-screen player for the explainer videos. "Play all" moves on to the next part when one ends.
   Escape closes the player only (the intro's own Escape shortcut does not fire underneath it). */
export function TourPlayer({ index, playAll, onIndex, onClose }: {
  index: number; playAll: boolean; onIndex: (i: number) => void; onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const v = TOUR[index];
  const prev = index > 0 ? index - 1 : null;
  const next = index + 1 < TOUR.length ? index + 1 : null;

  useEffect(() => { close.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // capture phase on window: the intro's Escape → Enter Laboratory never sees it
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label={`How it works, part ${v.id}: ${v.title}`}>
      <div className="tour__frame">
        <video
          key={v.src}
          className="tour__video"
          src={v.src}
          controls
          autoPlay
          playsInline
          preload="auto"
          onEnded={() => { if (playAll && next !== null) onIndex(next); }}
        />
        <div className="tour__bar">
          <p className="tour__title"><span className="no">N°{v.id} / {String(TOUR.length).padStart(2, "0")}</span> {v.title}</p>
          <div className="tour__nav">
            <button className="btn btn--quiet" disabled={prev === null} onClick={() => prev !== null && onIndex(prev)}>
              <span aria-hidden>←</span> Previous
            </button>
            <button className="btn btn--quiet" disabled={next === null} onClick={() => next !== null && onIndex(next)}>
              Next <span aria-hidden>→</span>
            </button>
            <button ref={close} className="btn tour__close" onClick={onClose}>Close</button>
          </div>
        </div>
      </div>
    </div>
  );
}
