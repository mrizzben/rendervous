import { useEffect, useRef, useState } from "react";
import type { Revision, Settings } from "../api";
import { fmtDate, shortModel } from "../api";
import {
  BranchIcon,
  CompareIcon,
  InfoIcon,
  SparklesIcon,
  TrashIcon,
} from "../icons";
import RevisionDetail from "./RevisionDetail";

interface FilmstripProps {
  revisions: Revision[];
  currentId: number | null;
  compare: number[];
  comparePick: boolean;
  deleting: Set<number>;
  vizSettings: Settings | null;
  onSetCurrent: (id: number) => void;
  onBranch: (id: number) => void;
  onCompare: (id: number) => void;
  onToggleComparePick: () => void;
  onDetailOpenChange?: (open: boolean) => void;
  onDelete: (id: number) => void;
  onReuseSettings: (s: Settings) => void;
}

export default function Filmstrip({
  revisions,
  currentId,
  compare,
  comparePick,
  deleting,
  vizSettings,
  onSetCurrent,
  onBranch,
  onCompare,
  onToggleComparePick,
  onDetailOpenChange,
  onDelete,
  onReuseSettings,
}: FilmstripProps) {
  const [detailId, setDetailId] = useState<number | null>(null);
  const [focusRevId, setFocusRevId] = useState<number | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const sorted = [...revisions].sort((a, b) => a.id - b.id);
  const rovingId = sorted.some((r) => r.id === focusRevId)
    ? focusRevId
    : (currentId ?? sorted[0]?.id ?? null);
  const focusRevision = (id: number) => {
    rowRef.current
      ?.querySelector<HTMLElement>(`.film-select[data-rev-id="${id}"]`)
      ?.focus();
  };
  const detailRev =
    detailId != null
      ? revisions.find((r) => r.id === detailId) ?? null
      : null;
  const currentRev = revisions.find((r) => r.id === currentId) ?? null;

  const scrollToCurrent = () => {
    const row = rowRef.current;
    if (!row || currentId == null) return;
    const cell = row.querySelector<HTMLElement>(".film-cell.current");
    if (!cell) return;
    const rr = row.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    const target =
      row.scrollLeft + (cr.left - rr.left) - (rr.width - cr.width) / 2;
    row.scrollTo({ left: Math.max(0, target) });
  };

  // Keep the current revision visible when it changes or the strip resizes.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    scrollToCurrent();
    const observer = new ResizeObserver(() => scrollToCurrent());
    observer.observe(row);
    return () => observer.disconnect();
    // scrollToCurrent reads currentId and the DOM; those are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, revisions.length]);

  useEffect(() => {
    onDetailOpenChange?.(detailRev != null);
    return () => onDetailOpenChange?.(false);
  }, [detailRev, onDetailOpenChange]);

  return (
    <section className="filmstrip">
      <span id="film-kbd-hint" className="sr-only">
        Arrow keys move between revisions; Enter selects or picks, I opens
        details, B branches, C compares, Delete removes.
      </span>
      <div className="film-head">
        <div className="film-head-copy">
          <span className="rail-title">Revisions</span>
          <span className="dim film-hint">
            {revisions.length === 0
              ? "Revisions appear here — the first becomes current"
              : comparePick
                ? compare.length === 0
                  ? "Compare mode · click two revisions to compare"
                  : compare.length === 1
                    ? "Compare mode · 1 of 2 picked — click a second revision"
                    : "Compare selection ready"
                : "Click a revision to make it current · Compare picks two"}
          </span>
        </div>
        <div className="film-head-tools">
          {currentRev && (
            <button
              type="button"
              className="film-current-jump"
              onClick={scrollToCurrent}
              title="Scroll to the current revision"
            >
              current: {currentRev.label}
            </button>
          )}
          {revisions.length > 0 && (
            <button
              type="button"
              className={`film-compare-toggle ${comparePick ? "active" : ""}`}
              aria-pressed={comparePick}
              onClick={onToggleComparePick}
              title="Pick two revisions to compare"
            >
              {comparePick ? "Exit compare" : "Compare"}
            </button>
          )}
        </div>
      </div>
      {revisions.length === 0 ? (
        <div className="film-empty">
          <span className="film-empty-icon">
            <SparklesIcon size={15} />
          </span>
          <span>
            Import a design to start — then tune the Visualize settings and
            render.
          </span>
        </div>
      ) : (
        <div className="film-row" ref={rowRef}>
          {sorted.map((r) => {
            const parent = r.parent_revision_id
              ? revisions.find((x) => x.id === r.parent_revision_id) ?? null
              : null;
            const minorParent = r.label.includes(".") ? parent : null;
            return (
            <div
              key={r.id}
              className={`film-cell ${r.id === currentId ? "current" : ""} ${compare.includes(r.id) ? "cmp" : ""} ${comparePick ? "pickable" : ""}`}
            >
              <button
                type="button"
                className="film-select"
                aria-label={
                  comparePick
                    ? `${r.label} · ${compare.includes(r.id) ? "selected for comparison" : "select for comparison"}`
                    : `${r.label} · ${r.model ? shortModel(r.model) : "unknown engine"} · ${r.id === currentId ? "current" : "make current"}`
                }
                aria-current={r.id === currentId ? "true" : undefined}
                aria-pressed={comparePick ? compare.includes(r.id) : undefined}
                aria-describedby="film-kbd-hint"
                data-rev-id={r.id}
                tabIndex={r.id === rovingId ? 0 : -1}
                onFocus={() => setFocusRevId(r.id)}
                onClick={() =>
                  comparePick ? onCompare(r.id) : onSetCurrent(r.id)
                }
                onKeyDown={(e) => {
                  const idx = sorted.findIndex((x) => x.id === r.id);
                  let target = -1;
                  if (e.key === "ArrowRight")
                    target = Math.min(sorted.length - 1, idx + 1);
                  else if (e.key === "ArrowLeft") target = Math.max(0, idx - 1);
                  else if (e.key === "Home") target = 0;
                  else if (e.key === "End") target = sorted.length - 1;
                  if (target >= 0) {
                    e.preventDefault();
                    const next = sorted[target];
                    if (next) {
                      setFocusRevId(next.id);
                      focusRevision(next.id);
                    }
                    return;
                  }
                  const k = e.key.toLowerCase();
                  if (k === "i") {
                    e.preventDefault();
                    setDetailId(r.id);
                  } else if (k === "b") {
                    e.preventDefault();
                    onBranch(r.id);
                  } else if (k === "c") {
                    e.preventDefault();
                    onCompare(r.id);
                  } else if (e.key === "Delete" || e.key === "Backspace") {
                    e.preventDefault();
                    onDelete(r.id);
                  }
                }}
                title={`${r.label} · ${fmtDate(r.created_at)}${comparePick ? " · click to pick for comparison" : ""}`}
              >
                {r.image_url && (
                  <img src={r.image_url} alt={r.label} loading="lazy" />
                )}
                <div className="film-meta">
                  <div className="film-meta-row">
                    <span className="film-label" title={r.label}>
                      {r.label}
                    </span>
                    {r.id === currentId && (
                      <span className="film-cur">current</span>
                    )}
                  </div>
                  <div className="film-meta-row">
                    <span
                      className="film-sub"
                      title={
                        minorParent
                          ? `↳ ${minorParent.label} · ${r.model ?? "unknown engine"}`
                          : (r.model ?? undefined)
                      }
                    >
                      {minorParent ? `↳ ${minorParent.label} · ` : ""}
                      {r.model ? shortModel(r.model) : "?"}
                    </span>
                    {compare.includes(r.id) && (
                      <span
                        className="film-cmp"
                        title={`Compare selection ${compare.indexOf(r.id) + 1}`}
                      >
                        C{compare.indexOf(r.id) + 1}
                      </span>
                    )}
                  </div>
                </div>
              </button>
              <div className="film-actions">
                <button
                  type="button"
                  className="fa"
                  tabIndex={-1}
                  aria-label="Revision details"
                  title="Revision details: prompt, settings & lineage (I)"
                  onClick={() => setDetailId(r.id)}
                >
                  <InfoIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fa"
                  tabIndex={-1}
                  aria-label={`Branch: new render from ${r.label} · paid`}
                  title={`Branch: new render from ${r.label} · paid (B)`}
                  onClick={() => onBranch(r.id)}
                >
                  <BranchIcon size={12} />
                </button>
                <button
                  type="button"
                  className={`fa ${compare.includes(r.id) ? "sel" : ""}`}
                  tabIndex={-1}
                  disabled={compare.length >= 2 && !compare.includes(r.id)}
                  aria-pressed={compare.includes(r.id)}
                  aria-label={
                    compare.includes(r.id)
                      ? "Remove from comparison"
                      : "Add to comparison"
                  }
                  title="Toggle compare (C)"
                  onClick={() => onCompare(r.id)}
                >
                  <CompareIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fa danger"
                  tabIndex={-1}
                  disabled={deleting.has(r.id)}
                  aria-label="Delete this revision"
                  title="Delete (Delete key)"
                  onClick={() => onDelete(r.id)}
                >
                  <TrashIcon size={12} />
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}
      {detailRev && (
        <RevisionDetail
          revision={detailRev}
          revisions={revisions}
          vizSettings={vizSettings}
          onReuseSettings={onReuseSettings}
          onBranch={onBranch}
          onSetCurrent={onSetCurrent}
          onClose={() => setDetailId(null)}
        />
      )}
    </section>
  );
}
