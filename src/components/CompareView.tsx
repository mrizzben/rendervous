import type { KeyboardEvent } from "react";
import type { Revision } from "../api";
import { fmtDate } from "../api";
import useSplit from "./useSplit";

interface CompareProps {
  a: Revision;
  b: Revision;
  currentId: number | null;
  currentLabel: string | null;
  onMakeCurrent: (id: number) => void;
}

export default function CompareView({
  a,
  b,
  currentId,
  currentLabel,
  onMakeCurrent,
}: CompareProps) {
  const { ref, set, pct, setPercent } = useSplit<HTMLDivElement>();
  let currentText = "none";
  if (a.id === currentId) currentText = a.label;
  else if (b.id === currentId) currentText = b.label;
  else if (currentId != null && currentLabel)
    currentText = `${currentLabel} (not in comparison)`;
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
          current: <strong>{currentText}</strong>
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
        Drag the slider or use ←/→ to compare.
      </div>
      <div className="compare-sides mt">
        <div className="compare-side">
          <div>
            <strong>{a.label}</strong>
            <div className="dim">{fmtDate(a.created_at)}</div>
          </div>
          {a.id === currentId ? (
            <span className="cmp-current-badge">current</span>
          ) : (
            <button
              type="button"
              className="btn-edit-cancel compare-make-current"
              aria-label={`Make ${a.label} current`}
              onClick={() => onMakeCurrent(a.id)}
            >
              Make current
            </button>
          )}
        </div>
        <div className="compare-side compare-side-right">
          <div>
            <strong>{b.label}</strong>
            <div className="dim">{fmtDate(b.created_at)}</div>
          </div>
          {b.id === currentId ? (
            <span className="cmp-current-badge">current</span>
          ) : (
            <button
              type="button"
              className="btn-edit-cancel compare-make-current"
              aria-label={`Make ${b.label} current`}
              onClick={() => onMakeCurrent(b.id)}
            >
              Make current
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
