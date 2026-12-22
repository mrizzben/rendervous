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
  showOriginal: boolean; // preview the untouched render on the stage
  disabled: boolean; // no current render to edit
  busy: boolean;
  regionTool: boolean; // AI region-select tool active on the stage
  shapeTool: "rect" | "lasso" | "pen" | "poly";
  onChange: (patch: Partial<EditOps>) => void;
  onReset: () => void;
  onHoldOriginal: (hold: boolean) => void;
  onShapeTool: (k: "rect" | "lasso" | "pen" | "poly") => void;
  onApply: () => void;
}

type NumKey =
  | "straighten"
  | "exposure"
  | "contrast"
  | "temperature"
  | "saturation"
  | "sharpen"
  | "vignette";

const SET = (id: NumKey, label: string, min: number, max: number) => ({
  id,
  label,
  min,
  max,
});
const SLIDERS = [
  SET("straighten", "Straighten", -10, 10),
  SET("exposure", "Exposure", -100, 100),
  SET("contrast", "Contrast", -100, 100),
  SET("temperature", "Temperature", -100, 100),
  SET("saturation", "Saturation", -100, 100),
  SET("sharpen", "Sharpen", 0, 100),
  SET("vignette", "Vignette", 0, 100),
] as const;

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
}: EditPanelProps) {
  const dirty = isDirty(ops);
  const off = disabled || busy;

  const disp = (id: NumKey): string => {
    const v = ops[id];
    if (id === "temperature" && v !== 0)
      return v > 0 ? `warm ${v}` : `cool ${-v}`;
    return id === "straighten" ? `${v}°` : String(v);
  };

  return (
    <aside className="controls edit-panel">
      <div className="ctl-head">
        <span className="rail-title">Edit</span>
        <span className="dim">engine-free · instant</span>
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

      {/* geometry buttons */}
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
                onChange({ rotate: next as 0 | 90 | 180 | 270 });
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

      {/* model-flow tools: region edit via the engine */}
      <div className="ctl">
        <div className="ctl-label">Region edit · AI</div>
        <div className="chips">
          {REGION_TOOLS.map(({ key, label, Icon, title }) => (
            <button
              key={key}
              type="button"
              className={`chip tool-with-label ${regionTool && shapeTool === key ? "active" : ""}`}
              aria-pressed={regionTool && shapeTool === key}
              disabled={off}
              onClick={() => onShapeTool(key)}
              title={title}
            >
              <Icon size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        {regionTool && (
          <div className="dim ctl-note">
            Draw the shape on the stage, describe the change, press Apply edit —
            the engine changes only that area. Click the active chip again to
            stop selecting.
          </div>
        )}
      </div>

      {SLIDERS.map((s) => (
        <div className="ctl" key={s.id}>
          <div className="ctl-label">
            {s.label}
            <span className="fid-val">{disp(s.id)}</span>
          </div>
          <input
            id={`edit-${s.id}`}
            type="range"
            aria-label={s.label}
            aria-valuetext={disp(s.id)}
            min={s.min}
            max={s.max}
            value={ops[s.id]}
            disabled={off}
            onChange={(e) => onChange({ [s.id]: Number(e.target.value) })}
          />
        </div>
      ))}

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
          {busy ? "Saving…" : "Apply edit"}
        </button>
        <div className="dim ctl-note">
          Applies to the current render and is saved as a new revision —
          instant, no engine cost.
        </div>
      </div>
    </aside>
  );
}
