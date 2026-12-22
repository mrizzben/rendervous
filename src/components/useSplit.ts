import { useRef, useState } from "react";

/**
 * Split-compare slider shared by CanvasStage and CompareView.
 * Writes the pointer position as the CSS custom property `--p` (0-100%),
 * which the stylesheet uses to position the top image's clip and divider.
 */
export default function useSplit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [pct, setPct] = useState(50);
  const apply = (value: number) => {
    const clamped = Math.min(100, Math.max(0, value));
    ref.current?.style.setProperty("--p", `${clamped}%`);
    setPct(clamped);
  };
  const set = (clientX: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width === 0) return;
    apply(((clientX - r.left) / r.width) * 100);
  };
  const setPercent = (value: number) => apply(value);
  return { ref, set, pct, setPercent };
}
