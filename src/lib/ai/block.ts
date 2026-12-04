import { z } from "zod";
import { MAX_LEVEL, PointSchema, normalizeList, type Content, type FieldValue, type ListItem, type PisteStatus } from "../schema";
import type { SectionDef } from "../templates";
import type { AssistTarget } from "./targets";

/**
 * IA sur une rubrique entière : une consigne libre, l'IA renvoie en JSON les champs modifiés.
 * Chaque élément a un repère (« e1 », « e2 »…) : celui qui le garde conserve ses images, ses tableaux
 * et tout ce que la réponse ne cite pas. Module pur (pas de réseau).
 */

export type BlockTarget = Extract<AssistTarget, { kind: "block" }>;

export interface BlockField {
  key: string;
  label: string;
  kind: "list" | "text";
  /** Libellé de la définition / explication sous chaque élément. */
  detail?: string;
  status?: boolean;
  plan?: boolean;
  /** Colonnes supplémentaires d'un tableau (« Résultat attendu »). */
  extraCols?: string[];
  /** Contenu au moment de la demande. */
  value: FieldValue;
}

export const BLOCK_FENCE = "prosit-bloc";

/** Champs d'une rubrique modifiables par l'IA, avec leur contenu actuel. */
export function blockFields(section: SectionDef, content: Content): BlockField[] {
  return section.fields.flatMap((f): BlockField[] => {
    const v = content[f.key];
    if (f.kind === "role") return [];
    if (f.kind === "text") return [{ key: f.key, label: f.label, kind: "text", value: typeof v === "string" ? v : "" }];
    return [
      {
        key: f.key,
        label: f.label,
        kind: "list",
        detail: f.detail || undefined,
        status: f.status,
        plan: f.plan,
        extraCols: f.asTable && f.asTable.length > 2 ? f.asTable.slice(2) : undefined,
        value: Array.isArray(v) ? v : [],
      },
    ];
  });
}

const STATUS_WORD: Record<PisteStatus, string> = { valid: "validé", partial: "partiel", invalid: "non validé" };

function statusOf(s: string): PisteStatus | undefined {
  const k = s.toLowerCase();
  if (k.startsWith("non") || k.startsWith("inval")) return "invalid";
  if (k.startsWith("partiel")) return "partial";
  if (k.startsWith("valid")) return "valid";
  return undefined;
}

/** Élément tel qu'il est envoyé à l'IA (et tel qu'elle le renvoie). */
interface WireItem {
  id?: string;
  texte?: string;
  niveau?: number;
  detail?: string;
  statut?: string;
  description?: string;
  points?: { label?: string; texte: string }[];
  etapes?: string[];
  interet?: string;
  cellules?: string[];
}

function toWire(it: ListItem, f: BlockField): WireItem {
  return {
    texte: it.text,
    niveau: it.level,
    ...(it.detail ? { detail: it.detail } : {}),
    ...(f.status ? { statut: it.status ? STATUS_WORD[it.status] : "" } : {}),
    ...(it.description ? { description: it.description } : {}),
    ...(it.points?.length ? { points: it.points } : {}),
    ...(it.etapes?.length ? { etapes: it.etapes } : {}),
    ...(it.interet ? { interet: it.interet } : {}),
    ...(it.cells?.length ? { cellules: it.cells } : {}),
  };
}

const hasContent = (i: ListItem) => !!(i.text.trim() || i.detail?.trim() || i.blocks?.length || i.description?.trim() || i.points?.length || i.etapes?.length);

const itemsOf = (v: FieldValue) => (Array.isArray(v) ? v : []);

function serialize(fields: BlockField[]): string {
  const out: Record<string, unknown> = {};
  for (const f of fields)
    out[f.key] = f.kind === "text" ? f.value : itemsOf(f.value).flatMap((it, i) => (hasContent(it) ? [{ id: `e${i + 1}`, ...toWire(it, f) }] : []));
  return JSON.stringify(out, null, 1);
}

function describeField(f: BlockField): string {
  if (f.kind === "text") return `- "${f.key}" (${f.label}) : texte.`;
  const props = ['"id"', '"texte"', `"niveau" (0 à ${MAX_LEVEL})`];
  if (f.detail) props.push(`"detail" (${f.detail})`);
  if (f.status) props.push('"statut" ("validé", "partiel", "non validé" ou "")');
  if (f.plan) props.push('"description"', '"points" ([{"label", "texte"}])', '"etapes" (texte[])', '"interet"');
  if (f.extraCols) props.push(`"cellules" (${f.extraCols.join(", ")})`);
  return `- "${f.key}" (${f.label}) : liste d'éléments ${props.join(", ")}.`;
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Demande « modifie cette rubrique selon ma consigne ». */
export function buildBlockPrompt(t: BlockTarget, instruction: string): { prompt: string; label: string } {
  return {
    label: `Rubrique « ${t.section} » · ${short(instruction, 60)}`,
    prompt: [
      `Modifie uniquement la rubrique « ${t.section} » du prosit ${t.tab}, selon cette consigne : « ${instruction} ».`,
      "Garde tout ce que la consigne ne demande pas de changer, avec le style de l'étudiant.",
      `Champs de la rubrique :\n${t.fields.map(describeField).join("\n")}`,
      `Contenu actuel (JSON) :\n${serialize(t.fields)}`,
      `Réponds avec un bloc de code \`\`\`${BLOCK_FENCE} contenant un objet JSON de même forme, puis une phrase de résumé des changements.`,
      "Dans ce JSON : n'inclus que les champs que tu modifies ; pour une liste modifiée, donne la liste COMPLÈTE dans l'ordre voulu (un élément absent est supprimé) ; recopie l'\"id\" de chaque élément conservé et n'en mets pas aux nouveaux ; ne change un \"statut\" que si la consigne le demande.",
      "Pas de citations de sources [n] dans le JSON (les nombres entre crochets déjà en tête d'un élément sont à garder).",
    ].join("\n"),
  };
}

// ---------- lecture de la réponse ----------

const WireItemZ = z.object({
  id: z.string().optional(),
  texte: z.string().optional(),
  niveau: z.number().optional(),
  detail: z.string().optional(),
  statut: z.string().optional(),
  description: z.string().optional(),
  points: z.array(PointSchema.extend({ label: z.string().optional() })).optional(),
  etapes: z.array(z.string()).optional(),
  interet: z.string().optional(),
  cellules: z.array(z.string()).optional(),
});

export type BlockChanges = Record<string, string | WireItem[]>;

/** « [n] » de citation retiré partout sauf en tête (importance d'un AAV). */
const noCite = (s: string) => s.replace(/(?<=\S)[ \t]?\[\d+(?:[,\s]+\d+)*\]/g, "").trim();

/** Champs modifiés d'après la réponse de l'IA ; null si le bloc JSON manque, est incomplet ou ne vise aucun champ. */
export function parseBlockAnswer(t: BlockTarget, answer: string): BlockChanges | null {
  const fences = [...answer.matchAll(new RegExp("```" + BLOCK_FENCE + "[ \\t]*\\r?\\n([\\s\\S]*?)```", "g"))];
  if (!fences.length) return null;
  let json: unknown;
  try {
    json = JSON.parse(fences[fences.length - 1][1]);
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const out: BlockChanges = {};
  for (const f of t.fields) {
    const v = (json as Record<string, unknown>)[f.key];
    if (v === undefined) continue;
    if (f.kind === "text") {
      if (typeof v !== "string") return null;
      out[f.key] = noCite(v);
    } else {
      const r = z.array(WireItemZ).safeParse(v);
      if (!r.success) return null;
      out[f.key] = r.data;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** Propriétés d'un élément données par l'IA, au format de stockage. */
function fromWire(w: WireItem, f: BlockField): Partial<ListItem> {
  const p: Partial<ListItem> = {};
  if (w.texte !== undefined) p.text = noCite(w.texte.replace(/\s*\n\s*/g, " "));
  if (w.niveau !== undefined) p.level = Math.max(0, Math.min(MAX_LEVEL, Math.round(w.niveau)));
  if (w.detail !== undefined) p.detail = noCite(w.detail);
  if (f.status && w.statut !== undefined) p.status = statusOf(w.statut);
  if (f.plan) {
    if (w.description !== undefined) p.description = noCite(w.description);
    if (w.points !== undefined) p.points = w.points.map((x) => ({ ...(x.label ? { label: noCite(x.label) } : {}), texte: noCite(x.texte) }));
    if (w.etapes !== undefined) p.etapes = w.etapes.map(noCite);
    if (w.interet !== undefined) p.interet = noCite(w.interet);
  }
  if (w.cellules !== undefined) p.cells = w.cellules.map(noCite);
  return p;
}

/**
 * Applique la réponse au contenu actuel et renvoie les seuls champs modifiés. Ce qui a été saisi après
 * la demande est conservé : seules les valeurs que l'IA a réellement changées remplacent les actuelles,
 * les éléments ajoutés entre-temps restent et les éléments supprimés ne reviennent pas.
 * Les identifiants des nouveaux éléments dérivent de la demande : appliquer deux fois ne duplique rien.
 */
export function applyBlock(t: BlockTarget, changes: BlockChanges, content: Content): Content {
  const out: Content = {};
  for (const f of t.fields) {
    const next = changes[f.key];
    if (next === undefined) continue;
    if (typeof next === "string") {
      if (next !== String(f.value).trim()) out[f.key] = next;
      continue;
    }
    const before = itemsOf(f.value);
    const current = itemsOf(content[f.key] ?? []);
    const used = new Set<number>();
    const newIds = new Set<string>();
    const items = next.flatMap((w, k): ListItem[] => {
      const i = Number(/^e(\d+)$/.exec(w.id ?? "")?.[1] ?? 0) - 1;
      const asked = before[i];
      if (asked && !used.has(i)) {
        used.add(i);
        const now = current.find((c) => c.id === asked.id);
        if (!now) return [];
        const was = fromWire(toWire(asked, f), f);
        const changed = Object.entries(fromWire(w, f)).filter(([key, v]) => JSON.stringify(v) !== JSON.stringify(was[key as keyof ListItem]));
        return [{ ...now, ...Object.fromEntries(changed) }];
      }
      const item: ListItem = { text: "", level: 0, ...fromWire(w, f), id: `${t.nonce}-${f.key}-${k}` };
      if (!hasContent(item)) return [];
      newIds.add(item.id);
      return [item];
    });
    const known = new Set([...before.map((b) => b.id), ...newIds]);
    out[f.key] = normalizeList([...items, ...current.filter((c) => !known.has(c.id))]);
  }
  return out;
}

/** Proposition lisible affichée dans la discussion, à la place du JSON. */
export function blockPreview(t: BlockTarget, changes: BlockChanges): string {
  const parts: string[] = [];
  for (const f of t.fields) {
    const next = changes[f.key];
    if (next === undefined) continue;
    if (t.fields.length > 1) parts.push(`**${f.label}**`);
    if (typeof next === "string") {
      parts.push(next || "(vidé)");
      continue;
    }
    const before = itemsOf(f.value);
    const lines: string[] = [];
    const kept = new Set<string>();
    for (const w of next) {
      const asked = before[Number(/^e(\d+)$/.exec(w.id ?? "")?.[1] ?? 0) - 1];
      if (asked) kept.add(asked.id);
      const v = { ...(asked ? toWire(asked, f) : {}), ...w };
      const pad = "  ".repeat(Math.max(0, Math.min(MAX_LEVEL, v.niveau ?? 0)));
      const status = f.status && v.statut ? ` (${v.statut})` : "";
      lines.push(`${pad}- ${v.texte ?? ""}${status}${v.detail ? ` : ${v.detail}` : ""}${v.cellules?.length ? ` | ${v.cellules.join(" | ")}` : ""}`);
      const sub = `${pad}  - `;
      if (v.description) lines.push(sub + v.description);
      for (const p of v.points ?? []) lines.push(`${sub}${p.label ? `**${p.label}** : ` : ""}${p.texte}`);
      (v.etapes ?? []).forEach((e, i) => lines.push(`${sub}Étape ${i + 1} : ${e}`));
      if (v.interet) lines.push(`${sub}Intérêt : ${v.interet}`);
    }
    parts.push(lines.join("\n") || "(liste vidée)");
    const removed = before.filter((b) => hasContent(b) && !kept.has(b.id));
    if (removed.length) parts.push(`Supprimé : ${removed.map((r) => `« ${short(r.text, 60)} »`).join(", ")}`);
  }
  return parts.join("\n\n");
}

/** Réponse affichée : le bloc JSON (même en cours d'écriture) est remplacé par la proposition lisible. */
export function blockDisplay(t: BlockTarget, answer: string, streaming: boolean): string {
  const changes = streaming ? null : parseBlockAnswer(t, answer);
  if (!changes && !streaming) return answer;
  const fence = new RegExp("```" + BLOCK_FENCE + "[\\s\\S]*?(?:\\r?\\n```|$)");
  return answer.replace(fence, () => (changes ? blockPreview(t, changes) : "*Préparation de la proposition…*"));
}
