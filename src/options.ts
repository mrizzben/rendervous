// Architectural visualization presets (PLAN.md §10, UI.md).
// Ordered as they appear in the Visualize panel.

import type { Settings } from "./api";

// The initial state of the Visualize panel and the target of its reset button.
export const DEFAULT_SETTINGS: Settings = {
  fidelity: 90,
  style: "photoreal",
  lighting: "daylight",
  material: "original",
  environment: "none",
  lamp_temp: 3000, // Kelvin, warm white – daylight
  custom_instruction: "",
};

export const STYLES = [
  { id: "photoreal", label: "Photoreal" },
  { id: "editorial", label: "Editorial" },
  { id: "minimal", label: "Minimal" },
  { id: "atmospheric", label: "Atmospheric" },
] as const;

export type StyleId = (typeof STYLES)[number]["id"];

export const LIGHTINGS = [
  { id: "daylight", label: "Daylight" },
  { id: "overcast", label: "Overcast" },
  { id: "golden_hour", label: "Golden hour" },
  { id: "sunset", label: "Sunset" },
  { id: "night", label: "Night" },
] as const;

// Temperature of non-natural light sources (lamps, lightbulbs), in Kelvin.
export const LAMP_TEMP_MIN = 2700; // warm white
export const LAMP_TEMP_MAX = 6000; // daylight

// --- Advanced configs (override presets when set; undefined = auto) --------

// Direction of sunlight relative to the camera. `undefined` = let the
// lighting preset decide.
export const SUN_DIRECTIONS = [
  { id: "front", label: "Front" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "behind", label: "Behind" },
] as const;

export type SunDirectionId = (typeof SUN_DIRECTIONS)[number]["id"];

// Sun height above the horizon in degrees. Full physical range: 0° = on the
// horizon (sunset/sunrise), 90° = directly overhead (tropical noon).
// Golden hour sits at 5–12°; usable daylight 30–60°.
export const SUN_ELEVATION_MIN = 0;
export const SUN_ELEVATION_MAX = 90;

// Lighting presets with a visible sun; elevation/direction don't apply to
// overcast (sun behind clouds) or night (below horizon).
export const SUN_PRESET_IDS = ["daylight", "golden_hour", "sunset"] as const;

// Common architecture-photography focal lengths (mm). 17–24mm = tilt-shift
// territory for interiors/wide exteriors, 35mm general, 50mm natural
// perspective, 85mm details.
export const FOCAL_LENGTHS = [16, 24, 35, 50, 85] as const;

// F-stops. f/8–f/11 is the sharpness sweet spot for archviz; f/2.8–f/4 for
// shallow depth of field; f/16 the deepest focus before diffraction.
export const F_STOPS = [2.8, 4, 5.6, 8, 11, 16] as const;

export const MATERIALS = [
  { id: "original", label: "As designed" },
  { id: "concrete", label: "Concrete" },
  { id: "wood", label: "Wood" },
  { id: "stone", label: "Stone" },
  { id: "custom", label: "Custom" },
] as const;

export const ENVIRONMENTS = [
  { id: "none", label: "None" },
  { id: "tropical", label: "Tropical" },
  { id: "urban", label: "Urban" },
  { id: "forest", label: "Forest" },
  { id: "custom", label: "Custom" },
] as const;

// --- P1 features (each branch fills ONLY its own marker) -------------------

export const SEASONS = [
  { id: "summer", label: "Summer" },
  { id: "autumn", label: "Autumn" },
  { id: "winter", label: "Winter" },
  { id: "spring", label: "Spring" },
] as const;

export const WEATHERS = [
  { id: "clear", label: "Clear" },
  { id: "overcast", label: "Overcast" },
  { id: "fog", label: "Fog" },
  { id: "rain", label: "Rain" },
  { id: "snow", label: "Snow" },
] as const;

export const FINISHES = [
  { id: "matte", label: "Matte" },
  { id: "polished", label: "Polished" },
  { id: "weathered", label: "Weathered" },
] as const;

// Sky presets (Sun & Sky). The sky drives the light: describing it lets the
// model re-light the scene to match (Lumion Real Skies approach).
export const SKIES = [
  { id: "clear_blue", label: "Clear blue" },
  { id: "scattered_clouds", label: "Scattered clouds" },
  { id: "overcast_dramatic", label: "Dramatic overcast" },
  { id: "hazy", label: "Hazy" },
] as const;

// Grade intensity for the Style presets. 0-33 subtle, 34-66 moderate,
// 67-100 cinematic. Unset = the preset's grade wording stands alone.
export const GRADE_INTENSITY_MIN = 0;
export const GRADE_INTENSITY_MAX = 100;

// Saturation scale for the color grade. 50 ≈ natural, 0 ≈ monochrome,
// 100 ≈ hyper-saturated.
export const SATURATION_MIN = 0;
export const SATURATION_MAX = 100;

// --- User-saved presets (model selection + visualization config) ------------

// A named snapshot of the render engine and the full Visualize panel state
// (custom_instruction included), stored client-side.
export interface Preset {
  name: string;
  modelId: string;
  settings: Settings;
}

// localStorage key, matching the "rendervous_" prefix of KEY_STORAGE in api.ts.
export const PRESETS_STORAGE_KEY = "rendervous_presets";

// Defensive read: absent key, corrupt JSON, non-array payloads, or malformed
// entries all degrade to [] or skipped entries rather than throwing — presets
// are a convenience and must never block startup.
export function loadPresets(): Preset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is Preset =>
        !!p &&
        typeof p === "object" &&
        typeof (p as Preset).name === "string" &&
        typeof (p as Preset).modelId === "string" &&
        !!(p as Preset).settings &&
        typeof (p as Preset).settings === "object",
    );
  } catch {
    return [];
  }
}

// Write may fail on quota; presets are non-critical so the error is swallowed.
export function savePresets(presets: Preset[]): void {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // quota exceeded / storage unavailable — keep UI working without persistence
  }
}

// --- per-design Visualize draft (localStorage) ------------------------------

export const SETTINGS_DRAFT_PREFIX = "rendervous_settings_draft_";

// Defensive read: corrupt/missing draft falls back to the design's stored
// visualization settings (or defaults) instead of throwing.
export function loadSettingsDraft(designId: number): Partial<Settings> | null {
  try {
    const raw = localStorage.getItem(SETTINGS_DRAFT_PREFIX + designId);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      return null;
    return parsed as Partial<Settings>;
  } catch {
    return null;
  }
}

export function saveSettingsDraft(designId: number, settings: Settings): void {
  try {
    localStorage.setItem(
      SETTINGS_DRAFT_PREFIX + designId,
      JSON.stringify(settings),
    );
  } catch {
    // quota exceeded / storage unavailable — keep UI working without persistence
  }
}
