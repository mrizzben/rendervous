import { useEffect, useMemo, useReducer, useState } from "react";
import type {
  Design,
  EditSpec,
  ModelInfo,
  ProjectSummary,
  Revision,
  Settings,
  AspectRatio,
} from "./api";
import {
  ACCEPTED_LIST,
  MAX_UPLOAD_MB,
  createProject,
  createVisualization,
  deleteDesign,
  deleteProject,
  deleteRevision,
  generate,
  getHealth,
  getJob,
  getModels,
  getProject,
  hasUserKey,
  imageUrlToDataUrl,
  listProjects,
  measureImage,
  pollUntil,
  restoreRevision,
  renameDesign,
  renameProject,
  setDesignArchived,
  setProjectArchived,
  shortModel,
  saveEdit,
  uploadDesign,
} from "./api";
import CanvasStage from "./components/CanvasStage";
import CompareView from "./components/CompareView";
import Filmstrip from "./components/Filmstrip";
import Header from "./components/Header";
import LeftRail from "./components/LeftRail";
import Modal from "./components/Modal";
import VisualizePanel from "./components/VisualizePanel";
import EditPanel from "./components/EditPanel";
import { bakeEdit, DEFAULT_OPS, type EditOps } from "./lib/imageEdit";
import {
  DEFAULT_SETTINGS,
  loadPresets,
  loadSettingsDraft,
  savePresets,
  saveSettingsDraft,
  type Preset,
} from "./options";

const RECOMMENDED_ID = "google/gemini-3.1-flash-image";

const countLabel = (n: number, noun: string) =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

export default function App() {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelId, setModelId] = useState<string>(RECOMMENDED_ID);
  const [serverKey, setServerKey] = useState(false);
  const [banner, setBanner] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [uploadNotice, setUploadNotice] = useState("");
  const [uploading, setUploading] = useState(false);
  const [addedDesignId, setAddedDesignId] = useState<number | null>(null);
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(
    null,
  );
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [projectId, setProjectId] = useState<number | null>(null);
  const [designs, setDesigns] = useState<Design[]>([]);
  const [designId, setDesignId] = useState<number | null>(null);

  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [deleting, setDeleting] = useState<Set<number>>(new Set());
  const [compareIds, setCompareIds] = useState<number[]>([]);
  const [designRatio, setDesignRatio] = useState<AspectRatio | "auto" | null>(
    null,
  );
  const [stageTab, setStageTab] = useState<"render" | "edit">("render");
  const [editOps, setEditOps] = useState<EditOps>(DEFAULT_OPS);
  const [showOriginal, setShowOriginal] = useState(false);
  const [regionTool, setRegionTool] = useState(false); // AI region-select tool
  const [shapeTool, setShapeTool] = useState<"rect" | "lasso" | "pen" | "poly">("rect");
  // chips directly toggle the tool: click active chip again → tool off
  const setRegionShapeTool = (k: "rect" | "lasso" | "pen" | "poly") => {
    if (regionTool && shapeTool === k) setRegionTool(false);
    else {
      setShapeTool(k);
      setRegionTool(true);
    }
  };
  const [presets, setPresets] = useState<Preset[]>(() => loadPresets());

  const model = useMemo(
    () => models.find((m) => m.id === modelId) ?? null,
    [models, modelId],
  );

  const activeProject =
    projects.find((p) => p.id === projectId) ?? null;
  const activeDesign = designs.find((d) => d.id === designId) ?? null;
  const activeViz = activeDesign?.visualizations[0] ?? null;
  const revisions: Revision[] = activeViz?.revisions ?? [];
  const currentId = activeViz?.current_revision_id ?? null;
  const currentRev = revisions.find((r) => r.id === currentId) ?? null;

  useEffect(() => {
    const acceptModels = (next: ModelInfo[]) => {
      setModels(next);
      setModelId((current) =>
        next.some((model) => model.id === current)
          ? current
          : next[0]?.id ?? RECOMMENDED_ID,
      );
    };
    getHealth()
      .then((h) => setServerKey(!!h.key_configured))
      .catch(() => setServerKey(false));
    getModels()
      .then(acceptModels)
      .catch((e) => fail(e));
    const refreshModels = () => {
      getModels().then(acceptModels).catch(() => {});
    };
    const startupRefresh = window.setTimeout(refreshModels, 30_000);
    const dailyRefresh = window.setInterval(
      refreshModels,
      25 * 60 * 60 * 1000,
    );
    listProjects(true)
      .then(setProjects)
      .catch((e) => fail(e));
    return () => {
      window.clearTimeout(startupRefresh);
      window.clearInterval(dailyRefresh);
    };
  }, []);

  // keep a valid design selected after project/state changes
  useEffect(() => {
    if (designs.length > 0) {
      if (!designs.some((d) => d.id === designId)) setDesignId(designs[0].id);
    } else {
      setDesignId(null);
    }
  }, [designs, designId]);

  useEffect(() => {
    setCompareIds([]);
  }, [designId, projectId, designRatio]);

  // Per-design settings: a saved draft wins, then the visualization's own
  // settings, then defaults. Switching designs never carries old config over.
  useEffect(() => {
    if (designId == null) {
      setSettings(DEFAULT_SETTINGS);
      return;
    }
    const draft = loadSettingsDraft(designId);
    const base = draft ?? activeViz?.settings;
    setSettings({ ...DEFAULT_SETTINGS, ...(base ?? {}) });
    // Only design switches re-hydrate; activeViz arrives with the design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designId]);

  const applySettings = (next: Settings) => {
    setSettings(next);
    if (designId != null) saveSettingsDraft(designId, next);
  };

  // The Edit tab needs a render: reset to Render whenever the design/project
  // changes or the current render disappears (deletion, failed reload).
  useEffect(() => {
    setStageTab("render");
  }, [designId, projectId]);
  useEffect(() => {
    if (!currentRev) setStageTab("render");
  }, [currentRev]);

  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const t0 = Date.now();
    const iv = setInterval(
      () => setElapsed(Math.round((Date.now() - t0) / 1000)),
      1000,
    );
    return () => clearInterval(iv);
  }, [busy]);

  useEffect(() => {
    if (!uploadNotice) return;
    const t = window.setTimeout(() => setUploadNotice(""), 4000);
    return () => window.clearTimeout(t);
  }, [uploadNotice]);

  // one shared catch: show the error message in the banner
  const fail = (e: unknown) =>
    setBanner(e instanceof Error ? e.message : String(e));

  const loadProject = async (id: number) => {
    setProjectId(id);
    setDesignId(null);
    setUploadError("");
    try {
      const d = await getProject(id);
      setDesigns(d.designs);
    } catch (e) {
      fail(e);
    }
  };

  const reload = async () => {
    if (projectId == null) return;
    const d = await getProject(projectId);
    setDesigns(d.designs);
  };

  // Nothing is selected on a fresh launch (also after an app update), so the
  // project dropdown showed a name while no designs were loaded. Select the
  // newest project as soon as the list arrives, and recover if the selected
  // project disappears.
  useEffect(() => {
    if (projects.length === 0) {
      if (projectId != null) {
        setProjectId(null);
        setDesigns([]);
      }
      return;
    }
    if (projectId == null || !projects.some((p) => p.id === projectId)) {
      void loadProject(projects[0].id);
    }
    // loadProject only closes over setters; the list + selection drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, projectId]);

  const handleNewProject = async (name: string) => {
    try {
      const p = await createProject(name);
      setProjects((prev) => [...prev, p]);
      await loadProject(p.id);
    } catch (e) {
      fail(e);
    }
  };

  const handleUpload = async (file: File | null) => {
    if (!file || projectId == null || uploading) return;
    setBanner("");
    setUploadError("");
    setUploadNotice("");
    // Shared validation for the rail picker and stage drop/browse.
    if (!ACCEPTED_LIST.includes(file.type)) {
      setUploadError("Only JPEG, PNG or WebP images.");
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setUploadError(`Image is too large — the max file size is ${MAX_UPLOAD_MB} MB.`);
      return;
    }
    setUploading(true);
    try {
      const isFirst = designs.length === 0;
      const fileName = file.name.replace(/\.[^.]+$/, "").trim() || "Reference";
      const [d, dims] = await Promise.all([
        uploadDesign(projectId, isFirst ? "Reference" : fileName, file),
        measureImage(file).catch(() => null),
      ]);
      setDesignRatio(dims?.ratio ?? null);
      const fresh = await getProject(projectId);
      const dd = fresh.designs.find((x) => x.id === d.id);
      if (dd && dd.visualizations.length === 0) {
        await createVisualization(d.id, "Renders", DEFAULT_SETTINGS);
      }
      await reload();
      setDesignId(d.id);
      setAddedDesignId(d.id);
      setUploadNotice(`Added "${isFirst ? "Reference" : fileName}"`);
    } catch (e) {
      fail(e);
    } finally {
      setUploading(false);
    }
  };

  const runRender = async (parentOverride?: number) => {
    if (busy) return;
    if (!model) {
      setBanner("No render engine selected — pick one in the header.");
      return;
    }
    if (!activeDesign) {
      setBanner("Import a design first.");
      return;
    }
    setBanner("");
    setBusy(true);
    try {
      let viz = activeViz;
      if (!viz)
        viz = await createVisualization(activeDesign.id, "Renders", settings);
      const { job_id } = await generate({
        model: model.id,
        design_id: activeDesign.id,
        visualization_id: viz.id,
        parent_revision_id: parentOverride ?? currentId ?? undefined,
        settings,
        aspect_ratio: designRatio ?? "auto",
      });
      const out = await pollUntil(
        () => getJob(job_id),
        (j) => j.status === "done" || j.status === "failed",
        2000,
      );
      if (out.status === "failed") {
        setBanner(out.error || "Render failed.");
      }
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // Edit tab: region edit of the current render → new minor revision
  const runEdit = async (edit: EditSpec) => {
    if (busy || !model || !activeDesign || !activeViz || !currentRev?.image_url)
    return;
    setBanner("");
    setBusy(true);
    try {
      // the edit source is the CURRENT RENDER, fed back as the img2img input
      const image_url = await imageUrlToDataUrl(currentRev.image_url);
      const { job_id } = await generate({
        model: model.id,
        image_url,
        edit,
        design_id: activeDesign.id,
        visualization_id: activeViz.id,
        parent_revision_id: currentRev.id,
      });
      const out = await pollUntil(
        () => getJob(job_id),
        (j) => j.status === "done" || j.status === "failed",
        2000,
      );
      if (out.status === "failed") {
        setBanner(out.error || "Edit failed.");
      }
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const handleSetCurrent = async (id: number) => {
    if (id === currentId) return;
    try {
      await restoreRevision(id);
      await reload();
    } catch (e) {
      fail(e);
    }
  };

  const handleDelete = (id: number) => {
    const rev = revisions.find((r) => r.id === id);
    if (!rev) return;
    setConfirmRequest({
      title: `Delete ${rev.label}?`,
      body: "This render will be removed from the filmstrip permanently.",
      confirmLabel: "Delete render",
      onConfirm: async () => {
        setDeleting((prev) => new Set(prev).add(id));
        try {
          await deleteRevision(id);
          await reload();
        } catch (e) {
          fail(e);
        } finally {
          setDeleting((prev) => {
            const n = new Set(prev);
            n.delete(id);
            return n;
          });
        }
      },
    });
  };

  const runConfirm = async () => {
    if (!confirmRequest || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmRequest.onConfirm();
      setConfirmRequest(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  // Object counts for the confirmation modal: loaded designs/revisions are
  // exact for the active project; other projects use the summary counts.
  const projectCounts = (id: number) => {
    if (id === projectId) {
      return {
        designs: designs.length,
        renders: designs.reduce(
          (n, d) =>
            n + d.visualizations.reduce((m, v) => m + v.revisions.length, 0),
          0,
        ),
        rendersLabel: "render",
      };
    }
    const p = projects.find((x) => x.id === id);
    return {
      designs: p?.design_count ?? 0,
      renders: p?.visualization_count ?? 0,
      rendersLabel: "visualization",
    };
  };

  // ---- project & design archive/delete -----------------------------------

  const handleRenameProject = async (id: number, name: string) => {
    try {
      await renameProject(id, name);
      setProjects((prev) =>
        prev.map((x) => (x.id === id ? { ...x, name } : x)),
      );
    } catch (e) {
      fail(e);
    }
  };

  const handleArchiveProject = (id: number) => {
    const p = projects.find((x) => x.id === id);
    if (!p) return;
    const apply = async (archiving: boolean) => {
      try {
        await setProjectArchived(id, archiving);
        setProjects(await listProjects(true));
        if (projectId === id && archiving) {
          setProjectId(null);
          setDesigns([]);
        }
      } catch (e) {
        fail(e);
      }
    };
    if (p.archived) {
      void apply(false);
      return;
    }
    const counts = projectCounts(id);
    setConfirmRequest({
      title: `Archive "${p.name}"?`,
      body: `Hide it from the project list until restored. It holds ${countLabel(counts.designs, "design")} and ${countLabel(counts.renders, counts.rendersLabel)}.`,
      confirmLabel: "Archive project",
      onConfirm: () => apply(true),
    });
  };

  const handleDeleteProject = (id: number) => {
    const p = projects.find((x) => x.id === id);
    if (!p) return;
    const counts = projectCounts(id);
    setConfirmRequest({
      title: `Delete "${p.name}"?`,
      body: `This permanently deletes ${countLabel(counts.designs, "design")} and ${countLabel(counts.renders, counts.rendersLabel)}. This cannot be undone.`,
      confirmLabel: "Delete project",
      onConfirm: async () => {
        try {
          await deleteProject(id);
          setProjects((prev) => prev.filter((x) => x.id !== id));
          if (projectId === id) {
            setProjectId(null);
            setDesigns([]);
          }
        } catch (e) {
          fail(e);
        }
      },
    });
  };

  const handleArchiveDesign = async (id: number, archived: boolean) => {
    try {
      await setDesignArchived(id, archived);
      await reload();
    } catch (e) {
      fail(e);
    }
  };

  const handleRenameDesign = async (id: number, name: string) => {
    try {
      await renameDesign(id, name);
      await reload();
    } catch (e) {
      fail(e);
    }
  };

  const handleDeleteDesign = async (id: number) => {
    const d = designs.find((x) => x.id === id);
    if (!d) return;
    const renders = d.visualizations.reduce(
      (n, v) => n + v.revisions.length,
      0,
    );
    setConfirmRequest({
      title: `Delete design "${d.name}"?`,
      body: `This permanently deletes the design and ${countLabel(renders, "render")}. This cannot be undone.`,
      confirmLabel: "Delete design",
      onConfirm: async () => {
        try {
          await deleteDesign(id);
          await reload();
        } catch (e) {
          fail(e);
        }
      },
    });
  };

  // ---- user presets (model + visualization config + additional prompt) -----

  const handleSavePreset = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const preset: Preset = { name: trimmed, modelId, settings };
    const next = presets.some((p) => p.name === trimmed)
      ? presets.map((p) => (p.name === trimmed ? preset : p))
      : [...presets, preset];
    savePresets(next);
    setPresets(next);
  };

  const handleApplyPreset = (p: Preset) => {
    applySettings({ ...DEFAULT_SETTINGS, ...p.settings });
    if (models.some((m) => m.id === p.modelId)) setModelId(p.modelId);
  };

  const handleDeletePreset = (name: string) => {
    const next = presets.filter((p) => p.name !== name);
    savePresets(next);
    setPresets(next);
  };

  const toggleCompare = (id: number) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const pair = (): [Revision, Revision] | null => {
    if (compareIds.length !== 2) return null;
    const a = revisions.find((r) => r.id === compareIds[0]);
    const b = revisions.find((r) => r.id === compareIds[1]);
    return a && b ? [a, b] : null;
  };
  const compare = pair();

  // Edit tab: reset the tool state when the source revision changes
  useEffect(() => {
    setEditOps(DEFAULT_OPS);
    setShowOriginal(false);
  }, [currentRev?.id]);

  // Geometry ops transform the preview; region selections only work on the
  // unrotated render, so turn the AI region tool off when geometry is edited.
  useEffect(() => {
    if (
      editOps.rotate !== 0 ||
      editOps.flipH ||
      editOps.flipV ||
      editOps.straighten !== 0
    )
      setRegionTool(false);
  }, [editOps]);

  // Edit tab: model-free tools bake client-side, server stores the result
  const handleApplyEdit = async () => {
    if (busy || !activeViz || !currentRev?.image_url) return;
    setBusy(true);
    try {
      const blob = await bakeEdit(currentRev.image_url, editOps);
      await saveEdit(activeViz.id, currentRev.id, blob, editOps);
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // Edit is only available while the active design has a render to edit; on
  // every other state the Visualize pane (with the Render CTA) stays visible.
  const editTab = stageTab === "edit" && !!currentRev;

  // re-render the app (so shownBanner re-evaluates) whenever the header key changes
  const [, bumpKeyTick] = useReducer((x: number) => x + 1, 0);
  const shownBanner =
    banner ||
    (!hasUserKey() && !serverKey
      ? "No API key configured — paste yours in the header or set OPENROUTER_API_KEY on the server."
      : "");

  // The last render's settings (revisions carry them in params; local edits
  // and AI retouches do not, so walk back to the newest full render).
  const lastRenderSettings = (() => {
    for (let i = revisions.length - 1; i >= 0; i--) {
      const s = revisions[i].params?.settings;
      if (s && Object.keys(s).length > 0) return s;
    }
    if (activeViz?.settings && Object.keys(activeViz.settings).length > 0)
      return activeViz.settings;
    return null;
  })();
  const normalizeSettings = (s: Settings) =>
    JSON.stringify({ ...DEFAULT_SETTINGS, ...s });
  const settingsChangedSinceRender =
    !!currentRev &&
    normalizeSettings(settings) !==
      normalizeSettings(lastRenderSettings ?? DEFAULT_SETTINGS);

  return (
    <div className="studio">
      <div className="narrow-notice" role="note">
        Desktop studio — widen your window to 1024px or scroll sideways.
      </div>
      <Header
        models={models}
        modelId={modelId}
        onModelChange={setModelId}
        serverKey={serverKey}
        projectName={activeProject?.name ?? null}
        onKeyChange={bumpKeyTick}
      />

      {shownBanner && <div className="banner-error">{shownBanner}</div>}

      <div className="studio-body">
        <LeftRail
          projects={projects}
          projectId={projectId}
          designs={designs}
          designId={designId}
          onProject={loadProject}
          onDesign={setDesignId}
          onNewProject={handleNewProject}
          onRenameProject={handleRenameProject}
          onUpload={handleUpload}
          uploadError={uploadError}
          uploading={uploading}
          uploadNotice={uploadNotice}
          addedDesignId={addedDesignId}
          onArchiveProject={handleArchiveProject}
          onDeleteProject={handleDeleteProject}
          onArchiveDesign={handleArchiveDesign}
          onDeleteDesign={handleDeleteDesign}
          onRenameDesign={handleRenameDesign}
        />

        <div className="stage-col">
          <div className="stage-area">
          <CanvasStage
            projectId={projectId}
            projectName={
              projects.find((p) => p.id === projectId)?.name ?? null
            }
            referenceUrl={activeDesign?.image_url ?? null}
            referenceName={activeDesign?.name ?? null}
            renderUrl={currentRev?.image_url ?? null}
            renderLabel={
              currentRev
                ? `${currentRev.label} · ${shortModel(currentRev.model ?? "unknown engine")}`
                : null
            }
            tab={editTab ? "edit" : "render"}
            onTab={setStageTab}
            busy={busy}
            editOps={editOps}
            showOriginal={showOriginal}
            regionTool={regionTool}
            shapeTool={shapeTool}
            onEditApply={runEdit}
            onUpload={handleUpload}
            uploadError={uploadError}
            uploading={uploading}
            onCreateProject={(name) => {
              void handleNewProject(name);
            }}
          />
          </div>
          <Filmstrip
            revisions={revisions}
            currentId={currentId}
            compare={compareIds}
            deleting={deleting}
            vizSettings={activeViz?.settings ?? null}
            onSetCurrent={handleSetCurrent}
            onBranch={(id) => runRender(id)}
            onCompare={toggleCompare}
            onDelete={handleDelete}
            onReuseSettings={(s) =>
              setSettings({ ...DEFAULT_SETTINGS, ...s })
            }
          />
        </div>

        <div className={editTab ? "pane-hidden" : "right-pane"}>
          <VisualizePanel
            key={designId ?? "none"}
            settings={settings}
            onChange={applySettings}
            busy={busy}
            disabled={!activeDesign}
            engineName={model ? shortModel(model.id) : "…"}
            onRender={() => runRender()}
            elapsed={elapsed}
            changedSinceRender={settingsChangedSinceRender}
            presets={presets}
            onSavePreset={handleSavePreset}
            onApplyPreset={handleApplyPreset}
            onDeletePreset={handleDeletePreset}
          />
        </div>
        <div className={editTab ? "right-pane" : "pane-hidden"}>
          <EditPanel
            ops={editOps}
            showOriginal={showOriginal}
            disabled={!currentRev}
            busy={busy}
            regionTool={regionTool}
            shapeTool={shapeTool}
            onChange={(patch) => setEditOps({ ...editOps, ...patch })}
            onReset={() => setEditOps(DEFAULT_OPS)}
            onHoldOriginal={setShowOriginal}
            onShapeTool={setRegionShapeTool}
            onApply={handleApplyEdit}
          />
        </div>
      </div>

      {compare && (
        <Modal
          onClose={() => setCompareIds([])}
          ariaLabel={`Compare ${compare[0].label} and ${compare[1].label}`}
        >
          <div className="cmp-head">
            <span>
              {compare[0].label} vs {compare[1].label}
            </span>
            <span className="dim">
              current:{" "}
              {compare.find((c) => c.id === currentId)?.label ?? "none"}
            </span>
          </div>
          <CompareView a={compare[0]} b={compare[1]} currentId={currentId} />
        </Modal>
      )}

      {confirmRequest && (
        <Modal
          onClose={() => {
            if (!confirmBusy) setConfirmRequest(null);
          }}
        >
          <div className="confirm-dialog">
            <h3>{confirmRequest.title}</h3>
            <p className="dim">{confirmRequest.body}</p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn-edit-cancel"
                disabled={confirmBusy}
                onClick={() => setConfirmRequest(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-modal-danger"
                disabled={confirmBusy}
                onClick={runConfirm}
              >
                {confirmBusy ? "Working…" : confirmRequest.confirmLabel}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
