import type { Revision, Settings } from "../api";
import { fmtDate, shortModel } from "../api";
import {
  DEFAULT_SETTINGS,
  ENVIRONMENTS,
  FINISHES,
  LIGHTINGS,
  MATERIALS,
  SEASONS,
  SKIES,
  STYLES,
  SUN_DIRECTIONS,
  WEATHERS,
} from "../options";
import Modal from "./Modal";

interface RevisionDetailProps {
  revision: Revision;
  revisions: Revision[];
  vizSettings: Settings | null;
  onReuseSettings: (s: Settings) => void;
  onBranch: (id: number) => void;
  onSetCurrent: (id: number) => void;
  onClose: () => void;
}

const labelOf = <T extends string>(
  options: readonly { id: T; label: string }[],
  id: T | undefined,
) => options.find((o) => o.id === id)?.label;

/** Revision settings: its own stored settings, else the nearest ancestor's,
 *  else the visualization's initial settings. */
function settingsForRevision(
  rev: Revision,
  revisions: Revision[],
  fallback: Settings | null,
): Settings {
  const seen = new Set<number>();
  let cur: Revision | undefined = rev;
  while (cur && !seen.has(cur.id)) {
    const current: Revision = cur;
    seen.add(current.id);
    const stored = current.params?.settings;
    if (stored && Object.keys(stored).length > 0)
      return { ...DEFAULT_SETTINGS, ...stored };
    cur = current.parent_revision_id
      ? revisions.find((r) => r.id === current.parent_revision_id)
      : undefined;
  }
  return fallback ? { ...DEFAULT_SETTINGS, ...fallback } : { ...DEFAULT_SETTINGS };
}

function settingRows(s: Settings): [string, string][] {
  const rows: [string, string][] = [
    ["Fidelity", String(s.fidelity)],
    ["Style", labelOf(STYLES, s.style) ?? s.style],
    ["Lighting", labelOf(LIGHTINGS, s.lighting) ?? s.lighting],
    ["Material", labelOf(MATERIALS, s.material) ?? s.material],
    ["Environment", labelOf(ENVIRONMENTS, s.environment) ?? s.environment],
  ];
  if (s.finish) rows.push(["Finish", labelOf(FINISHES, s.finish) ?? s.finish]);
  if (s.sky) rows.push(["Sky", labelOf(SKIES, s.sky) ?? s.sky]);
  if (s.season) rows.push(["Season", labelOf(SEASONS, s.season) ?? s.season]);
  if (s.weather)
    rows.push(["Weather", labelOf(WEATHERS, s.weather) ?? s.weather]);
  rows.push(["Lamp temp", `${s.lamp_temp ?? 3000}K`]);
  if (s.sun_direction)
    rows.push([
      "Sun direction",
      labelOf(SUN_DIRECTIONS, s.sun_direction) ?? s.sun_direction,
    ]);
  if (s.sun_elevation != null)
    rows.push(["Sun elevation", `${s.sun_elevation}°`]);
  if (s.focal_length != null)
    rows.push(["Focal length", `${s.focal_length}mm`]);
  if (s.f_stop != null) rows.push(["Aperture", `f/${s.f_stop}`]);
  if (s.grade_intensity != null)
    rows.push(["Grade", String(s.grade_intensity)]);
  if (s.saturation != null) rows.push(["Saturation", String(s.saturation)]);
  return rows;
}

export default function RevisionDetail({
  revision,
  revisions,
  vizSettings,
  onReuseSettings,
  onBranch,
  onSetCurrent,
  onClose,
}: RevisionDetailProps) {
  const parent = revision.parent_revision_id
    ? revisions.find((r) => r.id === revision.parent_revision_id) ?? null
    : null;
  const settings = settingsForRevision(revision, revisions, vizSettings);
  const instruction = revision.params?.edit?.instruction;
  const manual = revision.params?.edit_kind === "manual";
  const prompt = instruction || revision.prompt;

  return (
    <Modal onClose={onClose} ariaLabel={`Revision ${revision.label} details`}>
      <div className="rev-detail">
        <div className="rev-head">
          <div className="rev-title-row">
            <strong className="rev-title">{revision.label}</strong>
            {parent && (
              <button
                type="button"
                className="rev-link"
                title={`Show ${parent.label}`}
                onClick={() => {
                  onSetCurrent(parent.id);
                  onClose();
                }}
              >
                ↳ from {parent.label}
              </button>
            )}
          </div>
          <div className="dim">{fmtDate(revision.created_at)}</div>
        </div>

        <dl className="rev-meta">
          <div>
            <dt>Model</dt>
            <dd>{revision.model ? shortModel(revision.model) : "—"}</dd>
          </div>
          <div>
            <dt>{instruction ? "Instruction" : "Prompt"}</dt>
            <dd className="rev-prompt">
              {manual
                ? "Manual tool edit"
                : prompt || "No prompt recorded"}
            </dd>
          </div>
        </dl>

        <div className="rev-section-title">Settings</div>
        <dl className="rev-settings">
          {settingRows(settings).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {settings.custom_instruction && (
          <div className="rev-note">
            <span className="rev-section-title">Additional direction</span>
            <p>{settings.custom_instruction}</p>
          </div>
        )}

        <div className="rev-actions">
          <button
            type="button"
            className="btn-edit-apply"
            onClick={() => {
              onReuseSettings(settings);
              onClose();
            }}
          >
            Reuse these settings
          </button>
          <button
            type="button"
            className="btn-edit-cancel"
            onClick={() => {
              onBranch(revision.id);
              onClose();
            }}
          >
            Branch from here
          </button>
        </div>
      </div>
    </Modal>
  );
}
