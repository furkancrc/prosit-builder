"use client";

import { useEffect, useRef, useState } from "react";
import { IconSparkle } from "./icons";

/** Bouton ✦ IA d'une rubrique : une consigne libre, l'IA ne modifie que cette rubrique. */
export function BlockAssist({ label, onSubmit }: { label: string; onSubmit: (instruction: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const send = () => {
    if (!text.trim()) return;
    onSubmit(text.trim());
    setText("");
    setOpen(false);
  };

  return (
    <div ref={root} className="relative inline-flex shrink-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`Assistant : modifier toute la rubrique « ${label} » avec une consigne`}
        aria-label={`Assistant : modifier la rubrique « ${label} »`}
        aria-expanded={open}
        className={`btn px-2 py-1 text-xs ${open ? "text-ink" : "text-muted hover:text-ink"}`}
      >
        <IconSparkle width={14} height={14} /> IA
      </button>
      {open && (
        <div className="absolute right-0 top-full z-30 mt-1 w-80 max-w-[85vw] rounded-sm border border-line bg-surface p-2 shadow-lg">
          <p className="mb-1 text-xs text-muted">Consigne pour « {label} » : seule cette rubrique sera modifiée.</p>
          <textarea
            autoFocus
            className="field min-h-20 resize-y text-sm"
            value={text}
            placeholder="Ex. : ajoute un élément, reformule plus court, corrige les fautes…"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted">Ctrl+Entrée pour envoyer</span>
            <button type="button" className="btn btn-primary px-2 py-1 text-xs" disabled={!text.trim()} onClick={send}>
              Proposer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
