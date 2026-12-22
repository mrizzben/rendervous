import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { ACCEPTED_TYPES, type EditSpec } from "../api";
import { DEFAULT_OPS, drawInto, isDirty, type EditOps } from "../lib/imageEdit";
import { DownloadIcon, GripIcon, PlusIcon } from "../icons";
import useSplit from "./useSplit";

type Corner = "nw" | "ne" | "sw" | "se";
export type ShapeKind = "rect" | "lasso" | "pen" | "poly";
type Shape =
  | { kind: "rect"; x: number; y: number; w: number; h: number }
  | { kind: "lasso"; pts: { x: number; y: number }[] }
  | { kind: "poly"; pts: { x: number; y: number }[]; closed: boolean }
  | { kind: "pen"; pts: { x: number; y: number }[]; width: number };

function bboxOf(s: Shape): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  if (s.kind === "rect") return { x: s.x, y: s.y, w: s.w, h: s.h };
  // lasso/poly share the vertex-bbox logic; pen expands by its tip radius
  const xs = s.pts.map((p) => p.x);
  const ys = s.pts.map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const pad = s.kind === "pen" ? s.width / 2 : 0;
  return {
    x: x0 - pad,
    y: y0 - pad,
    w: Math.max(...xs) - x0 + pad * 2,
    h: Math.max(...ys) - y0 + pad * 2,
  };
}

type DragMode =
  | { mode: "create"; start: { x: number; y: number } }
  // lasso/pen: collect the pointer path
  | { mode: "draw" }
  // resize: `start` is the fixed opposite corner
  | { mode: "resize"; start: { x: number; y: number } }
  | { mode: "move"; start: { x: number; y: number }; orig: Shape };

interface CanvasStageProps {
  projectId: number | null;
  projectName: string | null;
  referenceUrl: string | null;
  referenceName: string | null;
  renderUrl: string | null;
  renderLabel: string | null;
  tab: "render" | "edit";
  onTab: (t: "render" | "edit") => void;
  busy?: boolean;
  editOps: EditOps;
  showOriginal: boolean;
  regionTool: boolean;
  shapeTool: ShapeKind;
  onEditApply?: (edit: EditSpec) => void;
  onUpload: (f: File | null) => void;
  uploadError?: string;
  uploading?: boolean;
  onCreateProject: (name: string) => void;
}

const clampf = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const slugifyDownload = (...parts: (string | null | undefined)[]) =>
  parts
    .filter(Boolean)
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "rendervous-render";
const HANDLES: Corner[] = ["nw", "ne", "sw", "se"];

export default function CanvasStage({
  projectId,
  projectName,
  referenceUrl,
  referenceName,
  renderUrl,
  renderLabel,
  tab,
  onTab,
  busy,
  editOps,
  showOriginal,
  regionTool,
  shapeTool,
  onEditApply,
  onUpload,
  uploadError,
  uploading,
  onCreateProject,
}: CanvasStageProps) {
  const { ref: wrapRef, set: setSplit, pct, setPercent } = useSplit<HTMLDivElement>();
  const compareMode = tab === "render";
  const geometryEdited =
    editOps.rotate !== 0 || editOps.flipH || editOps.flipV || editOps.straighten !== 0;

  // ---- Edit tab: drag a region box on the rendered result ----------------
  const [sel, setSel] = useState<Shape | null>(null);
  const [instruction, setInstruction] = useState("");
  const [imgLoaded, setImgLoaded] = useState(false); // recompute box once loaded
  const [newProjName, setNewProjName] = useState("");
  const overlayRef = useRef<HTMLDivElement>(null);
  const instrRef = useRef<HTMLTextAreaElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragRef = useRef<DragMode | null>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef(0);

  // selection edits a specific render — drop it when the render changes
  useEffect(() => {
    setSel(null);
    setInstruction("");
    setImgLoaded(false);
  }, [renderUrl]);
  // Esc clears the active selection (Edit tab only)
  useEffect(() => {
    if (compareMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [compareMode]);

  // region-select tool off, shape switched, or local geometry applied → drop
  // any in-progress selection so it can never sit misaligned on the preview
  useEffect(() => {
    if (!regionTool || geometryEdited) setSel(null);
  }, [regionTool, geometryEdited]);
  useEffect(() => {
    setSel(null);
  }, [shapeTool]);
  // focus the instruction field once a selection produces the form
  useEffect(() => {
    if (sel) instrRef.current?.focus();
  }, [sel]);

  // stage preview: redraw the rendered result with current edit ops (live)
  useEffect(() => {
    if (compareMode || !imgLoaded) return;
    const canvas = previewRef.current;
    if (!canvas) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const im = imgRef.current;
      if (!im) return;
      drawInto(im, canvas, showOriginal ? DEFAULT_OPS : editOps, 1400);
    });
    return () => cancelAnimationFrame(rafRef.current);
  }, [compareMode, imgLoaded, editOps, showOriginal]);

  // displayed (object-fit: contain) image geometry within the overlay, in
  // CSS px; null until the image has loaded
  const imageBox = () => {
    const c = overlayRef.current;
    const im = imgRef.current;
    if (!c || !im || !im.naturalWidth) return null;
    const cw = c.clientWidth;
    const ch = c.clientHeight;
    const scale = Math.min(cw / im.naturalWidth, ch / im.naturalHeight);
    const w = im.naturalWidth * scale;
    const h = im.naturalHeight * scale;
    return { scale, w, h, cw, ch, ox: (cw - w) / 2, oy: (ch - h) / 2 };
  };
  // pointer position in displayed-image coordinates (clamped to the image)
  const toImgPt = (e: { clientX: number; clientY: number }) => {
    const b = imageBox()!;
    const cr = overlayRef.current!.getBoundingClientRect();
    return {
      x: clampf(e.clientX - cr.left - b.ox, 0, b.w),
      y: clampf(e.clientY - cr.top - b.oy, 0, b.h),
    };
  };

  const onOverlayDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    // interactions with the region mini-form (textarea/buttons) must not
    // start an overlay drag or eat the button click
    if ((e.target as HTMLElement).closest(".edit-form")) return;
    const b = imageBox();
    if (!b) return;
    e.preventDefault();
    const kind = (e.target as HTMLElement).dataset.handle as
      | Corner
      | "box"
      | undefined;
    const p = toImgPt(e);
    if (shapeTool === "poly") {
      // click-to-place-vertices; clicking near the first vertex closes
      dragRef.current = { mode: "draw" };
      setSel((prev) => {
        if (prev?.kind !== "poly") return { kind: "poly", pts: [p], closed: false };
        if (
          prev.pts.length >= 3 &&
          Math.hypot(p.x - prev.pts[0].x, p.y - prev.pts[0].y) < 10
        )
          return { ...prev, closed: true };
        return { ...prev, pts: [...prev.pts, p] };
      });
    } else if (shapeTool === "lasso" || shapeTool === "pen") {
      dragRef.current = { mode: "draw" };
      setSel(
        shapeTool === "lasso"
          ? { kind: "lasso", pts: [p] }
          : {
              kind: "pen",
              pts: [p],
              width: Math.max(8, Math.min(36, 0.055 * Math.min(b.w, b.h))),
            },
      );
    } else if (kind === "box" && sel?.kind === "rect") {
      dragRef.current = { mode: "move", start: p, orig: sel };
    } else if ((HANDLES as string[]).includes(kind ?? "") && sel?.kind === "rect") {
      // anchor on the opposite corner keeps the other edge fixed
      dragRef.current = {
        mode: "resize",
        start: {
          x: kind!.endsWith("w") ? sel.x + sel.w : sel.x,
          y: kind!.startsWith("n") ? sel.y + sel.h : sel.y,
        },
      };
    } else {
      dragRef.current = { mode: "create", start: p };
      setSel(null);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onOverlayMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    const b = imageBox();
    if (!d || !b || (e.buttons & 1) === 0) return;
    const p = toImgPt(e);
    if (d.mode === "draw") {
      // poly vertices are placed by clicks only — pointer moves are ignored
      setSel((prev) => {
        if (!prev || prev.kind === "rect" || prev.kind === "poly") return prev;
        const last = prev.pts[prev.pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 3) return prev;
        return { ...prev, pts: [...prev.pts, p] };
      });
    } else if (d.mode === "create" || d.mode === "resize") {
      setSel({
        kind: "rect",
        x: Math.min(d.start.x, p.x),
        y: Math.min(d.start.y, p.y),
        w: Math.abs(p.x - d.start.x),
        h: Math.abs(p.y - d.start.y),
      });
    } else if (d.orig.kind === "rect") {
      setSel({
        kind: "rect",
        x: clampf(d.orig.x + (p.x - d.start.x), 0, b.w - d.orig.w),
        y: clampf(d.orig.y + (p.y - d.start.y), 0, b.h - d.orig.h),
        w: d.orig.w,
        h: d.orig.h,
      });
    }
  };
  const onOverlayUp = () => {
    dragRef.current = null;
  };
  // double-click closes an in-progress polygon
  const onOverlayDbl = () => {
    setSel((prev) =>
      prev?.kind === "poly" && prev.pts.length >= 3 && !prev.closed
        ? { ...prev, closed: true }
        : prev,
    );
  };

  const applyRegion = () => {
    const b = imageBox();
    if (!sel || !b || !onEditApply || !instruction.trim()) return;
    if (sel.kind === "lasso" && sel.pts.length < 3) return;
    if (sel.kind === "pen" && sel.pts.length < 2) return;
    if (sel.kind === "poly" && (!sel.closed || sel.pts.length < 3)) return;
    // displayed px → natural image px (server expects native pixels)
    const nat = (v: number) => Math.round(v / b.scale);
    const bb = bboxOf(sel);
    const base = {
      x: Math.max(0, nat(bb.x)),
      y: Math.max(0, nat(bb.y)),
      w: Math.max(1, nat(bb.w)),
      h: Math.max(1, nat(bb.h)),
      instruction: instruction.trim(),
      // poly reuses the server's lasso kind (same marker + prompt path)
      kind: sel.kind === "poly" ? ("lasso" as const) : sel.kind,
    };
    if (sel.kind === "rect") {
      onEditApply(base);
      return;
    }
    // lasso/poly/pen all travel as kind "lasso"|"pen" shapes + points; poly
    // deliberately reuses the server's lasso kind (same marker rendering)
    const points: number[] = [];
    for (const p of sel.pts) {
      points.push(Math.max(0, nat(p.x)), Math.max(0, nat(p.y)));
    }
    onEditApply({
      ...base,
      points,
      ...(sel.kind === "pen"
        ? { width: Math.max(4, Math.round(sel.width / b.scale)) }
        : {}),
    });
  };

  const submitNewProject = () => {
    const name = newProjName.trim();
    if (!name) return;
    onCreateProject(name);
    setNewProjName("");
  };

  const dropZone = (
    <div
      // biome-ignore lint/a11y/noStaticElementInteractions: drop target is an enhancement; keyboard controls live inside it
      className="stage-empty"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onUpload(e.dataTransfer.files?.[0] ?? null);
      }}
    >
      {projectId == null ? (
        <>
          <div className="empty-mark">
            <PlusIcon size={26} />
          </div>
          <h2>Start with a project</h2>
          <p>Create a project, then import your architectural design.</p>
          <div className="new-proj-row stage-new-project">
            <input
              className="inp new-proj"
              placeholder="new project…"
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitNewProject();
              }}
            />
            <button
              type="button"
              className="btn new-proj-add"
              disabled={!newProjName.trim()}
              title="Create project"
              aria-label="Create project"
              onClick={submitNewProject}
            >
              <PlusIcon size={14} />
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="empty-mark">
            <PlusIcon size={26} />
          </div>
          <h2>Import your design</h2>
          <p>Drop a SketchUp viewport, clay render or exported view.</p>
          {uploading ? (
            <div className="btn-cta file-cta importing" role="status">
              <span className="spinner" /> Importing…
            </div>
          ) : (
            <label className="btn-cta file-cta">
              Browse files
              <input
                type="file"
                accept={ACCEPTED_TYPES}
                style={{ display: "none" }}
                onChange={(e) => {
                  onUpload(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </>
      )}
    </div>
  );

  if (!referenceUrl) {
    return (
      <main className="stage">
        {uploadError && (
          <div className="stage-err" role="alert">
            {uploadError}
          </div>
        )}
        {dropZone}
      </main>
    );
  }

  const onSplitKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!renderUrl) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPercent(pct - 5);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setPercent(pct + 5);
    }
  };

  // edit-tab internals for the JSX below (image geometry + form placement)
  const ib = compareMode ? null : imageBox();
  const editPreviewOn = !compareMode && imgLoaded && (isDirty(editOps) || showOriginal);
  const hasSel =
    !!ib &&
    !!sel &&
    (sel.kind === "rect"
      ? sel.w >= 4 && sel.h >= 4
      : sel.pts.length >= (sel.kind === "lasso" ? 3 : 2) &&
        (() => {
          const bb = bboxOf(sel);
          return bb.w >= 4 && bb.h >= 4;
        })());
  const sbox = sel ? bboxOf(sel) : null;
  const editForm = hasSel && sbox
    ? (() => {
        const left = clampf(ib!.ox + sbox.x, 4, ib!.cw - 264);
        const below = ib!.oy + sbox.y + sbox.h + 8;
        const top =
          below + 118 > ib!.ch && sbox.y > 132 ? ib!.oy + sbox.y - 126 : below;
        return { left, top };
      })()
    : null;

  return (
    <main className="stage">
      {compareMode || !renderUrl ? (
        <div
          className="stage-wrap"
          ref={wrapRef}
          {...(renderUrl
            ? {
                role: "slider" as const,
                tabIndex: 0,
                "aria-label": `Design versus render split position: ${referenceName ?? "design"} and ${renderLabel ?? "render"}`,
                "aria-valuemin": 0,
                "aria-valuemax": 100,
                "aria-valuenow": Math.round(pct),
                onKeyDown: onSplitKeyDown,
                onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
                  if (e.button !== 0) return;
                  (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                  setSplit(e.clientX);
                },
                onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
                  if ((e.buttons & 1) !== 0) setSplit(e.clientX);
                },
              }
            : {
                role: "region" as const,
                "aria-label": "Design reference drop area",
                onDragOver: (e: React.DragEvent<HTMLDivElement>) =>
                  e.preventDefault(),
                onDrop: (e: React.DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  onUpload(e.dataTransfer.files?.[0] ?? null);
                },
              })}
        >
          <img
            className="img-base"
            src={referenceUrl}
            alt={referenceName ?? "design reference"}
          />
          {renderUrl && (
            <>
              <img
                className="img-top"
                src={renderUrl}
                alt={renderLabel ?? "render"}
              />
              <div className="stage-divider" />
              {compareMode && (
                <>
                  <span
                    className="stage-half-label half-design"
                    title={`Design reference: ${referenceName ?? "design"}`}
                  >
                    DESIGN
                  </span>
                  <span
                    className="stage-half-label half-render"
                    title={renderLabel ?? "render"}
                  >
                    RENDER · {renderLabel?.split(" · ")[0] ?? ""}
                  </span>
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          // biome-ignore lint/a11y/noStaticElementInteractions: drop target is an enhancement; the Edit tab is keyboard-accessible via its controls
          className="stage-edit"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            onUpload(e.dataTransfer.files?.[0] ?? null);
          }}
        >
          <img
            ref={imgRef}
            src={renderUrl!}
            alt={renderLabel ?? "render"}
            onLoad={() => setImgLoaded(true)}
          />
          <canvas
            className="stage-edit-preview"
            ref={previewRef}
            style={{ display: editPreviewOn ? "block" : "none" }}
          />
          {regionTool && !geometryEdited && (
          <div
            // biome-ignore lint/a11y/noStaticElementInteractions: pointer-drawn region selection; retouch instructions and actions are keyboard-accessible in the form
            className="edit-overlay"
            role="presentation"
            ref={overlayRef}
            onPointerDown={onOverlayDown}
            onPointerMove={onOverlayMove}
            onPointerUp={onOverlayUp}
            onPointerCancel={onOverlayUp}
            onDoubleClick={onOverlayDbl}
          >
            {ib && imgLoaded && sel?.kind === "rect" && (
              <div
                className="edit-box"
                data-handle="box"
                style={{
                  // imgTick keeps the box geometry in sync after image load
                  left: oxOf(ib) + sel.x,
                  top: oyOf(ib) + sel.y,
                  width: sel.w,
                  height: sel.h,
                  opacity: ib.scale > 0 ? 1 : 0,
                }}
              >
                {HANDLES.map((c) => (
                  <span
                    key={c}
                    className={`edit-handle edit-handle-${c}`}
                    data-handle={c}
                  />
                ))}
              </div>
            )}
            {ib && imgLoaded && sel?.kind === "poly" && sel.pts.length >= 2 && (
              <svg
                aria-hidden="true"
                focusable="false"
                className="edit-shape-svg"
                style={{ left: ib.ox, top: ib.oy, width: ib.w, height: ib.h }}
                viewBox={`0 0 ${ib.w} ${ib.h}`}
              >
                {sel.closed ? (
                  <polygon
                    className="sel-lasso"
                    points={sel.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  />
                ) : (
                  <polyline
                    className="sel-poly-open"
                    points={sel.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  />
                )}
              </svg>
            )}
            {ib && imgLoaded && sel?.kind === "lasso" && sel.pts.length >= 2 && (
              <svg
                aria-hidden="true"
                focusable="false"
                className="edit-shape-svg"
                style={{ left: ib.ox, top: ib.oy, width: ib.w, height: ib.h }}
                viewBox={`0 0 ${ib.w} ${ib.h}`}
              >
                <polygon
                  className="sel-lasso"
                  points={sel.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                />
              </svg>
            )}
            {ib && imgLoaded && sel?.kind === "pen" && sel.pts.length >= 2 && (
              <svg
                aria-hidden="true"
                focusable="false"
                className="edit-shape-svg"
                style={{ left: ib.ox, top: ib.oy, width: ib.w, height: ib.h }}
                viewBox={`0 0 ${ib.w} ${ib.h}`}
              >
                <polyline
                  className="sel-pen"
                  points={sel.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  strokeWidth={sel.width}
                />
                <polyline
                  className="sel-pen-line"
                  points={sel.pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  strokeWidth={Math.max(2, sel.width * 0.12)}
                />
              </svg>
            )}
            {editForm && (
              <div
                className="edit-form"
                style={{ left: editForm!.left, top: editForm!.top }}
              >
                <textarea
                  ref={instrRef}
                  className="inp edit-instr"
                  rows={2}
                  placeholder="What should change in this area? (everything outside stays as-is)"
                  value={instruction}
                  onChange={(e) => setInstruction(e.target.value)}
                />
                <div className="dim edit-form-note">
                  Paid AI retouch · uses the render engine on the selected
                  area only.
                </div>
                <div className="edit-form-row">
                  <button
                    type="button"
                    className="btn-retouch"
                    disabled={!instruction.trim() || busy}
                    onClick={applyRegion}
                  >
                    {busy ? "Retouching…" : "Retouch selection (AI)"}
                  </button>
                  <button
                    type="button"
                    className="btn-edit-cancel"
                    onClick={() => {
                      setSel(null);
                      setInstruction("");
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
              <div className="stage-hint">select area · everything outside stays untouched</div>
          </div>
          )}
        </div>
      )}
      <div className="stage-topbar">
        <div className="stage-bar-left">
          <div className="stage-tabs" role="tablist" aria-label="Stage view">
            <button
              type="button"
              role="tab"
              aria-selected={compareMode}
              className={`stage-tab ${compareMode ? "active" : ""}`}
              onClick={() => onTab("render")}
              title="Render tab (1)"
            >
              Render
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!compareMode}
              className={`stage-tab ${compareMode ? "" : "active"}`}
              disabled={!renderUrl}
              title={renderUrl ? "Edit tab (2)" : "Render first"}
              onClick={() => onTab("edit")}
            >
              Edit
            </button>
          </div>
        </div>
        {renderUrl && (
          <>
            <span className="stage-bar-spacer" />
            <a
              className="btn-dl"
              href={renderUrl}
              download={`${slugifyDownload(projectName ?? "rendervous", renderLabel ?? "render")}.png`}
              title="Download this render"
              onClick={(e) => e.stopPropagation()}
            >
              <DownloadIcon size={13} />
              Download
            </a>
            <span
              className="cap-render"
              title={renderLabel ?? "RENDER"}
              aria-live="polite"
            >
              {renderLabel ?? "RENDER"}
            </span>
          </>
        )}
      </div>
      {uploadError && (
        <div className="stage-err" role="alert">
          {uploadError}
        </div>
      )}
      {uploading && (
        <div className="stage-importing" role="status">
          <span className="spinner" /> Importing…
        </div>
      )}
      {compareMode && renderUrl && (
        <div className="stage-hint">
          <GripIcon size={11} /> drag or ←/→ to compare design vs render
        </div>
      )}
    </main>
  );

  // helpers referencing imageBox at JSX site (kept small & local)
  function oxOf(b: NonNullable<ReturnType<typeof imageBox>>) {
    return b.ox;
  }
  function oyOf(b: NonNullable<ReturnType<typeof imageBox>>) {
    return b.oy;
  }
}
