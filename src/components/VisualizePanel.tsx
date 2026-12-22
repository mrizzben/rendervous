import { useState, type ReactNode } from "react";
import type { Settings } from "../api";
import type { Preset } from "../options";
import { PlusIcon } from "../icons";
import {
  DEFAULT_SETTINGS,
  ENVIRONMENTS,
  F_STOPS,
  FOCAL_LENGTHS,
  GRADE_INTENSITY_MAX,
  GRADE_INTENSITY_MIN,
  LAMP_TEMP_MAX,
  LAMP_TEMP_MIN,
  LIGHTINGS,
  MATERIALS,
  FINISHES,
  SKIES,
  SATURATION_MAX,
  SATURATION_MIN,
  STYLES,
  SEASONS,
  SUN_DIRECTIONS,
  SUN_ELEVATION_MAX,
  SUN_ELEVATION_MIN,
  SUN_PRESET_IDS,
  WEATHERS,
} from "../options";

interface VisualizePanelProps {
  settings: Settings;
  onChange: (s: Settings) => void;
  busy: boolean;
  disabled: boolean;
  engineName: string;
  engineCost: string;
  engineCostDetail: string;
  onRender: () => void;
  elapsed: number;
  busyStage: string;
  progress: number | null;
  cancelling: boolean;
  onCancel: () => void;
  durationHint: string;
  changedSinceRender: boolean;
  presets: Preset[];
  onSavePreset: (name: string) => void;
  onApplyPreset: (p: Preset) => void;
  onDeletePreset: (name: string) => void;
  onCollapse: () => void;
  showConfirmRestore: boolean;
  onEnableConfirmPaid: () => void;
}

function ChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="ctl">
      <div className="ctl-label">{label}</div>
      <div className="chips">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`chip ${value === o.id ? "active" : ""}`}
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function AutoChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T | undefined;
  onChange: (v: T | undefined) => void;
}) {
  return (
    <div className="ctl">
      <div className="ctl-label">
        {label}
        <span className="fid-val">
          {value === undefined ? "Auto" : (labelOf(options, value) ?? "Auto")}
        </span>
      </div>
      <div className="chips">
        <button
          type="button"
          className={`chip ${value ? "" : "active"}`}
          aria-pressed={!value}
          onClick={() => onChange(undefined)}
        >
          Auto
        </button>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            className={`chip ${value === o.id ? "active" : ""}`}
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function RangeControl({
  label,
  value,
  display,
  min,
  max,
  step,
  disabled,
  scale,
  note,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  scale: [string, string];
  note?: ReactNode;
  onChange: (v: number) => void;
}) {
  const inputId = `viz-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <div className="ctl">
      <div className="ctl-label">
        {label}
        <span className={`fid-val ${disabled ? "off" : ""}`}>
          {display}
        </span>
      </div>
      <input
        id={inputId}
        type="range"
        aria-label={label}
        aria-valuetext={display}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        disabled={disabled}
      />
      <div className="fid-scale">
        <span>{scale[0]}</span>
        <span>{scale[1]}</span>
      </div>
      {note && <div className="dim ctl-note">{note}</div>}
    </div>
  );
}

// Collapsible group with a summary of the values customized inside it, so
// users can see at a glance whether a collapsed section holds a non-default
// setting. Empty `summary` means everything inside is at its default.
function ConfigGroup({
  title,
  summary,
  children,
  open,
}: {
  title: string;
  summary?: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details className="adv" open={open}>
      <summary>
        {title}
        {summary && <span className="adv-val">{summary}</span>}
      </summary>
      <div className="adv-body">{children}</div>
    </details>
  );
}

const labelOf = <T extends string>(
  options: readonly { id: T; label: string }[],
  id: T | undefined,
) => options.find((o) => o.id === id)?.label;

function fidelityTier(fidelity: number): "strict" | "balanced" | "creative" {
  if (fidelity >= 80) return "strict";
  if (fidelity >= 41) return "balanced";
  return "creative";
}

export default function VisualizePanel({
  settings,
  onChange,
  busy,
  disabled,
  engineName,
  engineCost,
  engineCostDetail,
  onRender,
  elapsed,
  busyStage,
  progress,
  cancelling,
  onCancel,
  durationHint,
  changedSinceRender,
  presets,
  onSavePreset,
  onApplyPreset,
  onDeletePreset,
  onCollapse,
  showConfirmRestore,
  onEnableConfirmPaid,
}: VisualizePanelProps) {
  const hasSun = SUN_PRESET_IDS.includes(
    settings.lighting as (typeof SUN_PRESET_IDS)[number],
  );
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  // Snapshot of the settings before "Reset render settings" so one click can
  // undo it (the custom instruction is never touched by the reset anyway).
  const [prevSettings, setPrevSettings] = useState<Settings | null>(null);
  const [savingPreset, setSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState("");
  const submitPreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSavePreset(trimmed);
    setPresetName("");
    setSavingPreset(false);
  };
  const resetRenderSettings = () => {
    setPrevSettings(settings);
    onChange({ ...DEFAULT_SETTINGS, custom_instruction: settings.custom_instruction });
  };
  const undoReset = () => {
    if (!prevSettings) return;
    onChange(prevSettings);
    setPrevSettings(null);
  };
  const lampDisabled =
    settings.lighting !== "night" && settings.lighting !== "sunset";
  const fidelity = fidelityTier(settings.fidelity);
  let renderLabel: ReactNode;
  if (busy) {
    renderLabel = (
      <>
        <span className="spinner" /> {busyStage}{" "}
        {progress != null ? `${progress}% · ` : ""}
        {elapsed}s
      </>
    );
  } else if (disabled) {
    renderLabel = "Import a design to render";
  } else {
    renderLabel = (
      <>
        <span>Render</span>
        <span className="btn-render-sub">
          {labelOf(STYLES, settings.style)} ·{" "}
          {labelOf(LIGHTINGS, settings.lighting)}
        </span>
      </>
    );
  }

  const customNote = settings.custom_instruction?.trim() ?? "";
  const customSnippet = customNote
    ? `Custom: ${customNote.slice(0, 22)}${customNote.length > 22 ? "…" : ""}`
    : "Custom";
  const sceneSummary = [
    settings.material === DEFAULT_SETTINGS.material
      ? null
      : settings.material === "custom"
        ? customSnippet
        : labelOf(MATERIALS, settings.material),
    settings.finish ? labelOf(FINISHES, settings.finish) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const envSummary = [
    settings.sky ? labelOf(SKIES, settings.sky) : null,
    settings.environment === DEFAULT_SETTINGS.environment
      ? null
      : settings.environment === "custom"
        ? customSnippet
        : labelOf(ENVIRONMENTS, settings.environment),
    settings.season ? labelOf(SEASONS, settings.season) : null,
    settings.weather ? labelOf(WEATHERS, settings.weather) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <aside className="controls vis-controls">
      <div className="controls-scroll">
      <div className="ctl-head">
        <span className="rail-title">Visualize</span>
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

      {/* Key configs — always visible */}
      <ChipGroup
        label="Style"
        options={STYLES}
        value={settings.style}
        onChange={(v) => onChange({ ...settings, style: v })}
      />
      <ChipGroup
        label="Lighting"
        options={LIGHTINGS}
        value={settings.lighting}
        onChange={(v) => onChange({ ...settings, lighting: v })}
      />

      <RangeControl
        label="Lamp temperature"
        display={`${settings.lamp_temp ?? 3000}K`}
        min={LAMP_TEMP_MIN}
        max={LAMP_TEMP_MAX}
        step={100}
        value={settings.lamp_temp ?? 3000}
        disabled={lampDisabled}
        scale={["WARM WHITE ~2700K", "DAYLIGHT ~6000K"]}
        note={lampDisabled ? "Applies to Night and Sunset lighting" : undefined}
        onChange={(v) => set({ lamp_temp: v })}
      />

      <RangeControl
        label="Geometry fidelity"
        display={fidelity}
        min={0}
        max={100}
        value={settings.fidelity}
        scale={["CREATIVE", "STRICT"]}
        note={
          <>
            Strict — geometry and camera locked · Balanced — surfaces may adapt
            slightly · Creative — may reinterpret details
            {fidelity !== "strict" && (
              <div className="fid-caution">
                The model may alter geometry — not recommended for client
                review
              </div>
            )}
          </>
        }
        onChange={(v) => set({ fidelity: v })}
      />

      <ConfigGroup title="Scene & materials" summary={sceneSummary}>
        <AutoChipGroup
          label="Materials"
          options={MATERIALS}
          value={settings.material}
          onChange={(v) => set({ material: v })}
        />
        <AutoChipGroup
          label="Finish"
          options={FINISHES}
          value={settings.finish}
          onChange={(v) => set({ finish: v })}
        />
        {settings.material === "custom" && (
          <div className="ctl custom-field">
            <label className="ctl-label" htmlFor="custom-material-note">
              Describe custom material
            </label>
            <textarea
              id="custom-material-note"
              className="inp detail-inp"
              placeholder="Describe the material (also saved as Additional direction)"
              value={settings.custom_instruction ?? ""}
              onChange={(e) => set({ custom_instruction: e.target.value })}
            />
          </div>
        )}
      </ConfigGroup>

      <ConfigGroup title="Environment & atmosphere" summary={envSummary}>
        <AutoChipGroup
          label="Sky"
          options={SKIES}
          value={settings.sky}
          onChange={(v) => set({ sky: v })}
        />
        <AutoChipGroup
          label="Environment"
          options={ENVIRONMENTS}
          value={settings.environment}
          onChange={(v) => set({ environment: v })}
        />
        <AutoChipGroup
          label="Season"
          options={SEASONS}
          value={settings.season}
          onChange={(v) => set({ season: v })}
        />
        <AutoChipGroup
          label="Weather"
          options={WEATHERS}
          value={settings.weather}
          onChange={(v) => set({ weather: v })}
        />
        {settings.environment === "custom" && (
          <div className="ctl custom-field">
            <label className="ctl-label" htmlFor="custom-environment-note">
              Describe custom environment
            </label>
            <textarea
              id="custom-environment-note"
              className="inp detail-inp"
              placeholder="Describe the setting (also saved as Additional direction)"
              value={settings.custom_instruction ?? ""}
              onChange={(e) => set({ custom_instruction: e.target.value })}
            />
          </div>
        )}
      </ConfigGroup>

      <ConfigGroup title="Camera & grade">
        <AutoChipGroup
          label="Sun direction"
          options={SUN_DIRECTIONS}
          value={settings.sun_direction}
          onChange={(v) => set({ sun_direction: v })}
        />
        <RangeControl
          label="Sun elevation"
          display={
            settings.sun_elevation == null
              ? "auto"
              : `${settings.sun_elevation}°`
          }
          min={SUN_ELEVATION_MIN}
          max={SUN_ELEVATION_MAX}
          step={1}
          value={settings.sun_elevation ?? 45}
          disabled={!hasSun}
          scale={["HORIZON 0°", "NOON 90°"]}
          onChange={(v) => set({ sun_elevation: v })}
        />
        <AutoChipGroup
          label="Focal length"
          options={FOCAL_LENGTHS.map((mm) => ({
            id: String(mm),
            label: `${mm}mm`,
          }))}
          value={
            settings.focal_length == null
              ? undefined
              : String(settings.focal_length)
          }
          onChange={(v) =>
            set({ focal_length: v == null ? undefined : Number(v) })
          }
        />
        <RangeControl
          label="Grade intensity"
          display={
            settings.grade_intensity == null
              ? "auto"
              : String(settings.grade_intensity)
          }
          min={GRADE_INTENSITY_MIN}
          max={GRADE_INTENSITY_MAX}
          step={1}
          value={settings.grade_intensity ?? 50}
          scale={["SUBTLE", "CINEMATIC"]}
          onChange={(v) => set({ grade_intensity: v })}
        />
        <AutoChipGroup
          label="Aperture"
          options={F_STOPS.map((f) => ({ id: String(f), label: `f/${f}` }))}
          value={settings.f_stop == null ? undefined : String(settings.f_stop)}
          onChange={(v) => set({ f_stop: v == null ? undefined : Number(v) })}
        />
        <RangeControl
          label="Saturation"
          display={
            settings.saturation == null ? "auto" : String(settings.saturation)
          }
          min={SATURATION_MIN}
          max={SATURATION_MAX}
          step={1}
          value={settings.saturation ?? 50}
          scale={["MUTED", "VIVID"]}
          onChange={(v) => set({ saturation: v })}
        />
      </ConfigGroup>

      <ConfigGroup
        title="Additional direction"
        summary={settings.custom_instruction?.trim() ? "set" : undefined}
      >
        <textarea
          className="inp detail-inp"
          placeholder="e.g. Make the facade exposed concrete · dark teak floor · overcast sky"
          value={settings.custom_instruction ?? ""}
          onChange={(e) => set({ custom_instruction: e.target.value })}
        />
      </ConfigGroup>

      {/* Saved presets: one click restores a stored model + config combo */}
      <div className="ctl">
        <div className="ctl-label">Presets</div>
        {savingPreset && (
          <div className="new-proj-row preset-save-row">
            <input
              className="inp new-proj"
              placeholder="Preset name…"
              autoFocus
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitPreset();
                if (e.key === "Escape") {
                  setPresetName("");
                  setSavingPreset(false);
                }
              }}
            />
            <button
              type="button"
              className="btn new-proj-add"
              disabled={!presetName.trim()}
              title="Save preset"
              aria-label="Save preset"
              onClick={submitPreset}
            >
              <PlusIcon size={14} />
            </button>
          </div>
        )}
        <div className="chips">
          {!savingPreset && (
            <button
              type="button"
              className="chip preset-save"
              onClick={() => setSavingPreset(true)}
              disabled={busy}
            >
              + Save
            </button>
          )}
          {presets.map((p) => (
            <span key={p.name} className="chip preset-chip">
              <button
                type="button"
                className="preset-apply"
                onClick={() => onApplyPreset(p)}
              >
                {p.name}
              </button>
              <button
                type="button"
                className="preset-del"
                aria-label={`Delete preset ${p.name}`}
                onClick={() => onDeletePreset(p.name)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="reset-btn"
        onClick={resetRenderSettings}
      >
        Reset render settings
      </button>
      {prevSettings && (
        <button type="button" className="reset-btn reset-undo" onClick={undoReset}>
          Undo reset
        </button>
      )}

      </div>

      {/* Render stays pinned below the scrolling controls */}
      <div className="render-footer">
        <div className="render-meta">
          <span className="render-engine" title={`Engine: ${engineName}`}>
            {engineName}
          </span>
          <span
            className="render-cost"
            title={`${engineCost} · ${engineCostDetail}`}
          >
            {engineCost}
          </span>
        </div>
        {changedSinceRender && (
          <div className="render-dirty-note">
            Settings changed since the last render
          </div>
        )}
        {showConfirmRestore && (
          <button
            type="button"
            className="confirm-restore-btn"
            onClick={onEnableConfirmPaid}
            title="Show the paid confirmation again before full renders"
          >
            Ask before paid renders
          </button>
        )}
        <span className="sr-only" role="status" aria-live="polite">
          {busy ? "Rendering…" : ""}
        </span>
        <button
          type="button"
          className="btn-render"
          onClick={onRender}
          disabled={busy || disabled}
          title="Start a paid render (⌘/Ctrl+Enter)"
        >
          {renderLabel}
        </button>
        {busy && (
          <button
            type="button"
            className="btn-cancel-render"
            onClick={onCancel}
            disabled={cancelling}
            title="Stop waiting for this render — the job may still finish on the server"
          >
            {cancelling ? "Cancelling…" : "Cancel render"}
          </button>
        )}
        {(busy || durationHint) && (
          <div className="render-hint">
            {busy &&
              (progress != null
                ? "Progress reported by the engine."
                : "The engine doesn't report progress — elapsed time is live.")}
            {busy && durationHint ? " " : null}
            {durationHint}
          </div>
        )}
      </div>
    </aside>
  );
}
