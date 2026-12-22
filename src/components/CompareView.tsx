import type { KeyboardEvent } from "react";
import type { Revision } from "../api";
import { fmtDate } from "../api";
import useSplit from "./useSplit";

interface CompareProps {
  a: Revision;
  b: Revision;
  currentId: number | null;
}

export default function CompareView({ a, b, currentId }: CompareProps) {
  const { ref, set, pct, setPercent } = useSplit<HTMLDivElement>();
  let currentLabel = "none";
  if (a.id === currentId) currentLabel = a.label;
  else if (b.id === currentId) currentLabel = b.label;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPercent(pct - 5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setPercent(pct + 5);
    }
  };

  return (
    <div className="compare-wrap">
      <div className="compare-toolbar">
        <span>
          <strong>{a.label}</strong> vs <strong>{b.label}</strong>
        </span>
        <span className="dim">
          current: <strong>{currentLabel}</strong>
        </span>
      </div>
      <div
        className="compare"
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={`Comparison split position: ${a.label} and ${b.label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          set(e.clientX);
        }}
        onPointerMove={(e) => {
          if ((e.buttons & 1) !== 0) set(e.clientX);
        }}
      >
        <img src={a.image_url ?? ""} alt={a.label} />
        <img className="top" src={b.image_url ?? ""} alt={b.label} />
        <div className="divider" />
      </div>
      <div className="dim mt">
        Drag the slider or use ←/→ to compare · close this view and click a
        revision in the strip to make it current
      </div>
      <div className="mt" style={{ display: "flex", gap: 10 }}>
        <div style={{ flex: 1 }}>
          <strong>{a.label}</strong>
          <div className="dim">{fmtDate(a.created_at)}</div>
        </div>
        <div style={{ flex: 1, textAlign: "right" }}>
          <strong>{b.label}</strong>
          <div className="dim">{fmtDate(b.created_at)}</div>
        </div>
      </div>
    </div>
  );
}
