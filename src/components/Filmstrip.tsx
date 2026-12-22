import { useState } from "react";
import type { Revision, Settings } from "../api";
import { fmtDate, shortModel } from "../api";
import {
  BranchIcon,
  CompareIcon,
  InfoIcon,
  SparklesIcon,
  XIcon,
} from "../icons";
import RevisionDetail from "./RevisionDetail";

interface FilmstripProps {
  revisions: Revision[];
  currentId: number | null;
  compare: number[];
  deleting: Set<number>;
  vizSettings: Settings | null;
  onSetCurrent: (id: number) => void;
  onBranch: (id: number) => void;
  onCompare: (id: number) => void;
  onDelete: (id: number) => void;
  onReuseSettings: (s: Settings) => void;
}

export default function Filmstrip({
  revisions,
  currentId,
  compare,
  deleting,
  vizSettings,
  onSetCurrent,
  onBranch,
  onCompare,
  onDelete,
  onReuseSettings,
}: FilmstripProps) {
  const [detailId, setDetailId] = useState<number | null>(null);
  const sorted = [...revisions].sort((a, b) => a.id - b.id);
  const detailRev =
    detailId != null
      ? revisions.find((r) => r.id === detailId) ?? null
      : null;

  return (
    <section className="filmstrip">
      <div className="film-head">
        <span className="rail-title">Revisions</span>
        <span className="dim">
          {revisions.length === 0
            ? "Revisions appear here — the first becomes current"
            : "Click a revision below to make it current · click two to compare"}
        </span>
      </div>
      {revisions.length === 0 ? (
        <div className="film-empty">
          <span className="film-empty-icon">
            <SparklesIcon size={15} />
          </span>
          <span>
            No revisions yet. Tune the Visualize panel and press Render.
          </span>
        </div>
      ) : (
        <div className="film-row">
          {sorted.map((r) => {
            const parent = r.parent_revision_id
              ? revisions.find((x) => x.id === r.parent_revision_id) ?? null
              : null;
            const minorParent = r.label.includes(".") ? parent : null;
            return (
            <div
              key={r.id}
              className={`film-cell ${r.id === currentId ? "current" : ""} ${compare.includes(r.id) ? "cmp" : ""}`}
            >
              <button
                type="button"
                className="film-select"
                aria-label={`${r.label} · ${r.model ? shortModel(r.model) : "unknown engine"} · ${r.id === currentId ? "current" : "make current"}`}
                aria-current={r.id === currentId ? "true" : undefined}
                onClick={() => onSetCurrent(r.id)}
                title={`${r.label} · ${fmtDate(r.created_at)}`}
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
                    <span className="film-sub" title={r.model ?? undefined}>
                      {r.model ? shortModel(r.model) : "?"}
                    </span>
                    {compare.includes(r.id) && (
                      <span className="film-cmp">
                        Compare {compare.indexOf(r.id) + 1}
                      </span>
                    )}
                  </div>
                </div>
              </button>
              <div className="film-actions">
                <button
                  type="button"
                  className="fa"
                  aria-label="Revision details"
                  title="Revision details: prompt, settings & lineage"
                  onClick={() => setDetailId(r.id)}
                >
                  <InfoIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fa"
                  aria-label={`Branch: new render from ${r.label} · paid`}
                  title={`Branch: new render from ${r.label} · paid`}
                  onClick={() => onBranch(r.id)}
                >
                  <BranchIcon size={12} />
                </button>
                <button
                  type="button"
                  className={`fa ${compare.includes(r.id) ? "sel" : ""}`}
                  disabled={compare.length >= 2 && !compare.includes(r.id)}
                  aria-pressed={compare.includes(r.id)}
                  aria-label={
                    compare.includes(r.id)
                      ? "Remove from comparison"
                      : "Add to comparison"
                  }
                  title="Toggle compare"
                  onClick={() => onCompare(r.id)}
                >
                  <CompareIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fa danger"
                  disabled={deleting.has(r.id)}
                  aria-label="Delete this revision"
                  title="Delete"
                  onClick={() => onDelete(r.id)}
                >
                  <XIcon size={12} />
                </button>
              </div>
              {minorParent && (
                <div
                  className="film-lineage"
                  title={`Minor revision derived from ${minorParent.label}`}
                >
                  ↳ from {minorParent.label}
                </div>
              )}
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
