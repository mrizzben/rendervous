import type { Revision } from "../api";
import { fmtDate, shortModel } from "../api";
import { BranchIcon, CompareIcon, SparklesIcon, XIcon } from "../icons";

interface FilmstripProps {
  revisions: Revision[];
  currentId: number | null;
  compare: number[];
  deleting: Set<number>;
  onSetCurrent: (id: number) => void;
  onBranch: (id: number) => void;
  onCompare: (id: number) => void;
  onDelete: (id: number) => void;
}

export default function Filmstrip({
  revisions,
  currentId,
  compare,
  deleting,
  onSetCurrent,
  onBranch,
  onCompare,
  onDelete,
}: FilmstripProps) {
  const sorted = [...revisions].sort((a, b) => a.id - b.id);

  return (
    <section className="filmstrip">
      <div className="film-head">
        <span className="rail-title">Revisions</span>
        {compare.length === 2 ? (
          <span className="dim">
            two selected — open Compare above the canvas
          </span>
        ) : (
          <span className="dim">
            {revisions.length === 0
              ? "renders appear here — the first is the base"
              : "click to make current · select two to compare"}
          </span>
        )}
      </div>
      {revisions.length === 0 ? (
        <div className="film-empty">
          <span className="film-empty-icon">
            <SparklesIcon size={15} />
          </span>
          <span>
            No renders yet. Tune the Visualize panel and press Render.
          </span>
        </div>
      ) : (
        <div className="film-row">
          {sorted.map((r) => (
            <div
              key={r.id}
              className={`film-cell ${r.id === currentId ? "current" : ""} ${compare.includes(r.id) ? "cmp" : ""}`}
              role="button"
              tabIndex={0}
              aria-label={`${r.label} · ${r.model ? shortModel(r.model) : "unknown engine"} · ${r.id === currentId ? "current" : "make current"}`}
              aria-current={r.id === currentId ? "true" : undefined}
              onClick={() => onSetCurrent(r.id)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSetCurrent(r.id);
                }
              }}
              title={`${r.label} · ${fmtDate(r.created_at)}`}
            >
              {r.image_url && (
                <img src={r.image_url} alt={r.label} loading="lazy" />
              )}
              <div
                className="film-actions"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  className="fa"
                  aria-label="Branch from this revision"
                  title="Branch: new render derived from this one"
                  onClick={() => onBranch(r.id)}
                >
                  <BranchIcon size={12} />
                </button>
                <button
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
                  className="fa danger"
                  disabled={deleting.has(r.id)}
                  aria-label="Delete this revision"
                  title="Delete"
                  onClick={() => onDelete(r.id)}
                >
                  <XIcon size={12} />
                </button>
              </div>
              <div className="film-meta">
                <span className="film-label">{r.label}</span>
                {r.id === currentId && (
                  <span className="film-cur">current</span>
                )}
                <span className="film-sub">
                  {r.model ? shortModel(r.model) : "?"}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
