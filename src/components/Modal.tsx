import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { XIcon } from "../icons";

interface ModalProps {
  onClose: () => void;
  children: ReactNode;
  ariaLabel?: string;
  initialFocus?: "dialog" | "cancel";
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({
  onClose,
  children,
  ariaLabel = "Dialog",
  initialFocus = "dialog",
}: ModalProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const box = boxRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const focusables = () =>
      Array.from(box?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (initialFocus === "cancel") {
      const cancel = box?.querySelector<HTMLElement>(
        ".btn-edit-cancel, .btn-confirm-cancel",
      );
      (cancel ?? box)?.focus();
    } else {
      box?.focus();
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const els = focusables();
      if (els.length === 0) {
        e.preventDefault();
        box?.focus();
        return;
      }
      const first = els[0];
      const last = els[els.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !box?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !box?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, []);

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.button === 0) onClose();
      }}
    >
      <div
        className="modal-box"
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="modal-close"
          onClick={onClose}
          aria-label="Close"
        >
          <XIcon size={16} />
        </button>
        {children}
      </div>
    </div>
  );
}
