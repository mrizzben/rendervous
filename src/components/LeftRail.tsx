import { useEffect, useMemo, useRef, useState } from "react";
import type { Design, ProjectSummary } from "../api";
import { ACCEPTED_TYPES, designDisplayName, fmtDate, fmtDay } from "../api";
import {
  ArchiveIcon,
  ChevronDownIcon,
  DotsIcon,
  PencilIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from "../icons";

interface LeftRailProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  projects: ProjectSummary[];
  projectId: number | null;
  designs: Design[];
  designId: number | null;
  onProject: (id: number) => void;
  onDesign: (id: number) => void;
  onNewProject: (name: string) => void;
  onRenameProject: (id: number, name: string) => void;
  onUpload: (file: File | null) => void;
  uploadError: string;
  uploading: boolean;
  uploadNotice: string;
  addedDesignId: number | null;
  onArchiveProject: (id: number) => void;
  onDeleteProject: (id: number) => void;
  onArchiveDesign: (id: number, archived: boolean) => void;
  onDeleteDesign: (id: number) => void;
  onRenameDesign: (id: number, name: string) => void;
}

export default function LeftRail({
  collapsed,
  onToggleCollapsed,
  projects,
  projectId,
  designs,
  designId,
  onProject,
  onDesign,
  onNewProject,
  onRenameProject,
  onUpload,
  uploadError,
  uploading,
  uploadNotice,
  addedDesignId,
  onArchiveProject,
  onDeleteProject,
  onArchiveDesign,
  onDeleteDesign,
  onRenameDesign,
}: LeftRailProps) {
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renamingDesignId, setRenamingDesignId] = useState<number | null>(
    null,
  );
  const [designRenameValue, setDesignRenameValue] = useState("");
  const renameCancelled = useRef(false);
  const [projOpen, setProjOpen] = useState(false);
  const [projQuery, setProjQuery] = useState("");
  const [projActive, setProjActive] = useState(0);
  const [showArchivedProjects, setShowArchivedProjects] = useState(false);
  const projMenuRef = useRef<HTMLDivElement>(null);
  const projSearchRef = useRef<HTMLInputElement>(null);
  const renameProjRef = useRef<HTMLInputElement>(null);
  const designRenameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef<number | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const menuRoot = menuRef.current?.querySelector(".proj-actions-menu");
    menuRoot?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const closeOnOutside = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const closeOnEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [menuOpen]);

  useEffect(() => {
    setProjActive(0);
  }, [projOpen, projQuery, showArchivedProjects]);

  useEffect(() => {
    if (projOpen) projSearchRef.current?.focus();
  }, [projOpen]);

  useEffect(() => {
    if (renaming) {
      renameProjRef.current?.focus();
      renameProjRef.current?.select();
    }
  }, [renaming]);

  useEffect(() => {
    if (renamingDesignId != null) {
      designRenameRef.current?.focus();
      designRenameRef.current?.select();
    }
  }, [renamingDesignId]);

  useEffect(() => {
    if (!projOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        projMenuRef.current &&
        !projMenuRef.current.contains(e.target as Node)
      )
        setProjOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProjOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [projOpen]);

  // After an import, bring the new design row into view and focus it once.
  useEffect(() => {
    if (addedDesignId == null || focusedRef.current === addedDesignId) return;
    const row = listRef.current?.querySelector<HTMLElement>(
      `[data-design-id="${addedDesignId}"]`,
    );
    if (!row) return;
    focusedRef.current = addedDesignId;
    row.scrollIntoView({ block: "nearest" });
    row.focus();
  }, [addedDesignId, designs]);

  const activeProject = projects.find((p) => p.id === projectId) ?? null;

  // Duplicate project names get a stable numeric suffix ("Untitled Project 2").
  const projectLabel = useMemo(() => {
    const seen = new Map<string, number>();
    const out = new Map<number, string>();
    for (const p of projects) {
      const n = (seen.get(p.name) ?? 0) + 1;
      seen.set(p.name, n);
      out.set(p.id, n === 1 ? p.name : `${p.name} ${n}`);
    }
    return out;
  }, [projects]);

  const visibleProjects = useMemo(() => {
    const q = projQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (p.archived && !showArchivedProjects) return false;
      const label = projectLabel.get(p.id) ?? p.name;
      return !q || label.toLowerCase().includes(q);
    });
  }, [projects, projectLabel, projQuery, showArchivedProjects]);

  useEffect(() => {
    if (!projOpen) return;
    const list = projMenuRef.current?.querySelector(".proj-list");
    const option = list?.querySelectorAll<HTMLElement>(".proj-item")[projActive];
    option?.scrollIntoView({ block: "nearest" });
  }, [projActive, projOpen, visibleProjects.length]);

  const hasArchivedProjects = projects.some((p) => p.archived);
  const activeProjectLabel = activeProject
    ? projectLabel.get(activeProject.id) ?? activeProject.name
    : null;
  const commitRename = () => {
    if (
      renaming &&
      renameValue.trim() &&
      renameValue.trim() !== activeProject?.name
    ) {
      onRenameProject(projectId!, renameValue.trim());
    }
    setRenaming(false);
  };
  const startDesignRename = (d: Design) => {
    renameCancelled.current = false;
    setRenamingDesignId(d.id);
    setDesignRenameValue(d.name);
  };
  const commitDesignRename = () => {
    if (renameCancelled.current) {
      renameCancelled.current = false;
      return;
    }
    const id = renamingDesignId;
    const name = designRenameValue.trim();
    const d = designs.find((x) => x.id === id);
    if (id != null && name && name !== d?.name) onRenameDesign(id, name);
    setRenamingDesignId(null);
  };
  const shownDesigns = showArchived
    ? designs
    : designs.filter((d) => !d.archived);
  const hasArchived = designs.some((d) => d.archived);
  const activeProjIndex = Math.min(
    projActive,
    Math.max(0, visibleProjects.length - 1),
  );
  const activeOption = visibleProjects[activeProjIndex];
  const activeOptionId = activeOption
    ? `proj-opt-${activeOption.id}`
    : undefined;
  const pickProject = (id: number) => {
    onProject(id);
    setProjOpen(false);
    setProjQuery("");
  };
  let importTitle = "Import a 3D viewport render / clay model image";
  if (uploading) importTitle = "Importing your design…";
  else if (projectId == null) importTitle = "Create a project first";
  let emptyMessage = "No designs in this project yet.";
  if (projectId == null) emptyMessage = "No project selected yet.";
  else if (hasArchived) emptyMessage = "No active designs — show archived to restore.";

  if (collapsed) {
    return (
      <aside className="rail rail-collapsed">
        <button
          type="button"
          className="rail-reopen"
          aria-label="Show project rail"
          title="Show project rail"
          onClick={onToggleCollapsed}
        >
          ›
        </button>
      </aside>
    );
  }

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-topline">
          <div className="rail-title">Project</div>
          <button
            type="button"
            className="rail-collapse-btn"
            aria-label="Collapse project rail"
            title="Collapse project rail"
            onClick={onToggleCollapsed}
          >
            ‹
          </button>
        </div>
        <div className="project-row">
          <div className="proj-menu-wrap" ref={projMenuRef}>
            <button
              type="button"
              className={`proj-trigger ${projOpen ? "open" : ""}`}
              aria-haspopup="listbox"
              aria-expanded={projOpen}
              title={
                activeProject
                  ? `Active project: ${activeProjectLabel}`
                  : "No project selected"
              }
              onClick={() => {
                setProjQuery("");
                setProjOpen((v) => !v);
              }}
            >
              <span className="proj-trigger-name">
                {activeProject ? activeProjectLabel : "No project"}
                {activeProject?.archived ? " · archived" : ""}
              </span>
              <ChevronDownIcon size={14} className="proj-caret" />
            </button>
            {projOpen && (
              <div className="proj-menu" role="presentation">
                <input
                  ref={projSearchRef}
                  className="inp proj-search"
                  placeholder="Search projects…"
                  aria-label="Search projects"
                  role="combobox"
                  aria-expanded={projOpen}
                  aria-controls="proj-listbox"
                  aria-autocomplete="list"
                  aria-activedescendant={activeOptionId}
                  autoComplete="off"
                  value={projQuery}
                  onKeyDown={(e) => {
                    const n = visibleProjects.length;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setProjActive((i) => (n ? Math.min(n - 1, i + 1) : 0));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setProjActive((i) => Math.max(0, i - 1));
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      setProjActive(0);
                    } else if (e.key === "End") {
                      e.preventDefault();
                      setProjActive(Math.max(0, n - 1));
                    } else if (e.key === "Enter") {
                      const p = visibleProjects[activeProjIndex];
                      if (p) {
                        e.preventDefault();
                        pickProject(p.id);
                      }
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setProjOpen(false);
                    }
                  }}
                  onChange={(e) => setProjQuery(e.target.value)}
                />
                <div
                  className="proj-list"
                  id="proj-listbox"
                  role="listbox"
                  aria-label="Projects"
                >
                  {visibleProjects.length === 0 && (
                    <div className="proj-none">
                      {projects.length === 0
                        ? "No projects yet."
                        : "No projects match."}
                    </div>
                  )}
                  {visibleProjects.map((p, idx) => {
                    const label = projectLabel.get(p.id) ?? p.name;
                    const renders = p.render_count ?? p.visualization_count;
                    return (
                      <button
                        key={p.id}
                        id={`proj-opt-${p.id}`}
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={p.id === projectId}
                        className={`proj-item ${
                          p.id === projectId ? "active" : ""
                        } ${idx === activeProjIndex ? "highlighted" : ""}`}
                        onMouseEnter={() => setProjActive(idx)}
                        onClick={() => pickProject(p.id)}
                      >
                        <span className="proj-item-name">
                          <span className="proj-item-title" title={p.name}>
                            {label}
                          </span>
                          {p.archived && (
                            <span className="proj-archived">archived</span>
                          )}
                        </span>
                        <span className="proj-item-meta">
                          {p.design_count} design
                          {p.design_count === 1 ? "" : "s"} / {renders} render
                          {renders === 1 ? "" : "s"}
                        </span>
                        <span className="proj-item-date">
                          Created {fmtDay(p.created_at)}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {hasArchivedProjects && (
                  <label className="rail-archived-toggle proj-archived-toggle">
                    <input
                      type="checkbox"
                      checked={showArchivedProjects}
                      onChange={(e) =>
                        setShowArchivedProjects(e.target.checked)
                      }
                    />
                    show archived projects
                  </label>
                )}
              </div>
            )}
          </div>
          {activeProject && (
            <div className="proj-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="rail-mini icon-only proj-more"
                aria-label="Project actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                title="Project actions"
                onClick={() => setMenuOpen((open) => !open)}
              >
                <DotsIcon size={15} />
              </button>
              {menuOpen && (
                <div
                  className="proj-menu proj-actions-menu"
                  role="menu"
                  aria-label="Project actions"
                  onKeyDown={(e) => {
                    const items = Array.from(
                      e.currentTarget.querySelectorAll<HTMLElement>(
                        '[role="menuitem"]',
                      ),
                    );
                    const idx = items.indexOf(
                      document.activeElement as HTMLElement,
                    );
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      items[(idx + 1) % items.length]?.focus();
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      items[(idx - 1 + items.length) % items.length]?.focus();
                    } else if (e.key === "Home") {
                      e.preventDefault();
                      items[0]?.focus();
                    } else if (e.key === "End") {
                      e.preventDefault();
                      items[items.length - 1]?.focus();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setMenuOpen(false);
                    }
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setRenameValue(activeProject.name);
                      setRenaming(true);
                    }}
                  >
                    <PencilIcon size={13} />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    title={
                      activeProject.archived
                        ? "Restore this project to the active list"
                        : "Archive this project (hidden, not deleted)"
                    }
                    onClick={() => {
                      setMenuOpen(false);
                      onArchiveProject(projectId!);
                    }}
                  >
                    {activeProject.archived ? (
                      <RestoreIcon size={13} />
                    ) : (
                      <ArchiveIcon size={13} />
                    )}
                    <span>{activeProject.archived ? "Restore" : "Archive"}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="danger"
                    title="Delete this project, its designs and revisions permanently"
                    onClick={() => {
                      setMenuOpen(false);
                      onDeleteProject(projectId!);
                    }}
                  >
                    <TrashIcon size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {renaming ? (
          <input
            ref={renameProjRef}
            className="inp new-proj"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") setRenaming(false);
            }}
            onBlur={commitRename}
          />
        ) : (
          <div className="new-proj-row">
            <input
              className="inp new-proj"
              placeholder="new project…"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newName.trim()) {
                  onNewProject(newName.trim());
                  setNewName("");
                }
              }}
            />
            <button
              type="button"
              className="btn new-proj-add"
              disabled={!newName.trim()}
              title="Create project"
              aria-label="Create project"
              onClick={() => {
                if (!newName.trim()) return;
                onNewProject(newName.trim());
                setNewName("");
              }}
            >
              <PlusIcon size={14} />
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn-import"
        disabled={projectId == null || uploading}
        onClick={() => fileRef.current?.click()}
        title={importTitle}
      >
        {uploading ? (
          <>
            <span className="spinner" />
            <span>Importing…</span>
          </>
        ) : (
          <>
            <PlusIcon size={15} />
            <span>Import design</span>
          </>
        )}
      </button>
      {uploadError && <div className="rail-err">{uploadError}</div>}
      {uploadNotice && (
        <div className="rail-notice" role="status">
          {uploadNotice}
        </div>
      )}

      <div className="rail-list" ref={listRef}>
        {shownDesigns.length === 0 && (
          <div className="rail-empty">{emptyMessage}</div>
        )}
        {shownDesigns.map((d) => {
          const revisions = d.visualizations.reduce(
            (sum, v) => sum + v.revisions.length,
            0,
          );
          const displayName = designDisplayName(d.name);
          return (
          <div
            key={d.id}
            data-design-id={d.id}
            className={`view-item ${d.id === designId ? "active" : ""} ${
              d.archived ? "archived-design" : ""
            } ${renamingDesignId === d.id ? "renaming" : ""}`}
          >
            {renamingDesignId === d.id ? (
              <div className="view-select">
                <div className="view-thumb">
                  {d.image_url ? (
                    <img src={d.image_url} alt={d.name} />
                  ) : (
                    <span className="noimg">—</span>
                  )}
                </div>
                <div className="view-info">
                  <input
                    ref={designRenameRef}
                    className="inp view-rename"
                    value={designRenameValue}
                    aria-label="Rename design"
                    onChange={(e) => setDesignRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        renameCancelled.current = true;
                        setRenamingDesignId(null);
                      }
                    }}
                    onBlur={commitDesignRename}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="view-select"
                aria-current={d.id === designId ? "true" : undefined}
                aria-label={`${displayName} · ${revisions} revision${revisions === 1 ? "" : "s"}`}
                onClick={() => onDesign(d.id)}
                title={d.name}
              >
                <div className="view-thumb">
                  {d.image_url ? (
                    <img src={d.image_url} alt="" aria-hidden="true" />
                  ) : (
                    <span className="noimg">—</span>
                  )}
                </div>
                <div className="view-info">
                  <strong title={d.name}>{displayName}</strong>
                  <small title={fmtDate(d.created_at)}>
                    {revisions} revision{revisions === 1 ? "" : "s"} ·{" "}
                    {fmtDay(d.created_at)}
                  </small>
                </div>
              </button>
            )}
            <div className="view-actions">
              <button
                type="button"
                className="rail-mini icon-only"
                aria-label="Rename this design"
                title="Rename this design"
                onClick={() => {
                  startDesignRename(d);
                }}
              >
                <PencilIcon size={13} />
              </button>
              <button
                type="button"
                className="rail-mini icon-only"
                aria-label={
                  d.archived ? "Restore this design" : "Archive this design"
                }
                title={
                  d.archived
                    ? "Restore this design"
                    : "Archive this design (hidden, not deleted)"
                }
                onClick={() => {
                  onArchiveDesign(d.id, d.archived ? false : true);
                }}
              >
                {d.archived ? (
                  <RestoreIcon size={13} />
                ) : (
                  <ArchiveIcon size={13} />
                )}
              </button>
              <button
                type="button"
                className="rail-mini icon-only danger"
                aria-label="Delete this design and its revisions permanently"
                title="Delete this design and its revisions permanently"
                onClick={() => {
                  onDeleteDesign(d.id);
                }}
              >
                <TrashIcon size={13} />
              </button>
            </div>
          </div>
          );
        })}
      </div>

      {hasArchived && (
        <label className="rail-archived-toggle">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          show archived
        </label>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED_TYPES}
        disabled={uploading}
        style={{ display: "none" }}
        onChange={(e) => {
          onUpload(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
    </aside>
  );
}
