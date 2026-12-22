// Minimal typed API client for the Rendervous backend.
// The backend proxies OpenRouter; the user's own key is sent as X-OpenRouter-Key.

export interface Health {
  ok: boolean;
  key_configured?: boolean;
}

export type PriceUnit = "image" | "megapixel" | "token";

export interface ModelInfo {
  id: string;
  name: string;
  recommended: boolean;
  input_price: number | null;
  price_usd: number | null; // USD per unit (image, megapixel, or token)
  price_unit: PriceUnit | null;
  context_length: number | null;
}

export interface Job {
  id: number;
  status: "queued" | "running" | "done" | "failed";
  progress: number | null;
  image_url: string | null;
  error: string | null;
  model: string | null;
  prompt: string;
  params: {
    width: number;
    height: number;
    steps: number;
    cfg: number;
    denoise: number;
    seed: number;
    settings?: Settings;
  };
  created_at?: string;
}

export interface ProjectSummary {
  id: number;
  name: string;
  created_at: string;
  design_count: number;
  visualization_count: number;
  render_count: number;
  archived: boolean;
}

export interface Revision {
  id: number;
  parent_revision_id: number | null;
  label: string;
  prompt: string;
  model: string | null;
  params:
    | (Job["params"] & {
        aspect_ratio?: string | null;
        settings?: Partial<Settings>;
        edit?: { instruction?: string; kind?: string } | null;
        edit_kind?: string;
        tools?: Record<string, unknown>;
      })
    | null;
  image_url: string | null;
  created_at: string;
}

export interface Visualization {
  id: number;
  name: string;
  settings: Settings | null;
  current_revision_id: number | null;
  revisions: Revision[];
}

export interface Design {
  id: number;
  name: string;
  image_url: string | null;
  created_at: string;
  archived?: boolean;
  visualizations: Visualization[];
}

export interface ProjectDetail {
  id: number;
  name: string;
  designs: Design[];
  created_at?: string;
}

export interface Settings {
  fidelity: number; // 0-100, 90 = strict default
  style: "photoreal" | "editorial" | "minimal" | "atmospheric";
  lighting: "daylight" | "overcast" | "golden_hour" | "sunset" | "night";
  material: "original" | "concrete" | "wood" | "stone" | "custom";
  environment: "none" | "tropical" | "urban" | "forest" | "custom";
  lamp_temp?: number; // Kelvin, 2700 (warm white) – 6000 (daylight)
  // --- Advanced configs (undefined = auto, preset wording stands alone) ---
  sun_direction?: "front" | "left" | "right" | "behind";
  sun_elevation?: number; // degrees above horizon, 0–90
  focal_length?: number; // mm
  f_stop?: number;
  // --- P1 features (each branch fills ONLY its own marker line) ---
  season?: "summer" | "autumn" | "winter" | "spring";
  weather?: "clear" | "overcast" | "fog" | "rain" | "snow";
  finish?: "matte" | "polished" | "weathered";
  sky?: "clear_blue" | "scattered_clouds" | "overcast_dramatic" | "hazy";
  grade_intensity?: number; // 0-100, higher = more cinematic
  saturation?: number; // 0-100, 50 = natural
  custom_instruction?: string;
}

export interface EditSpec {
  /** Selection bbox in natural image px (actual rect for kind="rect"). */
  x: number;
  y: number;
  w: number;
  h: number;
  instruction: string;
  kind: "rect" | "lasso" | "pen";
  /** lasso polygon / pen polyline, flat [x1,y1, x2,y2, …] natural px */
  points?: number[];
  /** pen tip in natural px */
  width?: number;
}

export interface GenerationRequest {
  model?: string;
  prompt?: string;
  negative_prompt?: string;
  width?: number;
  height?: number;
  aspect_ratio?: string;
  steps?: number;
  cfg?: number;
  denoise?: number;
  seed?: number;
  image_url?: string; // base64 data URL for img2img
  project_id?: number;
  design_id?: number;
  visualization_id?: number;
  parent_revision_id?: number;
  edit?: EditSpec | null; // region edit of a rendered image
  settings?: Settings;
}

interface ApiDesign {
  id: number;
  name: string;
  image_url: string | null;
  created_at: string;
  visualizations?: ApiViz[];
}
interface ApiViz {
  id: number;
  name: string;
  settings: Settings | null;
  current_revision_id: number | null;
  revisions?: Revision[];
}

// --- key handling -----------------------------------------------------------

const KEY_STORAGE = "rendervous_api_key";

export function storedKey(): string {
  return localStorage.getItem(KEY_STORAGE) ?? "";
}

export function saveKey(k: string): void {
  localStorage.setItem(KEY_STORAGE, k.trim());
}

// Headers: BYOK overrides server env; always sent when present.
function authHeaders(): Record<string, string> {
  const k = storedKey();
  return k ? { "X-OpenRouter-Key": k } : {};
}

export function hasUserKey(): boolean {
  return storedKey().length > 0;
}

// --- helpers ----------------------------------------------------------------

/** Throw a descriptive Error for a non-2xx response (backend {detail|error}). */
async function parseError(res: Response): Promise<never> {
  let detail = "";
  try {
    const j = await res.json();
    detail = j.detail ?? j.error ?? JSON.stringify(j);
  } catch {
    detail = res.statusText;
  }
  throw new Error(`${res.status} ${detail}`);
}

async function jfetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) await parseError(res);
  return res.json() as Promise<T>;
}

// --- endpoints ----------------------------------------------------------------

export function getHealth(): Promise<Health> {
  return jfetch<Health>("/api/health");
}

export function getModels(): Promise<ModelInfo[]> {
  // backend wraps the list: { models: [...] }
  return jfetch<{ models: ModelInfo[] }>("/api/models").then((r) => r.models);
}

export function generate(req: GenerationRequest): Promise<{ job_id: number }> {
  return jfetch<{ job_id: number }>("/api/generate", {
    method: "POST",
    body: JSON.stringify(req),
  });
}

/** Fetch a /images URL and convert it to a base64 data URL (same-origin).
 *  Used to feed a rendered revision back into img2img for region edits. */
export function imageUrlToDataUrl(url: string): Promise<string> {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`could not load image (${r.status})`);
    return r.blob();
  }).then(
    (blob) =>
      new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result as string);
        fr.onerror = () => reject(new Error("could not read image"));
        fr.readAsDataURL(blob);
      }),
  );
}

/** Persist a model-free (client-baked) edit as a minor revision. */
export function saveEdit(
  visualizationId: number,
  parentRevisionId: number,
  blob: Blob,
  meta: unknown,
): Promise<{ ok: true; id: number; label: string }> {
  const fd = new FormData();
  fd.append("visualization_id", String(visualizationId));
  fd.append("parent_revision_id", String(parentRevisionId));
  fd.append("meta", JSON.stringify(meta));
  fd.append("file", blob, "edit.png");
  return fetch("/api/edits", { method: "POST", body: fd, headers: authHeaders() }).then(
    async (r) => {
      if (!r.ok) await parseError(r);
      return r.json() as Promise<{ ok: true; id: number; label: string }>;
    },
  );
}

export function getJob(id: number): Promise<Job> {
  return jfetch<Job>(`/api/jobs/${id}`);
}

export function createProject(name: string): Promise<ProjectSummary> {
  return jfetch<ProjectSummary>("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function listProjects(
  includeArchived = false,
): Promise<ProjectSummary[]> {
  return jfetch<ProjectSummary[]>(
    `/api/projects${includeArchived ? "?include_archived=true" : ""}`,
  );
}

export function getProject(id: number): Promise<ProjectDetail> {
  return jfetch<ProjectDetail>(`/api/projects/${id}`);
}

export function renameProject(id: number, name: string): Promise<unknown> {
  return jfetch<unknown>(`/api/projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function setProjectArchived(
  id: number,
  archived: boolean,
): Promise<unknown> {
  return jfetch<unknown>(`/api/projects/${id}/archive`, {
    method: "POST",
    body: JSON.stringify({ archived }),
  });
}

export function deleteProject(id: number): Promise<unknown> {
  return jfetch<unknown>(`/api/projects/${id}`, { method: "DELETE" });
}

export function renameDesign(id: number, name: string): Promise<unknown> {
  return jfetch<unknown>(`/api/designs/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function setDesignArchived(
  id: number,
  archived: boolean,
): Promise<unknown> {
  return jfetch<unknown>(`/api/designs/${id}/archive`, {
    method: "POST",
    body: JSON.stringify({ archived }),
  });
}

export function deleteDesign(id: number): Promise<unknown> {
  return jfetch<unknown>(`/api/designs/${id}`, { method: "DELETE" });
}

export function uploadDesign(
  projectId: number,
  name: string,
  file: File,
): Promise<ApiDesign> {
  const fd = new FormData();
  fd.append("name", name);
  fd.append("file", file);
  return fetch(`/api/projects/${projectId}/designs`, {
    method: "POST",
    body: fd,
    headers: authHeaders(),
  }).then(async (res) => {
    if (!res.ok) await parseError(res);
    return res.json() as Promise<ApiDesign>;
  });
}

export function createVisualization(
  designId: number,
  name?: string,
  settings?: Settings,
): Promise<Visualization> {
  return jfetch<Visualization>("/api/visualizations", {
    method: "POST",
    body: JSON.stringify({ design_id: designId, name, settings }),
  });
}

export function restoreRevision(id: number): Promise<unknown> {
  return jfetch<unknown>(`/api/revisions/${id}/restore`, { method: "POST" });
}

export function deleteRevision(id: number): Promise<unknown> {
  return jfetch<unknown>(`/api/revisions/${id}`, { method: "DELETE" });
}

// --- aspect ratio detection ------------------------------------------------

/** Supported output aspect ratios, in preference order (first wins ties). */
// Aspect ratios accepted by the OpenRouter Image API (normalized enum, see
// https://openrouter.ai/docs/guides/overview/multimodal/image-generation).
export const ASPECT_RATIOS = [
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "4:5",
  "5:4",
  "1:2",
  "2:1",
  "1:4",
  "4:1",
  "1:8",
  "8:1",
  "9:21",
  "21:9",
] as const;

export type AspectRatio = (typeof ASPECT_RATIOS)[number];

/** Snap an image's dimensions to the nearest supported ratio.
 *  Compares log-ratios so 9:16 and 16:9 sit equal-and-opposite (a 2x-tall
 *  image is as "far" from 1:1 as a 2x-wide one). Ties: earliest in list.
 *  When `tol` is given and the nearest ratio is farther than `tol` (log
 *  distance), returns "auto" instead — degenerate inputs get a free-form
 *  match via prompt hint rather than a forced, visibly-wrong snap. */
export function closestAspectRatio(
  width: number,
  height: number,
  tol = Infinity,
): AspectRatio | "auto" {
  const v = Math.log(width / height);
  let best: AspectRatio = ASPECT_RATIOS[0];
  let bestD = Infinity;
  for (const r of ASPECT_RATIOS) {
    const [w, h] = r.split(":").map(Number);
    const d = Math.abs(v - Math.log(w / h));
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return bestD <= tol ? best : "auto";
}

/** Decode an image file just to read its dimensions + snapped ratio.
 *  Ratios farther than ~28% (log 0.25) from every listed option come back
 *  as "auto" so the renderer matches by prompt hint instead of a bad snap. */
export function measureImage(
  file: File,
): Promise<{ width: number; height: number; ratio: AspectRatio | "auto" }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Unsupported or corrupt image"));
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        width: img.width,
        height: img.height,
        ratio: closestAspectRatio(img.width, img.height, 0.25),
      });
    };
    img.src = url;
  });
}

// --- file -> base64 data URL (client-side, capped at 2048px) ---------------

// File types the app accepts for design imports; shared with <input accept>
// and the upload validation in LeftRail.
export const ACCEPTED_LIST = ["image/jpeg", "image/png", "image/webp"];
export const ACCEPTED_TYPES = ACCEPTED_LIST.join(",");

// Max design-import file size in MB. Matches nginx client_max_body_size
// (nginx.conf) — the upload is multipart, so file bytes ≈ request body.
export const MAX_UPLOAD_MB = 10;

// --- polling ----------------------------------------------------------------

export class RenderCancelledError extends Error {
  constructor() {
    super("Render cancelled");
    this.name = "RenderCancelledError";
  }
}

export async function pollUntil<T>(
  fn: () => Promise<T>,
  isDone: (v: T) => boolean,
  intervalMs = 2000,
  timeoutMs = 900_000,
  opts: { signal?: AbortSignal; onTick?: (v: T) => void } = {},
): Promise<T> {
  // A job that never reaches a terminal state (worker died, server restarted
  // mid-render) must not spin the Render button forever.
  const t0 = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (opts.signal?.aborted) throw new RenderCancelledError();
    const v = await wait(0).then(fn);
    if (opts.signal?.aborted) throw new RenderCancelledError();
    opts.onTick?.(v);
    if (isDone(v)) return v;
    if (Date.now() - t0 > timeoutMs)
      throw new Error(
        "Render timed out — the job may still finish; check the filmstrip later.",
      );
    await wait(intervalMs, opts.signal);
  }
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new RenderCancelledError());
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new RenderCancelledError());
    };
    const timer = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// --- formatting -------------------------------------------------------------

export function fmtPrice(
  usd: number | string | null | undefined,
  unit?: PriceUnit | null,
): string {
  if (usd == null) return "price not listed";
  const n = Number(usd);
  if (Number.isNaN(n)) return "price not listed";
  // Display in the same unit OpenRouter uses on its models page: per image,
  // per megapixel, or per million tokens. Trailing zeros stripped (like the
  // site, which shows "$0.03 per image", not "$0.030").
  switch (unit) {
    case "megapixel":
      return `$${trimUsd(n)} per megapixel`;
    case "token": {
      const perM = n * 1e6;
      return `$${perM >= 100 ? perM.toFixed(0) : trimUsd(perM)} per million output tokens`;
    }
    default: // "image" (or unknown) — per image
      return `$${trimUsd(n)} per image`;
  }
}

function trimUsd(n: number): string {
  return String(Number(n.toFixed(4)));
}

/** Provider's human name when the catalog supplies one, else the short slug. */
export function modelName(m: { id: string; name?: string | null }): string {
  const name = m.name?.trim();
  return name || shortModel(m.id);
}

/** Per-render estimate for token/megapixel models, using an explicit typical
 *  output band and keeping the listed rate as secondary detail. */
export function renderPriceEstimate(m: ModelInfo | null): {
  primary: string;
  detail: string;
} {
  if (!m || m.price_usd == null) {
    return {
      primary: "Cost not listed",
      detail: "Check the provider's model page for current pricing.",
    };
  }
  const rate = Number(m.price_usd);
  if (m.price_unit === "image") {
    return {
      primary: `$${trimUsd(rate)} per render`,
      detail: "Billed per generated image.",
    };
  }
  if (m.price_unit === "token") {
    const lo = rate * 1000;
    const hi = rate * 3000;
    const loS = trimUsd(lo);
    const hiS = trimUsd(hi);
    return {
      primary:
        loS === hiS
          ? `Estimated $${loS} per render`
          : `Estimated $${loS}–$${hiS} per render`,
      detail: `Assumes 1K–3K output tokens · ${fmtPrice(m.price_usd, "token")}`,
    };
  }
  if (m.price_unit === "megapixel") {
    const lo = rate * 1;
    const hi = rate * 2;
    const loS = trimUsd(lo);
    const hiS = trimUsd(hi);
    return {
      primary:
        loS === hiS
          ? `Estimated $${loS} per render`
          : `Estimated $${loS}–$${hiS} per render`,
      detail: `Assumes 1–2 MP output · ${fmtPrice(m.price_usd, "megapixel")}`,
    };
  }
  return {
    primary: fmtPrice(m.price_usd, m.price_unit),
    detail: "Listed price from the OpenRouter model catalog.",
  };
}

/** Compact per-render label for header/footer summaries. */
export function renderCostLabel(m: ModelInfo | null): string {
  return renderPriceEstimate(m).primary;
}

export function shortModel(id: string): string {
  // "google/gemini-2.5-flash-image" -> "gemini-2.5-flash-image"
  const slash = id.lastIndexOf("/");
  return slash >= 0 ? id.slice(slash + 1) : id;
}

/** Readable label for imported screenshot designs; full names stay in title. */
export function designDisplayName(name: string): string {
  const m = name
    .trim()
    .match(
      /^Screenshot\s+(\d{4})-(\d{2})-(\d{2})\s+at\s+(\d{2})[.:](\d{2})[.:](\d{2})(?:\.\w+)?$/i,
    );
  if (!m) return name;
  return `Screenshot ${m[3]}/${m[2]} ${m[4]}:${m[5]}`;
}

/** Default name for a newly imported design: strips extensions and turns raw
 *  "Screenshot …" filenames into labels whose distinguishing time fits. */
export function defaultDesignName(
  fileName: string,
  isFirst: boolean,
  index: number,
): string {
  if (isFirst) return "Reference";
  const clean = fileName.replace(/\.[^.]+$/, "").trim();
  const display = designDisplayName(clean);
  return display !== clean ? display : clean || `Design ${index}`;
}

export interface ErrorInfo {
  text: string;
  keyFix?: boolean;
  retryable?: boolean;
}

/** Translate raw HTTP/provider failures into plain language plus recovery. */
export function describeError(e: unknown): ErrorInfo {
  const raw = e instanceof Error ? e.message : String(e);
  const match = raw.match(/^(?:OpenRouter error\s+)?(\d{3})\b/i);
  const status = match ? Number(match[1]) : 0;
  if (status === 401 || /\b401\b/.test(raw)) {
    return {
      text: "Your OpenRouter key was rejected — check or clear it in the header.",
      keyFix: true,
    };
  }
  if (status === 402 || /\b402\b/.test(raw)) {
    return {
      text: "OpenRouter reports insufficient credit for this key — add credit or switch keys in the header.",
      keyFix: true,
    };
  }
  if (status === 429 || /\b429\b/.test(raw)) {
    return {
      text: "OpenRouter rate-limited this request — wait a moment and try again.",
      retryable: true,
    };
  }
  if (status >= 500) {
    return {
      text: `The render service hit a server error (${status}) — try again in a moment.`,
      retryable: true,
    };
  }
  if (/timed out/i.test(raw)) {
    return {
      text: "The render timed out — the job may still finish; check the filmstrip later.",
    };
  }
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    return {
      text: "Could not reach the render service — check your connection and try again.",
      retryable: true,
    };
  }
  if (status === 400) {
    return { text: `The request was rejected: ${raw.replace(/^400\s*/, "")}` };
  }
  return { text: raw };
}

export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString();
}

export function fmtDay(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
}

export type { ApiDesign };
