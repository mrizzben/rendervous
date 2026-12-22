"""Rendervous FastAPI app.

A1111-style Stable Diffusion WebUI clone backed by OpenRouter image models.
Async generation via a single background worker thread consuming a job queue.
"""

import base64
import contextlib
import io
import json
import logging
import os
import queue
import threading
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageDraw, ImageOps, UnidentifiedImageError
from pydantic import BaseModel

from . import db, geometry, model_catalog, prompt_builder
from . import openrouter as or_


def _refresh_model_catalog(stop: threading.Event) -> None:
    logger = logging.getLogger(__name__)
    cache_path = Path(db.DATA_DIR) / "models_catalog.json"
    while not stop.is_set():
        try:
            if model_catalog.refresh_catalog(cache_path):
                logger.info("Refreshed the OpenRouter image-model catalog")
        except Exception as exc:  # noqa: BLE001 — stale catalog remains usable
            logger.warning("Model catalog refresh failed: %s", exc)
        if stop.wait(model_catalog.REFRESH_INTERVAL_SECONDS // 2):
            return


@contextlib.asynccontextmanager
async def _lifespan(_app: FastAPI):
    stop = threading.Event()
    threading.Thread(
        target=_refresh_model_catalog,
        args=(stop,),
        daemon=True,
        name="rendervous-model-catalog",
    ).start()
    try:
        yield
    finally:
        stop.set()


app = FastAPI(title="Rendervous", lifespan=_lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
try:
    os.makedirs(db.IMAGES_DIR, exist_ok=True)
except OSError as e:
    raise RuntimeError(f"images directory unwritable: {e}") from e
app.mount("/images", StaticFiles(directory=db.IMAGES_DIR), name="images")

# ------------------------------------------------------------------ helpers


def _json(text: str) -> dict:
    """Parse a stored JSON blob; corrupt/empty rows fall back to {}."""
    try:
        return json.loads(text or "{}")
    except (ValueError, TypeError):
        return {}


def _public_params(params: dict) -> dict:
    """Stored job/revision params minus the reference data URL.

    The browser already has the reference as the design's /images URL;
    re-sending multi-MB base64 on every 2s job poll (and per revision in the
    project tree) buys nothing.
    """
    out = dict(params)
    out.pop("image_url", None)
    return out


def _image_url(path: str) -> str:
    """DB image_path -> client-visible /images/{filename} URL, or ''."""
    if not path:
        return ""
    return f"/images/{os.path.basename(path)}"


def _data_url(path: str) -> str:
    """DB image_path -> base64 data URL (what OpenRouter actually needs).

    The design reference lives on local disk; the worker sends it to
    OpenRouter as an inline data URL rather than a URL the provider could
    fetch. The browser-facing /images URL is for humans, not for the API.
    """
    full = os.path.join(db.IMAGES_DIR, os.path.basename(path))
    try:
        with open(full, "rb") as f:
            raw = f.read()
    except OSError as e:
        # Missing/corrupt reference image: fail the job with a clear message
        # instead of a raw traceback surface in the job UI.
        raise or_.OpenRouterError(f"reference image unreadable: {e}") from e
    ext = path.rsplit(".", 1)[-1].lower() if "." in path else "png"
    mime = {
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
        "webp": "image/webp",
    }.get(ext, "image/png")
    return f"data:{mime};base64," + base64.b64encode(raw).decode()


def _image_size(data_url: str) -> tuple[int, int]:
    """Decode a base64 data URL and return the image's (width, height)."""
    img = Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1])))
    return img.width, img.height


def _save_bytes(data: bytes, ext: str = "png") -> str:
    """Persist raw bytes under data/images and return the relative path."""
    fname = db.new_image_path(ext)
    try:
        with open(os.path.join(db.IMAGES_DIR, fname), "wb") as f:
            f.write(data)
    except OSError as e:
        raise or_.OpenRouterError(f"could not save image: {e}") from e
    return fname


MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # keep in sync with nginx client_max_body_size


def _resize(data: bytes, width, height) -> bytes:
    """Resize+center-crop output to width x height; always emit PNG.

    Keeps the API honest about the requested size without much code. Also
    normalizes provider formats (some ignore output_format and return WEBP).
    """
    if not width and not height:
        return data
    img = Image.open(io.BytesIO(data))
    w, h = width or img.width, height or img.height
    if img.format == "PNG" and (img.width, img.height) == (w, h):
        return data
    img = ImageOps.fit(img.convert("RGB"), (w, h), Image.Resampling.LANCZOS)
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


async def _read_upload(upload: UploadFile) -> tuple[bytes, str]:
    """Read an upload with a hard size cap and verify it is a real image.

    The bytes decide the format, not the filename: a .exe renamed .png never
    reaches disk, and a .webp named .png is stored under its true extension.
    """
    data = bytearray()
    while chunk := await upload.read(1 << 20):
        data += chunk
        if len(data) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Image is too large — the max file size is 10 MB.",
            )
    if not data:
        raise HTTPException(status_code=400, detail="empty upload")
    raw = bytes(data)
    try:
        img = Image.open(io.BytesIO(raw))
        fmt = (img.format or "").lower()
        img.verify()
    except Image.DecompressionBombError as e:
        raise HTTPException(
            status_code=400, detail="Image is too large to process"
        ) from e
    except (UnidentifiedImageError, OSError) as e:
        raise HTTPException(
            status_code=400, detail="Unsupported or corrupt image"
        ) from e
    ext = {"jpeg": "jpg", "png": "png", "webp": "webp"}.get(fmt)
    if not ext:
        raise HTTPException(status_code=400, detail=f"unsupported image format: {fmt}")
    return raw, ext


def client_api_key(header_key: str | None, body_key: str | None) -> str:
    """Per-request key, first non-empty of header/body, else env fallback."""
    for k in (header_key, body_key):
        if k:
            return k
    return os.environ.get("OPENROUTER_API_KEY", "")


@app.post("/api/edits")
async def manual_edit(
    visualization_id: int = Form(...),
    parent_revision_id: int = Form(...),
    meta: str = Form("{}"),
    file: UploadFile | None = File(default=None),
):
    """Save a model-free edit (rotate/flip/tones/sharpen/vignette…) as a
    minor revision of the parent. Deterministic tools bake client-side;
    this endpoint only persists the result and chains it as v2 → v2.1 …"""
    if file is None:
        raise HTTPException(status_code=400, detail="file (multipart) required")
    if not db.get_visualization(visualization_id):
        raise HTTPException(status_code=404, detail="visualization not found")
    data, ext = await _read_upload(file)
    path = _save_bytes(data, ext or "png")
    label = _next_edit_label(visualization_id, parent_revision_id)
    revision_id = db.create_revision(
        visualization_id=visualization_id,
        parent_revision_id=parent_revision_id,
        label=label,
        prompt="",
        negative_prompt="",
        model="manual",
        params=json.dumps({"edit_kind": "manual", "tools": _json(meta)}),
        image_path=path,
    )
    db.set_current_revision(visualization_id, revision_id)
    return {"ok": True, "id": revision_id, "label": label}


# ------------------------------------------------------------------ models


class EditSpec(BaseModel):
    """Region edit: rectangle in natural image pixels + change description."""

    x: int
    y: int
    w: int
    h: int
    instruction: str
    kind: Literal["rect", "lasso", "pen"] = "rect"
    # lasso polygon / pen polyline, flat [x1,y1,x2,y2,…] in native px
    points: list[int] | None = None
    width: int | None = None  # pen tip in native px


class GenerateRequest(BaseModel):
    model: str | None = None
    prompt: str | None = None
    negative_prompt: str | None = None
    width: int | None = None
    height: int | None = None
    aspect_ratio: str | None = None
    steps: int | None = None
    cfg: float | None = None
    denoise: float | None = None
    seed: int | None = None
    image_url: str | None = None  # data URL (img2img input)
    project_id: int | None = None
    design_id: int | None = None
    visualization_id: int | None = None
    parent_revision_id: int | None = None
    edit: EditSpec | None = None  # region edit of a rendered image
    settings: dict | None = None
    api_key: str | None = None


@app.get("/api/health")
def health():
    env_key = bool(os.environ.get("OPENROUTER_API_KEY"))
    return {"ok": True, "key_configured": env_key}


def _next_edit_label(viz_id: int, parent_id: int | None) -> str:
    """Minor-label builder shared by AI region edits and manual tool edits:
    v2 → v2.1 → v2.2 … (unique, monotone, derived from existing rows)."""
    rows = db.list_revisions(viz_id)
    last = db.last_revision(viz_id)
    parent_row = next((r for r in rows if r["id"] == parent_id), last)
    base = (parent_row["label"] if parent_row else "v0").split(".")[0]
    k = 1 + sum(1 for r in rows if r["label"].startswith(base + "."))
    return f"{base}.{k}"


def build_edit_prompt(edit: EditSpec, img_w: int, img_h: int) -> str:
    """Prompt for an exact-region edit. Rect edits are constrained by
    coordinates; lasso/pen edits by a highlighter marker composited onto a
    copy of the input image (see _annotate_image)."""
    if edit.kind in ("lasso", "pen"):
        return (
            "This is an exact-region retouching task on an image of "
            f"{img_w}x{img_h} pixels. A region is marked with a bright "
            "translucent magenta highlighter marker. Change ONLY the "
            f"marked region: {edit.instruction}. "
            "The marking is an annotation made on a copy of the image — "
            "fully remove the marker and reconstruct the original "
            "realistic look inside the marked region while applying the "
            "change. Everything outside the marked region must remain "
            "pixel-identical: same content, framing, colors, lighting — "
            "no shift, no crop, no zoom. Inside the marked region keep "
            "the architecture, materials and lighting consistent with the "
            "rest of the image. The marked region lies within the "
            f"bounding box ({edit.x},{edit.y})–({edit.x + edit.w},{edit.y + edit.h})."
        )
    return (
        "This is an exact-region retouching task on an image of "
        f"{img_w}x{img_h} pixels. Change ONLY the rectangle from "
        f"({edit.x},{edit.y}) to ({edit.x + edit.w},{edit.y + edit.h}): "
        f"{edit.instruction}. "
        "Everything outside this rectangle must remain pixel-identical: "
        "same content, same framing, same colors, same lighting — no "
        "shift, no crop, no zoom. Inside the rectangle keep the surrounding "
        "architecture, materials and lighting consistent with the rest of "
        "the image."
    )


MARK = (236, 72, 153)  # bright magenta highlighter


def _annotate_image(data_url: str, edit: EditSpec, w: int, h: int) -> str:
    """Composite the selection marker onto a COPY of the input image.

    Lasso → translucent polygon fill + solid outline. Pen → translucent fat
    stroke + solid centerline. Returns a PNG data URL; the stored input is
    never modified on disk, the marked copy only rides on the job.
    """
    img = Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))).convert(
        "RGBA"
    )
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    raw = edit.points or []
    pts = [
        (max(0, min(w - 1, raw[i])), max(0, min(h - 1, raw[i + 1])))
        for i in range(0, len(raw) - 1, 2)
    ]
    if not pts:
        raise or_.OpenRouterError("empty selection points")
    if edit.kind == "pen" and edit.width:
        r = max(2, edit.width // 2)
        d.line(pts, fill=(*MARK, 110), width=max(2, edit.width), joint="curve")
        for x, y in (pts[0], pts[-1]):
            d.ellipse((x - r, y - r, x + r, y + r), fill=(*MARK, 110))
        d.line(
            pts, fill=(*MARK, 255), width=max(2, edit.width // 10), joint="curve"
        )
    else:
        if len(pts) >= 2:
            d.polygon(pts, fill=(*MARK, 110))
            d.line(
                pts + [pts[0]],
                fill=(*MARK, 255),
                width=max(4, w // 170),
                joint="curve",
            )
    merged = Image.alpha_composite(img, overlay).convert("RGB")
    buf = io.BytesIO()
    merged.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


@app.get("/api/models")
def get_models():
    try:
        return {"models": or_.list_models()}
    except or_.OpenRouterError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e


@app.post("/api/generate")
def generate(req: GenerateRequest, x_openrouter_key: str | None = Header(default=None)):
    """Queue a generation job. Returns job_id (and revision_id if derived)."""
    key = client_api_key(x_openrouter_key, req.api_key)

    settings = req.settings or {}
    prompt = req.prompt
    if not prompt:
        prompt = prompt_builder.build_prompt(settings)

    # Resolve the input image: explicit image_url wins; else the design's
    # reference image (as a base64 data URL); else None (no reference).
    image_url = req.image_url
    if not image_url and req.design_id:
        design = db.get_design(req.design_id)
        if design:
            image_url = _data_url(design["image_path"])

    # Region edit: the edit spec defines the prompt and needs an input image.
    if req.edit:
        if not image_url:
            raise HTTPException(
                status_code=400,
                detail="an area edit requires an input image (image_url or design_id)",
            )
        w, h = _image_size(image_url)
        edit = req.edit
        if edit.kind == "lasso" and (not edit.points or len(edit.points) < 6):
            raise HTTPException(
                status_code=400, detail="lasso selection needs at least 3 points"
            )
        if edit.kind == "pen" and (not edit.points or len(edit.points) < 4):
            raise HTTPException(
                status_code=400, detail="pen selection needs at least 2 points"
            )
        if edit.kind != "rect":
            # mark a copy of the input; the marker is the prompt constraint
            image_url = _annotate_image(image_url, edit, w, h)
        prompt = build_edit_prompt(edit, w, h)

    params = {
        "width": req.width,
        "height": req.height,
        "aspect_ratio": req.aspect_ratio,
        "steps": req.steps,
        "cfg": req.cfg,
        "denoise": req.denoise,
        "seed": req.seed if req.seed is not None else -1,
        "settings": settings,
        "image_url": image_url or None,
        "visualization_id": req.visualization_id,
        "parent_revision_id": req.parent_revision_id,
        # stored for provenance + the worker's minor-version label logic
        "edit": req.edit.model_dump() if req.edit else None,
    }
    job_id = db.create_job(
        model=req.model or or_.DEFAULT_MODEL,
        prompt=prompt,
        params=json.dumps(params),
        revision_id=None,
    )
    # The user's api_key rides along in memory only (queue item), never in the
    # DB row — per-request keys are not persisted. The worker applies it to the
    # OpenRouter call and drops it afterwards.
    _worker_queue.put((job_id, key or ""))
    return {"job_id": job_id, "revision_id": None}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: int):
    job = db.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="job not found")
    params = _json(job["params"])
    return {
        "id": job["id"],
        "status": job["status"],
        "progress": None,
        "image_url": _image_url(job["image_path"]),
        "error": job["error"],
        "model": job["model"],
        "prompt": job["prompt"],
        "params": _public_params(params),
        "revision_id": job["revision_id"],
        "created_at": job["created_at"],
    }


# ---------------------------------------------------------------- projects


class ProjectCreate(BaseModel):
    name: str


@app.post("/api/projects")
def create_project(req: ProjectCreate):
    pid = db.create_project(req.name.strip() or "Untitled Project")
    row = db.get_project_summary(pid)
    assert row is not None  # created in the line above
    return dict(row)


class ProjectRename(BaseModel):
    name: str


@app.patch("/api/projects/{project_id}")
def rename_project(project_id: int, req: ProjectRename):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="name cannot be empty")
    if not db.update_project(project_id, name):
        raise HTTPException(status_code=404, detail="project not found")
    return {"ok": True, "id": project_id, "name": name}


@app.get("/api/projects")
def list_projects(include_archived: bool = False):
    rows = db.list_projects(include_archived=include_archived)
    return [dict(r) for r in rows]


class ArchiveRequest(BaseModel):
    archived: bool = True


@app.post("/api/projects/{project_id}/archive")
def archive_project(project_id: int, req: ArchiveRequest):
    if not db.set_project_archived(project_id, req.archived):
        raise HTTPException(status_code=404, detail="project not found")
    return {"ok": True, "id": project_id, "archived": req.archived}


@app.delete("/api/projects/{project_id}")
def delete_project(project_id: int):
    if not db.get_project(project_id):
        raise HTTPException(status_code=404, detail="project not found")
    image_rows = db.delete_project(project_id)
    for r in image_rows:
        Path(os.path.join(db.IMAGES_DIR, os.path.basename(r["image_path"]))).unlink(
            missing_ok=True
        )
    return {"ok": True}


@app.get("/api/projects/{project_id}")
def project_tree(project_id: int):
    project = db.get_project(project_id)
    if not project:
        raise HTTPException(status_code=404, detail="project not found")
    designs = []
    for d in db.list_designs(project_id):
        vizes = []
        for v in db.list_visualizations(d["id"]):
            revisions = []
            for r in db.list_revisions(v["id"]):
                revisions.append(
                    {
                        "id": r["id"],
                        "parent_revision_id": r["parent_revision_id"],
                        "label": r["label"],
                        "prompt": r["prompt"],
                        "model": r["model"],
                        "params": _public_params(_json(r["params"])),
                        "image_url": _image_url(r["image_path"]),
                        "created_at": r["created_at"],
                    }
                )
            vizes.append(
                {
                    "id": v["id"],
                    "name": v["name"],
                    "settings": _json(v["settings"]),
                    "current_revision_id": v["current_revision_id"],
                    "revisions": revisions,
                }
            )
        designs.append(
            {
                "id": d["id"],
                "name": d["name"],
                "image_url": _image_url(d["image_path"]),
                "created_at": d["created_at"],
                "archived": bool(d["archived"]),
                "visualizations": vizes,
            }
        )
    return {"project": dict(project), "designs": designs}


@app.post("/api/projects/{project_id}/designs")
async def upload_design(
    project_id: int,
    name: str = Form("reference"),
    file: UploadFile | None = File(default=None),
    x_openrouter_key: str | None = Header(default=None),  # unused; kept for symmetry
):
    if file is None:
        raise HTTPException(status_code=400, detail="file (multipart) required")
    data, ext = await _read_upload(file)
    path = _save_bytes(data, ext)
    did = db.create_design(project_id, name.strip() or "Reference", path)
    return {"id": did, "name": name, "image_url": _image_url(path)}


class DesignRename(BaseModel):
    name: str


@app.patch("/api/designs/{design_id}")
def rename_design(design_id: int, req: DesignRename):
    name = req.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="name cannot be empty")
    if not db.update_design(design_id, name):
        raise HTTPException(status_code=404, detail="design not found")
    return {"ok": True, "id": design_id, "name": name}


@app.post("/api/designs/{design_id}/archive")
def archive_design(design_id: int, req: ArchiveRequest):
    if not db.set_design_archived(design_id, req.archived):
        raise HTTPException(status_code=404, detail="design not found")
    return {"ok": True, "id": design_id, "archived": req.archived}


@app.delete("/api/designs/{design_id}")
def delete_design(design_id: int):
    design = db.get_design(design_id)
    if not design:
        raise HTTPException(status_code=404, detail="design not found")
    # Collect every image file owned by this design (its reference + all
    # revision renders) BEFORE the cascade delete, then unlink after commit.
    paths = {design["image_path"]}
    for v in db.list_visualizations(design_id):
        for r in db.list_revisions(v["id"]):
            paths.add(r["image_path"])
    db.delete_design(design_id)
    for p in paths:
        Path(os.path.join(db.IMAGES_DIR, os.path.basename(p))).unlink(missing_ok=True)
    return {"ok": True}


class VizCreate(BaseModel):
    design_id: int
    name: str = "Visualization"
    settings: dict | None = None


@app.post("/api/visualizations")
def create_visualization(req: VizCreate):
    design = db.get_design(req.design_id)
    if not design:
        raise HTTPException(status_code=404, detail="design not found")
    viz_id = db.create_visualization(
        req.design_id, req.name, json.dumps(req.settings or {})
    )
    return {"id": viz_id, "name": req.name}


@app.post("/api/revisions/{revision_id}/restore")
def restore_revision(revision_id: int):
    rev = db.get_revision(revision_id)
    if not rev:
        raise HTTPException(status_code=404, detail="revision not found")
    db.set_current_revision(rev["visualization_id"], revision_id)
    return {"ok": True, "current_revision_id": revision_id}


@app.delete("/api/revisions/{revision_id}")
def delete_revision(revision_id: int):
    rev = db.delete_revision(revision_id)
    if not rev:
        raise HTTPException(status_code=404, detail="revision not found")
    Path(os.path.join(db.IMAGES_DIR, os.path.basename(rev["image_path"]))).unlink(
        missing_ok=True
    )
    # Deleting the *current* revision would leave current_revision_id dangling:
    # the canvas blanks and the next render branches off a ghost id.
    viz = db.get_visualization(rev["visualization_id"])
    if viz and viz["current_revision_id"] == revision_id:
        last = db.last_revision(viz["id"])
        db.set_current_revision(viz["id"], last["id"] if last else None)
    return {"ok": True}


# ------------------------------------------------------------ job worker
# A single daemon thread consumes (job_id, api_key) items sequentially. The
# api_key travels in memory only — never written to the DB — and falls back to
# the env key inside or_.generate when empty.

_worker_queue: "queue.Queue[tuple[int, str]]" = queue.Queue()


def _geometry_lock(params: dict, image_bytes: bytes):
    """Apply the geometry lock when this pass is about atmosphere.

    Returns (image_bytes, info) or None to skip. Default is on whenever an
    environment preset / season / weather is set (the passes that drift),
    off otherwise (a pure material or lighting pass is *supposed* to change
    how the building looks). settings.geometry_lock overrides either way.
    """
    ref_url = params.get("image_url")
    if not ref_url:
        return None
    s = params.get("settings") or {}
    want = s.get("geometry_lock")
    if want is None:
        want = s.get("environment", "none") != "none" or bool(
            s.get("season") or s.get("weather")
        )
    if not want:
        return None
    try:
        raw_ref = base64.b64decode(ref_url.split(",", 1)[1])
        return geometry.protect_geometry(raw_ref, image_bytes)
    except Exception as e:  # noqa: BLE001 — a safety net must not fail the job
        return image_bytes, {"error": str(e)}


def _worker():
    while True:
        job_id, api_key = _worker_queue.get()
        try:
            job = db.get_job(job_id)
            if not job:
                continue
            db.set_job_running(job_id)
        except Exception as e:  # noqa: BLE001 — a bad row must not kill the worker
            # If the DB is down the job cannot be failed either; drop it.
            with contextlib.suppress(Exception):
                db.set_job_failed(job_id, str(e))
            continue
        try:
            params = _json(job["params"])
            settings = params.get("settings") or {}
            prompt = job["prompt"]
            ar = params.get("aspect_ratio") or ""
            if params.get("image_url"):
                # The reference is the source of truth: derive the ratio from
                # its actual dims and set the API param. (The client's ratio
                # is upload-time UI state — lost on reload, stale across
                # designs — so it only serves as a no-reference fallback.)
                w, h = _image_size(params["image_url"])
                ar = or_.closest_aspect_ratio(w, h)
                prompt += (
                    f"\nMatch the aspect ratio of the reference image ({w}x{h}px)."
                )
            image_bytes = or_.generate(
                model=job["model"],
                prompt=prompt,
                image_url=params.get("image_url"),
                api_key=api_key,
                seed=params.get("seed"),
                aspect_ratio=ar or None,
            )
            # Geometry lock: when the pass is about atmosphere/environment,
            # the model tends to re-synthesise walls and windows to justify
            # the new depth and light. Paste the reference building back so
            # the environment only survives where the building isn't.
            lock_info = _geometry_lock(params, image_bytes)
            if lock_info is not None:
                image_bytes, lock_info = lock_info
                params["geometry_lock"] = lock_info
            data = _resize(image_bytes, params.get("width"), params.get("height"))
            path = _save_bytes(data, "png")
            revision_id = None
            viz_id = params.get("visualization_id")
            # Never persist the base64 reference into the revision row: it is
            # multi-MB per revision and is served back on every project load.
            params.pop("image_url", None)
            if viz_id:
                # Full renders are majors (v1, v2, …). Edits — AI region edits
                # and manual tool edits — are minors of their parent:
                # v2 → v2.1 → v2.2 …
                rows = db.list_revisions(viz_id)
                last = db.last_revision(viz_id)
                parent = params.get("parent_revision_id") or (
                    last["id"] if last else None
                )
                label = (
                    _next_edit_label(viz_id, parent)
                    if params.get("edit")
                    else f"v{len(rows) + 1}"
                )
                revision_id = db.create_revision(
                    visualization_id=viz_id,
                    parent_revision_id=parent,
                    label=label,
                    prompt=job["prompt"],
                    negative_prompt=settings.get("negative_prompt", ""),
                    model=job["model"],
                    params=json.dumps(params),
                    image_path=path,
                )
                db.set_current_revision(viz_id, revision_id)
            db.set_job_done(job_id, path, revision_id)
        except Exception as e:  # noqa: BLE001 — surface any failure on the job
            db.set_job_failed(job_id, str(e))


db.recover_stale_jobs()  # in-memory queue is gone; zombie rows poll forever
threading.Thread(target=_worker, daemon=True, name="rendervous-worker").start()


# Desktop build (and `uvicorn` + `npm run build` locally): serve the built SPA
# from this process instead of nginx. Registered last so /api and /images match
# first; StaticFiles handles only what nothing else claimed.
_DIST = os.path.join(db.BASE_DIR, "dist")
if os.path.isdir(_DIST):
    app.mount("/", StaticFiles(directory=_DIST, html=True), name="spa")
