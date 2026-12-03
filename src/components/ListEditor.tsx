"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useRef, useState } from "react";
import { listMarker, numberItems } from "@/lib/doc-model";
import { moveItem, moveSibling, newItemId, pasteAav, shiftLevel, splitAavItems } from "@/lib/list-ops";
import { isManual } from "@/lib/ai/gen/item";
import { MAX_LEVEL, STATUS_META, normalizeList, type ListItem, type PisteStatus } from "@/lib/schema";
import type { ListStyle } from "@/lib/templates";
import { IconDown, IconGrip, IconIndent, IconOutdent, IconPlus, IconTrash, IconUp } from "./icons";
import { RichBlocks, clipboardImages, imagesBlockFromFiles } from "./RichBlocks";
import { AssistMenu } from "./AssistMenu";
import type { AssistAction } from "@/lib/ai/targets";

interface Props {
  items: ListItem[];
  style: ListStyle;
  onChange: (items: ListItem[]) => void;
  placeholder?: string;
  label: string;
  /** Prosit retour : libellé du champ définition / explication sous chaque élément. */
  detailLabel?: string;
  /** Prosit retour : statut validée / partielle / non validée par élément. */
  withStatus?: boolean;
  /** Libellés du statut au masculin (AAV : « Validé », « Partiel »…). */
  statusMasc?: boolean;
  /** Prosit retour : blocs riches (texte, images, tableaux) sous chaque élément. */
  rich?: boolean;
  /** Bouton de l'assistant sur chaque élément (corriger, améliorer, rédiger la définition). */
  onAssist?: (item: ListItem, action: AssistAction) => void;
  /** Plan d'action : description, points, étapes et intérêt structurés sous chaque élément. */
  plan?: boolean;
  /** Colonnes supplémentaires du tableau (ex. « Résultat attendu » des tests). */
  extraCols?: string[];
  /** AAV : un collage de plusieurs acquis crée un élément par acquis. */
  splitPaste?: boolean;
}

export function ListEditor({ items, style, onChange, placeholder, label, detailLabel, withStatus, statusMasc, rich, onAssist, plan, extraCols, splitPaste }: Props) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const inputs = useRef(new Map<string, HTMLTextAreaElement>());
  const numbers = numberItems(items);

  useEffect(() => {
    if (!focusId) return;
    const el = inputs.current.get(focusId);
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
    setFocusId(null);
  }, [focusId, items]);

  // AAV restés en un seul bloc : séparés à l'ouverture, puis en quittant un champ (annulable)
  const splitMerged = () => {
    const next = splitAavItems(items);
    if (next !== items) onChange(next);
  };
  useEffect(() => {
    if (splitPaste) splitMerged();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const idx = (id: string) => items.findIndex((i) => i.id === id);

  const update = (id: string, patch: Partial<ListItem>) => onChange(items.map((i) => (i.id === id ? { ...i, ...patch } : i)));

  const insertAfter = (i: number, level?: number) => {
    const it: ListItem = { id: newItemId(), text: "", level: level ?? (i >= 0 ? items[i].level : 0) };
    const next = [...items.slice(0, i + 1), it, ...items.slice(i + 1)];
    onChange(next);
    setFocusId(it.id);
  };

  const remove = (i: number) => {
    const prev = items[i - 1]?.id ?? items[i + 1]?.id ?? null;
    // les sous-éléments orphelins sont ramenés à un niveau valide
    onChange(normalizeList(items.filter((_, k) => k !== i)));
    setFocusId(prev);
  };

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    onChange(moveItem(items, idx(String(e.active.id)), idx(String(e.over.id))));
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, i: number) => {
    const it = items[i];
    if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (it.text === "" && it.level > 0) onChange(shiftLevel(items, i, -1));
      else insertAfter(i);
    } else if (e.key === "Tab") {
      e.preventDefault();
      onChange(shiftLevel(items, i, e.shiftKey ? -1 : 1));
      setFocusId(it.id);
    } else if (e.key === "Backspace" && it.text === "") {
      e.preventDefault();
      remove(i);
    } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      onChange(moveSibling(items, i, e.key === "ArrowUp" ? -1 : 1));
      setFocusId(it.id);
    }
  };

  const onTextPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>, i: number) => {
    const { selectionStart, selectionEnd } = e.currentTarget;
    const res = pasteAav(items, i, selectionStart, selectionEnd, e.clipboardData.getData("text/plain"));
    if (!res) return;
    e.preventDefault();
    onChange(res.items);
    setFocusId(res.lastId);
  };

  return (
    <div onBlur={splitPaste ? splitMerged : undefined}>
      <DndContext id={`dnd-${label}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-1" aria-label={label}>
            {items.map((it, i) => (
              <Row
                key={it.id}
                item={it}
                marker={listMarker(style, it.level, numbers[i])}
                placeholder={placeholder}
                inputRef={(el) => (el ? inputs.current.set(it.id, el) : inputs.current.delete(it.id))}
                onPatch={(patch) => update(it.id, patch)}
                detailLabel={detailLabel}
                withStatus={withStatus}
                statusMasc={statusMasc}
                rich={rich}
                extraCols={extraCols}
                plan={plan}
                onKeyDown={(e) => onKeyDown(e, i)}
                onTextPaste={splitPaste ? (e) => onTextPaste(e, i) : undefined}
                canIndent={i > 0 && it.level < MAX_LEVEL && it.level <= items[i - 1].level}
                canOutdent={it.level > 0}
                onIndent={() => onChange(shiftLevel(items, i, 1))}
                onOutdent={() => onChange(shiftLevel(items, i, -1))}
                onUp={() => onChange(moveSibling(items, i, -1))}
                onDown={() => onChange(moveSibling(items, i, 1))}
                onDelete={() => remove(i)}
                onAssist={onAssist && ((action) => onAssist(it, action))}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <button type="button" className="btn btn-ghost mt-1 text-xs text-muted hover:text-ink" onClick={() => insertAfter(items.length - 1, 0)}>
        <IconPlus width={14} height={14} /> Ajouter
      </button>
    </div>
  );
}

interface RowProps {
  item: ListItem;
  marker: string;
  placeholder?: string;
  inputRef: (el: HTMLTextAreaElement | null) => void;
  onPatch: (patch: Partial<ListItem>) => void;
  detailLabel?: string;
  withStatus?: boolean;
  /** Libellés du statut au masculin (AAV : « Validé », « Partiel »…). */
  statusMasc?: boolean;
  rich?: boolean;
  plan?: boolean;
  extraCols?: string[];
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onTextPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  canIndent: boolean;
  canOutdent: boolean;
  onIndent: () => void;
  onOutdent: () => void;
  onUp: () => void;
  onDown: () => void;
  onDelete: () => void;
  onAssist?: (action: AssistAction) => void;
}

function Row(p: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: p.item.id });
  const ta = useRef<HTMLTextAreaElement | null>(null);

  // hauteur automatique
  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el.parentElement ?? el);
    return () => ro.disconnect();
  }, [p.item.text]);

  // Ctrl+V d'une capture d'écran n'importe où dans l'élément → bloc image ajouté sous l'élément
  const [pasting, setPasting] = useState(false);
  const itemRef = useRef(p.item);
  itemRef.current = p.item;
  const onPaste = async (e: React.ClipboardEvent) => {
    const files = clipboardImages(e);
    if (!files.length) return;
    e.preventDefault();
    setPasting(true);
    try {
      const block = await imagesBlockFromFiles(files);
      p.onPatch({ blocks: [...(itemRef.current.blocks ?? []), block] });
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setPasting(false);
    }
  };

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, marginLeft: `${p.item.level * 1.5}rem` }}
      className={`group rounded-sm ${isDragging ? "relative z-10 bg-surface-2 shadow-md" : ""} ${p.detailLabel || p.withStatus || p.rich || p.plan ? "pb-2" : ""}`}
      onPaste={p.rich ? onPaste : undefined}
    >
      <div className="flex items-start gap-1">
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        className="mt-1.5 cursor-grab touch-none p-0.5 text-muted opacity-60 hover:opacity-100 active:cursor-grabbing"
        aria-label="Déplacer"
        title="Glisser pour déplacer"
      >
        <IconGrip width={14} height={14} />
      </button>
      <span className="mt-[0.45rem] w-6 shrink-0 text-right text-sm tabular-nums text-muted select-none">{p.marker}</span>
      <textarea
        ref={(el) => {
          ta.current = el;
          p.inputRef(el);
        }}
        rows={1}
        value={p.item.text}
        placeholder={p.placeholder}
        onChange={(e) => p.onPatch({ text: e.target.value.replace(/\n/g, " ") })}
        onKeyDown={p.onKeyDown}
        onPaste={p.onTextPaste}
        className="field min-w-0 flex-1 resize-none overflow-hidden py-1.5 leading-snug"
      />
      <div className="mt-0.5 flex shrink-0 items-center opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
        {p.onAssist && (
          <AssistMenu
            title="Assistant : corriger ou rédiger cet élément"
            items={[
              { label: "Corriger les fautes", onSelect: () => p.onAssist!("fix"), disabled: !p.item.text.trim() },
              { label: "Améliorer la rédaction", onSelect: () => p.onAssist!("improve"), disabled: !p.item.text.trim() },
              ...(p.plan
                ? [{ label: "Rédiger l’élément du plan", onSelect: () => p.onAssist!("write"), disabled: !p.item.text.trim() }]
                : p.detailLabel
                  ? [{ label: `Rédiger « ${p.detailLabel} »`, onSelect: () => p.onAssist!("write"), disabled: !p.item.text.trim() }]
                  : []),
            ]}
          />
        )}
        <IconBtn label="Désindenter (Maj+Tab)" onClick={p.onOutdent} disabled={!p.canOutdent}><IconOutdent /></IconBtn>
        <IconBtn label="Indenter (Tab)" onClick={p.onIndent} disabled={!p.canIndent}><IconIndent /></IconBtn>
        <IconBtn label="Monter (Alt+↑)" onClick={p.onUp} className="hidden sm:inline-flex"><IconUp /></IconBtn>
        <IconBtn label="Descendre (Alt+↓)" onClick={p.onDown} className="hidden sm:inline-flex"><IconDown /></IconBtn>
        <IconBtn label="Supprimer" onClick={p.onDelete} className="hover:text-danger"><IconTrash /></IconBtn>
      </div>
      </div>
      {(p.withStatus || p.detailLabel || p.rich || p.plan) && (
        <div className="ml-[3.25rem] mt-1 space-y-1 border-l-2 border-line pl-2">
          {p.item.genHash && (
            <p className="text-[0.7rem] text-muted">{isManual(p.item) ? "Modifié à la main : « Générer le retour » ne l’écrase pas" : "Généré par l’IA"}</p>
          )}
          {p.withStatus && <StatusPicker masc={p.statusMasc} value={p.item.status} onChange={(status) => p.onPatch({ status })} />}
          {p.plan && <PlanFields item={p.item} onPatch={p.onPatch} />}
          {p.detailLabel && !p.plan && (
            <AutoTextarea
              value={p.item.detail ?? ""}
              placeholder={p.detailLabel + "…"}
              aria-label={p.detailLabel + " de « " + (p.item.text || "élément") + " »"}
              onChange={(detail) => p.onPatch({ detail })}
            />
          )}
          {p.extraCols?.map((col, ci) => (
            <AutoTextarea
              key={col}
              value={p.item.cells?.[ci] ?? ""}
              placeholder={col + "…"}
              aria-label={col + " de « " + (p.item.text || "élément") + " »"}
              onChange={(v) => {
                const cells = [...(p.item.cells ?? [])];
                while (cells.length < ci) cells.push("");
                cells[ci] = v;
                p.onPatch({ cells });
              }}
            />
          ))}
          {p.rich && <RichBlocks blocks={p.item.blocks ?? []} onChange={(blocks) => p.onPatch({ blocks })} />}
          {pasting && <p className="text-xs text-muted">Envoi de l’image collée…</p>}
        </div>
      )}
    </li>
  );
}

function IconBtn({ label, onClick, disabled, className = "", children }: { label: string; onClick: () => void; disabled?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={label} aria-label={label} className={`inline-flex rounded-sm p-1.5 text-muted hover:text-ink disabled:opacity-25 ${className}`}>
      {children}
    </button>
  );
}

function StatusPicker({ value, onChange, masc }: { value?: PisteStatus; onChange: (v: PisteStatus | undefined) => void; masc?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={masc ? "Statut de l’acquis" : "Statut de la piste"}>
      {(Object.keys(STATUS_META) as PisteStatus[]).map((st) => {
        const m = STATUS_META[st];
        const on = value === st;
        return (
          <button
            key={st}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on ? undefined : st)}
            className="rounded-sm border px-2 py-0.5 text-xs font-semibold"
            style={on ? { background: m.color, borderColor: m.color, color: "#fff" } : { borderColor: m.color, color: m.color }}
            title={on ? "Cliquer pour retirer le statut" : masc ? m.labelM : m.label}
          >
            {m.symbol} {masc ? m.shortM : m.short}
          </button>
        );
      })}
    </div>
  );
}

function AutoTextarea({ value, onChange, placeholder, ...rest }: { value: string; onChange: (v: string) => void; placeholder?: string; "aria-label"?: string }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className="field resize-none overflow-hidden bg-surface-2 py-1.5 text-[0.85rem] leading-snug"
      {...rest}
    />
  );
}

/**
 * Élément du plan d'action : champs structurés (description, points « label : texte », étapes numérotées, intérêt).
 * Repliés tant qu'ils sont vides, pour garder la liste compacte.
 */
function PlanFields({ item, onPatch }: { item: ListItem; onPatch: (patch: Partial<ListItem>) => void }) {
  const points = item.points ?? [];
  const etapes = item.etapes ?? [];
  const filled = !!(item.description || points.length || etapes.length || item.interet || item.detail);
  const [open, setOpen] = useState(filled);
  useEffect(() => {
    if (filled) setOpen(true);
  }, [filled]);
  const name = item.text || "élément";
  if (!open)
    return (
      <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => setOpen(true)}>
        + Détailler (description, points, étapes, intérêt)
      </button>
    );
  const setPoint = (i: number, patch: Partial<{ label: string; texte: string }>) =>
    onPatch({ points: points.map((pt, j) => (j === i ? { ...pt, ...patch, ...(patch.label !== undefined && !patch.label ? { label: undefined } : {}) } : pt)) });
  return (
    <div className="space-y-1.5 text-[0.85rem]">
      <AutoTextarea value={item.description ?? ""} placeholder="Description (1 à 2 phrases)…" aria-label={`Description de « ${name} »`} onChange={(description) => onPatch({ description })} />
      <div className="space-y-1">
        {points.map((pt, i) => (
          <div key={i} className="flex items-start gap-1">
            <span className="mt-1.5 w-4 shrink-0 text-center text-muted">•</span>
            {/* libellé au-dessus du texte sur mobile, à côté à partir de sm */}
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
              <input
                className="field py-1.5 text-[0.85rem] font-semibold"
                value={pt.label ?? ""}
                placeholder="Libellé"
                aria-label={`Libellé du point ${i + 1}`}
                onChange={(e) => setPoint(i, { label: e.target.value })}
              />
              <AutoTextarea value={pt.texte} placeholder="Texte du point…" aria-label={`Texte du point ${i + 1}`} onChange={(texte) => setPoint(i, { texte })} />
            </div>
            <IconBtn label="Retirer ce point" onClick={() => onPatch({ points: points.filter((_, j) => j !== i) })} className="hover:text-danger">
              <IconTrash width={13} height={13} />
            </IconBtn>
          </div>
        ))}
        {etapes.map((e, i) => (
          <div key={`e${i}`} className="flex items-start gap-1">
            <span className="mt-1.5 w-4 shrink-0 text-right tabular-nums text-muted">{i + 1}.</span>
            <div className="min-w-0 flex-1">
              <AutoTextarea value={e} placeholder="Étape…" aria-label={`Étape ${i + 1}`} onChange={(v) => onPatch({ etapes: etapes.map((x, j) => (j === i ? v.replace(/\n/g, " ") : x)) })} />
            </div>
            <IconBtn label="Retirer cette étape" onClick={() => onPatch({ etapes: etapes.filter((_, j) => j !== i) })} className="hover:text-danger">
              <IconTrash width={13} height={13} />
            </IconBtn>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => onPatch({ points: [...points, { texte: "" }] })}>
            + Point
          </button>
          <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => onPatch({ etapes: [...etapes, ""] })}>
            + Étape
          </button>
        </div>
      </div>
      <AutoTextarea value={item.interet ?? ""} placeholder="Intérêt (ce que ça apporte)…" aria-label={`Intérêt de « ${name} »`} onChange={(interet) => onPatch({ interet })} />
      {item.detail && (
        <div>
          <p className="text-xs text-muted">Ancien texte libre (« Mettre en forme » le range dans les champs ci-dessus) :</p>
          <AutoTextarea value={item.detail} aria-label={`Texte libre de « ${name} »`} onChange={(detail) => onPatch({ detail: detail || undefined })} />
        </div>
      )}
    </div>
  );
}
