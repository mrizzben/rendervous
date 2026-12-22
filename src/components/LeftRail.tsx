import { useEffect, useRef, useState } from "react";
import type { Design, ProjectSummary } from "../api";
import { ACCEPTED_TYPES } from "../api";
import {
  ArchiveIcon,
  DotsIcon,
  PencilIcon,
  PlusIcon,
  RestoreIcon,
  TrashIcon,
} from "../icons";

interface LeftRailProps {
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
}

export default function LeftRail({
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
}: LeftRailProps) {
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef<number | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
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
  const shownDesigns = showArchived
    ? designs
    : designs.filter((d) => !d.archived);
  const hasArchived = designs.some((d) => d.archived);

  return (
    <aside className="rail">
      <div className="rail-head">
        <div className="rail-title">Project</div>
        <div className="project-row">
          <select
            className="sel project-sel"
            value={projectId ?? ""}
            onChange={(e) => onProject(Number(e.target.value))}
          >
            {projects.length === 0 && <option value="">—</option>}
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.archived ? " · archived" : ""}
              </option>
            ))}
          </select>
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
                <div className="proj-menu" role="menu">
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
                    title="Delete this project, its designs and renders permanently"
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
            className="inp new-proj"
            value={renameValue}
            autoFocus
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
        className="btn-import"
        disabled={projectId == null || uploading}
        onClick={() => fileRef.current?.click()}
        title={
          uploading
            ? "Importing your design…"
            : projectId == null
              ? "Create a project first"
              : "Import a 3D viewport render / clay model image"
        }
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
          <div className="rail-empty">
            {projectId == null
              ? "No project selected yet."
              : hasArchived
                ? "No active designs — show archived to restore."
                : "No designs in this project yet."}
          </div>
        )}
        {shownDesigns.map((d) => (
          <div
            key={d.id}
            data-design-id={d.id}
            className={`view-item ${d.id === designId ? "active" : ""} ${
              d.archived ? "archived-design" : ""
            }`}
            role="button"
            tabIndex={0}
            onClick={() => onDesign(d.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") onDesign(d.id);
            }}
          >
            <div className="view-thumb">
              {d.image_url ? (
                <img src={d.image_url} alt={d.name} />
              ) : (
                <span className="noimg">—</span>
              )}
            </div>
            <div className="view-info">
              <strong>{d.name}</strong>
              <small>
                {d.visualizations[0]?.revisions.length ?? 0} render
                {d.visualizations[0]?.revisions.length === 1 ? "" : "s"}
              </small>
            </div>
            <div className="view-actions">
              <button
                className="rail-mini icon-only"
                aria-label={
                  d.archived ? "Restore this design" : "Archive this design"
                }
                title={
                  d.archived
                    ? "Restore this design"
                    : "Archive this design (hidden, not deleted)"
                }
                onClick={(e) => {
                  e.stopPropagation();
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
                className="rail-mini icon-only danger"
                aria-label="Delete this design and its renders permanently"
                title="Delete this design and its renders permanently"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteDesign(d.id);
                }}
              >
                <TrashIcon size={13} />
              </button>
            </div>
          </div>
        ))}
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
