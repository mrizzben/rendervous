import {
  FlipHorizontal2,
  FlipVertical2,
  Lasso,
  Paintbrush,
  Pentagon,
  RotateCcw,
  RotateCw,
  Square,
} from "lucide-react";
import type { EditOps } from "../lib/imageEdit";
import { isDirty } from "../lib/imageEdit";

/** Right-column tool panel in Edit mode. Stateless over `ops` — the live
 *  preview lives on the stage (CanvasStage); Apply triggers a full-res bake
 *  upstream (App) which stores the result as a new minor revision. */
interface EditPanelProps {
  ops: EditOps;
  showOriginal: boolean;
  disabled: boolean; // no current render to edit
  busy: boolean;
  regionTool: boolean; // AI region-select tool active on the stage
  shapeTool: "rect" | "lasso" | "pen" | "poly";
  onChange: (patch: Partial<EditOps>) => void;
  onReset: () => void;
  onHoldOriginal: (hold: boolean) => void;
  onShapeTool: (k: "rect" | "lasso" | "pen" | "poly") => void;
  onApply: () => void;
  engineName: string;
  engineCost: string;
  onCollapse: () => void;
}

type NumKey =
  | "straighten"
  | "exposure"
  | "contrast"
  | "temperature"
  | "saturation"
  | "sharpen"
  | "vignette";

const SLIDERS: Record<NumKey, { label: string; min: number; max: number }> = {
  straighten: { label: "Straighten", min: -10, max: 10 },
  exposure: { label: "Exposure", min: -100, max: 100 },
  contrast: { label: "Contrast", min: -100, max: 100 },
  temperature: { label: "White balance", min: -100, max: 100 },
  saturation: { label: "Saturation", min: -100, max: 100 },
  sharpen: { label: "Sharpen", min: 0, max: 100 },
  vignette: { label: "Vignette", min: 0, max: 100 },
};
const SLIDER_GROUPS: { title: string; ids: NumKey[] }[] = [
  { title: "Tone", ids: ["exposure", "contrast", "temperature", "saturation"] },
  { title: "Detail", ids: ["sharpen", "vignette"] },
  { title: "Framing", ids: ["straighten"] },
];

const ROTATE_DIRS = [
  { id: 270, Icon: RotateCcw, title: "Rotate 90° left" },
  { id: 90, Icon: RotateCw, title: "Rotate 90° right" },
] as const;
const REGION_TOOLS = [
  { key: "rect", label: "Box", Icon: Square, title: "Drag a rectangle on the stage" },
  { key: "lasso", label: "Lasso", Icon: Lasso, title: "Draw a freeform outline on the stage" },
  { key: "poly", label: "Polygon", Icon: Pentagon, title: "Click to place corners and close the polygon" },
  { key: "pen", label: "Brush", Icon: Paintbrush, title: "Paint the area with a brush highlighter" },
] as const;

export default function EditPanel({
  ops,
  showOriginal,
  disabled,
  busy,
  regionTool,
  shapeTool,
  onChange,
  onReset,
  onHoldOriginal,
  onShapeTool,
  onApply,
  engineName,
  engineCost,
  onCollapse,
}: EditPanelProps) {
  const dirty = isDirty(ops);
  const off = disabled || busy;
  // AI region selections are drawn on the unrotated/unflipped render, so the
  // region tools stay off while local geometry ops are non-identity.
  const geometryEdited =
    ops.rotate !== 0 || ops.flipH || ops.flipV || ops.straighten !== 0;

  const disp = (id: NumKey): string => {
    const v = ops[id];
    if (id === "temperature" && v !== 0)
      return v > 0 ? `warm ${v}` : `cool ${-v}`;
    return id === "straighten" ? `${v}°` : String(v);
  };

  return (
    <aside className="controls edit-panel">
      <div className="ctl-head">
        <div className="ctl-head-main">
          <span className="rail-title">Edit</span>
          <span className="dim">local tools free · instant</span>
        </div>
        <button
          type="button"
          className="pane-collapse-btn"
          aria-label="Collapse controls"
          title="Collapse controls"
          onClick={onCollapse}
        >
          ›
        </button>
      </div>

      <div className="dim ctl-note">
        Local adjustments apply to this render only — no re-render. Region edit
        (AI) uses your chosen engine and is billed per use.
      </div>

      {disabled ? (
        <div className="dim">
          Render first — the Edit tools work on the rendered result.
        </div>
      ) : (
        <div className="dim ctl-note">
          The preview on the stage follows these tools live.
        </div>
      )}

      {SLIDER_GROUPS.map((group) => (
        <div className="edit-group" key={group.title}>
          <span className="rail-title">{group.title}</span>
          {group.ids.map((id) => {
            const s = SLIDERS[id];
            return (
              <div className="ctl" key={id}>
                <div className="ctl-label">
                  {s.label}
                  <span className="fid-val">{disp(id)}</span>
                </div>
                <input
                  id={`edit-${id}`}
                  type="range"
                  aria-label={s.label}
                  aria-valuetext={disp(id)}
                  min={s.min}
                  max={s.max}
                  value={ops[id]}
                  disabled={off}
                  onChange={(e) =>
                    onChange({ [id]: Number(e.target.value) } as Partial<EditOps>)
                  }
                />
              </div>
            );
          })}
          {group.title === "Framing" && (
            <div className="ctl">
              <div className="ctl-label">Geometry</div>
              <div className="chips">
                {ROTATE_DIRS.map(({ id, Icon, title }) => (
                  <button
                    key={id}
                    type="button"
                    className="chip tool-icon"
                    disabled={off}
                    title={title}
                    aria-label={title}
                    onClick={() => {
                      const next = (ops.rotate + id) % 360;
                      let rot: 0 | 90 | 180 | 270 = 0;
                      if (next === 90) rot = 90;
                      else if (next === 180) rot = 180;
                      else if (next === 270) rot = 270;
                      onChange({ rotate: rot });
                    }}
                  >
                    <Icon size={14} strokeWidth={1.7} aria-hidden="true" />
                  </button>
                ))}
                <button
                  type="button"
                  className={`chip tool-with-label ${ops.flipH ? "active" : ""}`}
                  aria-pressed={ops.flipH}
                  disabled={off}
                  onClick={() => onChange({ flipH: !ops.flipH })}
                >
                  <FlipHorizontal2 size={14} strokeWidth={1.7} aria-hidden="true" />
                  <span>Flip H</span>
                </button>
                <button
                  type="button"
                  className={`chip tool-with-label ${ops.flipV ? "active" : ""}`}
                  aria-pressed={ops.flipV}
                  disabled={off}
                  onClick={() => onChange({ flipV: !ops.flipV })}
                >
                  <FlipVertical2 size={14} strokeWidth={1.7} aria-hidden="true" />
                  <span>Flip V</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ))}

      {/* region edit uses the paid engine and always asks first */}
      <div className="ctl">
        <div className="ctl-label">
          Region edit · AI
          <span className="paid-badge">Paid</span>
        </div>
        <div className="chips">
          {REGION_TOOLS.map(({ key, label, Icon, title }) => (
            <button
              key={key}
              type="button"
              className={`chip tool-with-label ${regionTool && !geometryEdited && shapeTool === key ? "active" : ""}`}
              aria-pressed={regionTool && !geometryEdited && shapeTool === key}
              disabled={off || geometryEdited}
              onClick={() => onShapeTool(key)}
              title={title}
            >
              <Icon size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {geometryEdited ? (
          <div className="dim ctl-note">
            Region edits are disabled while Geometry (rotate, flip, straighten)
            is active — reset it to select an area.
          </div>
        ) : (
          <>
            <div className="dim ctl-note">
              Uses {engineName} on the selected area only — billed per use ·
              {" "}
              {engineCost}. Confirmation appears before any charge.
            </div>
            {regionTool && (
              <div className="dim ctl-note">
                Draw the shape on the stage, describe the change, press Retouch
                selection (AI) — the engine changes only that area. Click the
                active chip again to stop selecting.
              </div>
            )}
          </>
        )}
      </div>

      <div className="render-footer">
        <div className="edit-footer-row">
          <button
            type="button"
            className="btn-edit-cancel"
            aria-pressed={showOriginal}
            disabled={!dirty || off}
            onClick={() => onHoldOriginal(!showOriginal)}
            title="Preview the original render on the stage"
          >
            Show&nbsp;original
          </button>
          <button
            type="button"
            className="btn-edit-reset"
            disabled={!dirty || off}
            onClick={onReset}
          >
            Reset
          </button>
        </div>
        <button
          type="button"
          className="btn-edit-apply"
          disabled={!dirty || off}
          onClick={onApply}
        >
          {busy ? "Saving…" : "Apply local edits"}
        </button>
        <div className="dim ctl-note">
          Local edits apply to the current render and save as a new minor
          revision — instant, no engine cost.
        </div>
      </div>
    </aside>
  );
}
