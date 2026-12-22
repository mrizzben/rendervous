import { useEffect, useMemo, useRef, useState } from "react";
import { Star } from "lucide-react";
import type { ModelInfo } from "../api";
import { renderCostLabel, modelName, saveKey, storedKey } from "../api";

const FAVOURITES_KEY = "rendervous_favourite_engines";

function loadFavourites(): string[] {
  try {
    const raw = localStorage.getItem(FAVOURITES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function saveFavourites(ids: string[]) {
  try {
    localStorage.setItem(FAVOURITES_KEY, JSON.stringify(ids));
  } catch {
    // storage unavailable — keep the in-memory favourite for this session
  }
}

const brandLogo = new URL(
  "../../assets/rendervous_logo.png",
  import.meta.url,
).href;

interface HeaderProps {
  models: ModelInfo[];
  modelId: string;
  onModelChange: (id: string) => void;
  serverKey: boolean;
  projectName: string | null;
  onKeyChange?: () => void;
  /** Bump to move keyboard focus into the key field (e.g. after a 401). */
  focusKeyRequest?: number;
}

export default function Header({
  models,
  modelId,
  onModelChange,
  serverKey,
  projectName,
  onKeyChange,
  focusKeyRequest,
}: HeaderProps) {
  const [apiKey, setApiKey] = useState(() => storedKey());
  const [savedKey, setSavedKey] = useState(() => storedKey());
  const [favourites, setFavourites] = useState<string[]>(loadFavourites);
  const [showKey, setShowKey] = useState(false);
  const [flash, setFlash] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  const sortedModels = useMemo(
    () =>
      [...models].sort((a, b) => {
        const af = favourites.includes(a.id);
        const bf = favourites.includes(b.id);
        if (af !== bf) return af ? -1 : 1;
        if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
        return a.id.localeCompare(b.id);
      }),
    [models, favourites],
  );
  const activeModel = models.find((m) => m.id === modelId) ?? null;
  const activeIsFavourite = favourites.includes(modelId);
  const toggleFavourite = () => {
    if (!activeModel) return;
    const next = activeIsFavourite
      ? favourites.filter((id) => id !== modelId)
      : [...favourites, modelId];
    setFavourites(next);
    saveFavourites(next);
    announce(
      `${modelName(activeModel)} ${activeIsFavourite ? "removed from" : "added to"} favourites.`,
    );
  };

  useEffect(() => {
    if (focusKeyRequest) inputRef.current?.focus();
  }, [focusKeyRequest]);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const announce = (text: string) => {
    setFlash(text);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(""), 2500);
  };

  const commit = (raw: string) => {
    const next = raw.trim();
    setApiKey(next);
    if (next === savedKey) return;
    saveKey(next);
    setSavedKey(next);
    onKeyChange?.();
    announce(next ? "Key saved — using your key in this browser." : "Key cleared.");
  };

  const clearKey = () => {
    saveKey("");
    setSavedKey("");
    setApiKey("");
    setShowKey(false);
    onKeyChange?.();
    announce("Key cleared.");
  };

  let status = "No key configured";
  if (savedKey) status = "Using your key (saved in this browser)";
  else if (serverKey) status = "Using server key";

  return (
    <header className="header">
      <div className="brand">
        <img
          className="brand-logo"
          src={brandLogo}
          alt="Rendervous — architectural visualization studio"
        />
      </div>
      <div
        className="header-context"
        title={projectName ? `Active project: ${projectName}` : "No active project"}
      >
        <span className="header-context-label">Project</span>
        <span className="header-project">{projectName ?? "None"}</span>
      </div>
      <div className="grow" />

      <div className="keybox">
        <div className="keybox-row">
          <label className="keybox-label" htmlFor="openrouter-key">
            Key
          </label>
          <input
            id="openrouter-key"
            ref={inputRef}
            type={showKey ? "text" : "password"}
            placeholder="OpenRouter API key"
            autoComplete="off"
            spellCheck={false}
            aria-describedby="keybox-status"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            onBlur={() => commit(apiKey)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            onPaste={(e) => {
              const el = e.currentTarget;
              // Let the paste land, then save immediately.
              window.setTimeout(() => commit(el.value), 0);
            }}
          />
          <button
            type="button"
            className="keybox-btn"
            onClick={() => setShowKey((s) => !s)}
            aria-label={showKey ? "Hide key" : "Show key"}
            aria-pressed={showKey}
            title={showKey ? "Hide key" : "Show key"}
          >
            {showKey ? "Hide" : "Show"}
          </button>
          {savedKey && (
            <button
              type="button"
              className="keybox-btn"
              onClick={clearKey}
              title="Clear the key saved in this browser"
            >
              Clear
            </button>
          )}
        </div>
        <div
          id="keybox-status"
          className={`keybox-status ${savedKey || serverKey ? "ok" : "warn"}`}
          role="status"
        >
          {flash || status}
        </div>
      </div>

      <div className="modelbox">
        <label className="modelbox-label" htmlFor="engine-select">
          Engine
        </label>
        <select
          id="engine-select"
          value={modelId}
          onChange={(e) => onModelChange(e.target.value)}
          title="OpenRouter image engine used for renders. Favourites are listed first; Recommended = best fidelity/cost."
        >
          {models.length === 0 && (
            <option value="">loading engines…</option>
          )}
          {sortedModels.map((m) => (
            <option key={m.id} value={m.id}>
              {favourites.includes(m.id) ? "★ " : ""}
              {modelName(m)} — {renderCostLabel(m)}
              {m.recommended ? " · Recommended" : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`model-fav ${activeIsFavourite ? "active" : ""}`}
          aria-label={
            activeIsFavourite
              ? `Remove ${activeModel ? modelName(activeModel) : "engine"} from favourites`
              : `Add ${activeModel ? modelName(activeModel) : "engine"} to favourites`
          }
          aria-pressed={activeIsFavourite}
          title={
            activeIsFavourite
              ? "Remove engine from favourites"
              : "Favourite this engine (saved in this browser)"
          }
          disabled={!activeModel}
          onClick={toggleFavourite}
        >
          <Star
            size={16}
            fill={activeIsFavourite ? "currentColor" : "none"}
            aria-hidden="true"
          />
        </button>
      </div>
    </header>
  );
}
