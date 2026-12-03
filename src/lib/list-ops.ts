import { MAX_LEVEL, normalizeList, type ListItem } from "./schema";

/** Index de fin (exclu) du sous-arbre qui commence à `i`. */
export function subtreeEnd(items: ListItem[], i: number): number {
  let j = i + 1;
  while (j < items.length && items[j].level > items[i].level) j++;
  return j;
}

/** Déplace l'élément `from` et ses sous-éléments à la position de `to` (indices de la liste actuelle). */
export function moveItem(items: ListItem[], from: number, to: number): ListItem[] {
  if (from === to) return items;
  const end = subtreeEnd(items, from);
  if (to >= from && to < end) return items; // pas dans son propre sous-arbre
  const block = items.slice(from, end);
  const rest = [...items.slice(0, from), ...items.slice(end)];
  // position d'insertion dans `rest`
  let at: number;
  if (to < from) at = to;
  else at = subtreeEnd(items, to) - block.length; // après le sous-arbre de la cible
  const prevLevel = at > 0 ? rest[at - 1].level : -1;
  const delta = Math.min(block[0].level, prevLevel + 1) - block[0].level;
  const shifted = block.map((b) => ({ ...b, level: Math.max(0, Math.min(MAX_LEVEL, b.level + delta)) }));
  return normalizeList([...rest.slice(0, at), ...shifted, ...rest.slice(at)]);
}

/** Décale un élément (et son sous-arbre) d'un niveau. */
export function shiftLevel(items: ListItem[], i: number, dir: 1 | -1): ListItem[] {
  const it = items[i];
  const prevLevel = i > 0 ? items[i - 1].level : -1;
  const target = it.level + dir;
  if (target < 0 || target > MAX_LEVEL || target > prevLevel + 1) return items;
  const end = subtreeEnd(items, i);
  if (dir === 1 && items.slice(i, end).some((x) => x.level + 1 > MAX_LEVEL)) return items;
  return normalizeList(items.map((x, k) => (k >= i && k < end ? { ...x, level: x.level + dir } : x)));
}

/** Monte / descend un élément parmi ses voisins de même niveau. */
export function moveSibling(items: ListItem[], i: number, dir: 1 | -1): ListItem[] {
  const level = items[i].level;
  if (dir === -1) {
    let j = i - 1;
    while (j >= 0 && items[j].level > level) j--;
    if (j < 0 || items[j].level < level) return items;
    return moveItem(items, i, j);
  }
  const end = subtreeEnd(items, i);
  if (end >= items.length || items[end].level < level) return items;
  return moveItem(items, i, end);
}

/**
 * AAV collés d'un bloc : un par ligne, ou à chaque « [n] » d'importance si les retours à la ligne
 * ont été perdus. Les puces de début de ligne sont retirées.
 */
export function splitAav(text: string): string[] {
  return text
    .split(/[\r\n]+|\s+(?=\[\d\]\s*\p{Lu})/u)
    .map((l) => l.replace(/^\s*[-*•▪■◦]\s*/, "").trim())
    .filter(Boolean);
}

/**
 * Éléments contenant plusieurs AAV à la suite (liste déjà enregistrée en un bloc, glisser-déposer…) :
 * un élément par AAV, le premier gardant le statut et le commentaire. Même tableau si rien à séparer.
 */
export function splitAavItems(items: ListItem[]): ListItem[] {
  const out = items.flatMap((it) => {
    const [first, ...others] = splitAav(it.text);
    if (!others.length) return [it];
    // identifiants dérivés : le découpage donne le même résultat à chaque appel
    return [{ ...it, text: first }, ...others.map((text, k) => ({ id: `${it.id}-${k + 1}`, text, level: it.level }))];
  });
  return out.length === items.length ? items : out;
}

/**
 * Collage de plusieurs AAV dans l'élément `i` (sélection `start`–`end`) : un élément par AAV.
 * L'élément d'origine garde son statut et son commentaire. `null` s'il n'y a qu'un seul AAV :
 * le collage normal suffit.
 */
export function pasteAav(items: ListItem[], i: number, start: number, end: number, pasted: string): { items: ListItem[]; lastId: string } | null {
  if (splitAav(pasted).length < 2) return null;
  const it = items[i];
  const [first, ...others] = splitAav([it.text.slice(0, start), pasted, it.text.slice(end)].join("\n"));
  const added: ListItem[] = others.map((text) => ({ id: newItemId(), text, level: it.level }));
  return { items: [...items.slice(0, i), { ...it, text: first }, ...added, ...items.slice(i + 1)], lastId: added[added.length - 1].id };
}

export function newItemId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
