"use client";

import { useEffect, useState } from "react";
import { newItemId } from "@/lib/list-ops";
import { STATUS_META, type Content, type ListItem, type PisteStatus } from "@/lib/schema";
import { applyNotes, patchItem, SCRIBE_GROUPS, type ScribeGroup } from "@/lib/scribe";
import { IconBack, IconPlus } from "./icons";
import { RichBlocks } from "./RichBlocks";

interface Props {
  title: string;
  /** Prosit retour fusionné avec l'aller : toutes les notions à remplir. */
  content: Content;
  /** Champs modifiés ; `group` réunit les frappes d'une même case en une seule annulation. */
  onChange: (patch: Content, group: string) => void;
  onClose: () => void;
  /** Témoin d'enregistrement. */
  status: React.ReactNode;
}

/** Prise de notes du scribe : une case par notion, en plein écran, sans le reste de l'éditeur. */
export function ScribeView({ title, content, onChange, onClose, status }: Props) {
  // la page derrière ne défile pas
  useEffect(() => {
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-bg" role="dialog" aria-modal="true" aria-label="Prise de notes du scribe">
      <header className="sticky top-0 z-10 border-b border-line bg-bg">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Revenir à l’éditeur" title="Revenir à l’éditeur">
            <IconBack />
          </button>
          <h1 className="title-cesi min-w-0 flex-1 truncate text-lg">{title} · Scribe</h1>
          {status}
        </div>
      </header>
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-5">
        <PasteBox content={content} onChange={onChange} />
        {SCRIBE_GROUPS.map((g) => (
          <Group key={g.key} group={g} items={Array.isArray(content[g.key]) ? (content[g.key] as ListItem[]) : []} onChange={onChange} />
        ))}
      </div>
    </div>
  );
}

/** Texte copié d'une discussion (Teams…) : réparti notion par notion. */
function PasteBox({ content, onChange }: Pick<Props, "content" | "onChange">) {
  const [text, setText] = useState("");
  const [result, setResult] = useState("");
  const spread = () => {
    const { patch, filled, added } = applyNotes(content, text, newItemId);
    if (!filled.length && !added.length) {
      setResult("Aucune notion reconnue : mets chaque terme seul sur sa ligne, ou colle directement dans sa case.");
      return;
    }
    onChange(patch, `scribe:paste:${newItemId()}`);
    setText("");
    setResult(
      [filled.length && `Complété : ${filled.join(", ")}.`, added.length && `Ajouté dans « Autres notions » : ${added.join(", ")}.`, "Ctrl+Z pour annuler."].filter(Boolean).join(" "),
    );
  };
  return (
    <section>
      <textarea
        className="field max-h-60 min-h-20 resize-y text-sm"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Colle ici un message du groupe : chaque terme seul sur sa ligne, puis sa définition."
        aria-label="Texte à répartir"
      />
      <div className="mt-1.5 flex items-start gap-3">
        <button type="button" className="btn btn-primary shrink-0 text-xs" onClick={spread} disabled={!text.trim()}>
          Répartir
        </button>
        <p className="min-w-0 flex-1 text-xs text-muted" role="status">
          {result}
        </p>
      </div>
    </section>
  );
}

function Group({ group: g, items, onChange }: { group: ScribeGroup; items: ListItem[]; onChange: Props["onChange"] }) {
  const [name, setName] = useState("");
  const set = (id: string, patch: Partial<ListItem>) => onChange({ [g.key]: patchItem(items, id, patch) }, `scribe:${g.key}:${id}`);
  const add = () => {
    if (!name.trim()) return;
    const id = newItemId();
    onChange({ [g.key]: [...items, { id, text: name.trim(), level: 0 }] }, `scribe:add:${id}`);
    setName("");
  };

  return (
    <section>
      <h2 className="title-cesi mb-2 text-base">
        <span className="underline-accent">{g.title}</span>
      </h2>
      <ul className="space-y-3">
        {items
          .filter((i) => i.text.trim())
          .map((it) => (
            <li key={it.id} className="rounded-sm border border-line bg-surface p-3" style={{ marginLeft: `${it.level * 1.5}rem` }}>
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold">{it.text}</span>
                <textarea
                  className="field min-h-16 resize-y leading-relaxed [field-sizing:content]"
                  value={it[g.prop] ?? ""}
                  placeholder={g.placeholder}
                  onChange={(e) => set(it.id, { [g.prop]: e.target.value })}
                />
              </label>
              {!!it.blocks?.length && (
                <div className="mt-1.5">
                  <RichBlocks blocks={it.blocks} onChange={(blocks) => set(it.id, { blocks })} />
                </div>
              )}
              {g.status && (
                <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="Statut de la piste">
                  {(Object.keys(STATUS_META) as PisteStatus[]).map((st) => {
                    const m = STATUS_META[st];
                    const on = it.status === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        aria-pressed={on}
                        onClick={() => set(it.id, { status: on ? undefined : st })}
                        className="rounded-sm border px-2 py-0.5 text-xs font-semibold"
                        style={on ? { background: m.color, borderColor: m.color, color: "#fff" } : { borderColor: m.color, color: m.color }}
                      >
                        {m.symbol} {m.short}
                      </button>
                    );
                  })}
                </div>
              )}
            </li>
          ))}
      </ul>
      <form
        className="mt-2 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input className="field min-w-0 flex-1 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder={`${g.newLabel}…`} aria-label={g.newLabel} />
        <button className="btn text-xs" disabled={!name.trim()}>
          <IconPlus width={14} height={14} /> Ajouter
        </button>
      </form>
    </section>
  );
}
