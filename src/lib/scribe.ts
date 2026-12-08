import type { Content, ListItem } from "./schema";
import { sameItem } from "./templates";

const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);

/** Le scribe indiqué dans les rôles est-il l'auteur du prosit ? « Furkan » ou « Furkan C. » pour « Ciraci Furkan ». */
export function isScribe(scribe: string, auteur: string): boolean {
  const mine = new Set(words(auteur));
  const named = words(scribe);
  return named.length > 0 && named.every((w) => mine.has(w));
}

/** Champs du retour que le texte collé peut remplir, et la propriété où va la définition. */
const SCRIBE_GROUPS: { key: string; prop: "detail" | "description" }[] = [
  { key: "motsCles", prop: "detail" },
  { key: "motsInconnus", prop: "detail" },
  { key: "contraintes", prop: "detail" },
  { key: "pistes", prop: "detail" },
  { key: "etude", prop: "description" },
  { key: "notions", prop: "detail" },
];

export interface PastedNote {
  title: string;
  body: string;
  /** Tableau collé (première ligne = en-têtes). */
  rows?: string[][];
}

const MAX_COLS = 8;
const MAX_ROWS = 60;

/** « Terme » seul sur sa ligne : court, sans ponctuation de phrase, et pas un exemple. */
const looksLikeTitle = (line: string) =>
  line.length <= 60 && line.split(/\s+/).length <= 7 && !/[.:;,!?…]$/.test(line) && !/^(exemples?\b|ex\s*:|[-•*▪])/i.test(line) && !line.includes(" : ");

/**
 * Découpe un texte copié d'une discussion : un terme sur sa ligne (ou « Terme : définition » pour un terme
 * déjà connu), suivi de sa définition ; les tableaux (cellules séparées par des tabulations) sont gardés.
 */
export function parseNotes(text: string, known: string[]): PastedNote[] {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    // copie depuis Teams : la tabulation entre deux cellules est seule sur sa ligne
    .replace(/\n *\t[ \t]*\n/g, "\t")
    .split("\n");
  const isKnown = (s: string) => known.some((k) => sameItem(k, s));
  const notes: PastedNote[] = [];
  let current: PastedNote | null = null;
  let table: PastedNote | null = null;
  const open = (title: string, body = "") => {
    current = { title, body };
    notes.push(current);
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (raw.trim().includes("\t")) {
      const row = line.split("\t").map((c) => c.trim()).slice(0, MAX_COLS);
      if (!table) {
        // le titre juste au-dessus, resté sans texte, devient celui du tableau
        const prev = notes[notes.length - 1];
        table = prev && !prev.body && !prev.rows ? prev : { title: "Tableau", body: "" };
        if (table !== prev) notes.push(table);
        table.rows = [];
        current = null;
      }
      if (table.rows!.length < MAX_ROWS) table.rows!.push(row);
      continue;
    }
    table = null;
    const inline = /^([^:]{2,60}?)\s*:\s+(.+)$/.exec(line);
    const bare = line.replace(/\s*:$/, "");
    if (inline && isKnown(inline[1])) open(inline[1], inline[2]);
    else if (looksLikeTitle(bare) || isKnown(bare)) open(bare.replace(/^(?:[A-Z]|\d{1,2}|[IVX]+)[.)]\s+/, ""));
    else if (!current) open("Notes", line);
    else {
      const note: PastedNote = current;
      note.body += note.body ? `\n${line}` : line;
    }
  }
  return notes.filter((n) => n.body || n.rows);
}

/**
 * Range les notes collées dans le prosit retour : chaque note va sur la notion du même nom (à la suite de
 * ce qui est déjà écrit), sinon dans les notions de la synthèse. Ne renvoie que les champs modifiés.
 */
export function applyNotes(content: Content, text: string, newId: () => string): { patch: Content; filled: string[]; added: string[] } {
  const lists = new Map(SCRIBE_GROUPS.map((g) => [g.key, Array.isArray(content[g.key]) ? (content[g.key] as ListItem[]) : []]));
  const known = [...lists.values()].flat().map((i) => i.text);
  const patch: Content = {};
  const filled: string[] = [];
  const added: string[] = [];

  for (const note of parseNotes(text, known)) {
    const exact = (i: ListItem) => i.text.trim().toLowerCase() === note.title.toLowerCase();
    const find = (match: (i: ListItem) => boolean) => SCRIBE_GROUPS.find((g) => lists.get(g.key)!.some(match));
    // un nom identique l'emporte sur un nom seulement proche
    const near = (i: ListItem) => sameItem(i.text, note.title);
    const match = find(exact) ? exact : near;
    const found = find(match);
    const group = found ?? SCRIBE_GROUPS.find((g) => g.key === "notions")!;
    let items = lists.get(group.key)!;
    let item = found && items.find(match);
    if (item) filled.push(item.text);
    else {
      item = { id: newId(), text: note.title, level: 0 };
      items = [...items, item];
      added.push(note.title);
    }
    const next: ListItem = { ...item };
    const before = next[group.prop]?.trim();
    if (note.body && !before?.includes(note.body)) next[group.prop] = before ? `${before}\n${note.body}` : note.body;
    if (note.rows) next.blocks = [...(next.blocks ?? []), { id: newId(), type: "table", header: true, rows: note.rows }];
    items = items.map((i) => (i.id === next.id ? next : i));
    lists.set(group.key, items);
    patch[group.key] = items;
  }
  return { patch, filled, added };
}
