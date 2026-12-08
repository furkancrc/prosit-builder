"use client";

import { useState } from "react";
import { newItemId } from "@/lib/list-ops";
import type { Content } from "@/lib/schema";
import { applyNotes } from "@/lib/scribe";

/** Texte copié d'une discussion (Teams…) : réparti notion par notion dans la prise de notes. */
export function ScribePaste({ content, onChange }: { content: Content; onChange: (patch: Content) => void }) {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const spread = () => {
    const { patch, filled, added } = applyNotes(content, text, newItemId);
    if (!filled.length && !added.length) {
      setResult("Aucune notion reconnue : mets chaque terme seul sur sa ligne, ou colle directement dans sa case.");
      return;
    }
    onChange(patch);
    setText("");
    setResult(
      [filled.length && `Complété : ${filled.join(", ")}.`, added.length && `Ajouté dans « Synthèse » : ${added.join(", ")}.`, "Ctrl+Z pour annuler."].filter(Boolean).join(" "),
    );
  };
  return (
    <div className="rounded-sm border border-dashed border-line bg-surface px-4 py-3">
      <textarea
        className="field max-h-60 min-h-16 resize-y text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Colle ici un message du groupe : chaque terme seul sur sa ligne, puis sa définition."
        aria-label="Texte à répartir"
      />
      <div className="mt-1.5 flex items-start gap-3">
        <button type="button" className="btn shrink-0 text-xs" onClick={spread} disabled={!text.trim()}>
          Répartir
        </button>
        <p className="min-w-0 flex-1 text-xs text-muted" role="status">
          {result}
        </p>
      </div>
    </div>
  );
}
