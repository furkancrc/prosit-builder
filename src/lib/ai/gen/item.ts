import type { ListItem } from "../../schema";
import { hash } from "./text";

/** Contenu d'un élément que la génération écrit (sans le titre ni les identifiants de blocs). */
function payload(it: ListItem): string {
  return JSON.stringify([
    it.detail ?? "",
    it.status ?? "",
    it.description ?? "",
    (it.points ?? []).map((p) => [p.label ?? "", p.texte]),
    it.etapes ?? [],
    it.interet ?? "",
    it.cells ?? [],
    (it.blocks ?? []).map((b) => (b.type === "text" ? ["t", b.text] : b.type === "table" ? ["tb", b.header, b.rows] : ["i", b.images.map((i) => i.assetId)])),
  ]);
}

export const itemHash = (it: ListItem) => hash(payload(it));

/** L'élément a-t-il du contenu (définition, statut, détail du plan…) ? */
export function hasGeneratedContent(it: ListItem): boolean {
  return !!(
    it.detail?.trim() ||
    it.status ||
    it.description?.trim() ||
    it.points?.length ||
    it.etapes?.length ||
    it.interet?.trim() ||
    it.cells?.some((c) => c.trim()) ||
    it.blocks?.length
  );
}

/**
 * Élément écrit ou modifié à la main : il a du contenu qui ne correspond pas à la dernière génération.
 * Une nouvelle génération ne l'écrase pas, sauf si l'utilisateur force.
 */
export function isManual(it: ListItem): boolean {
  if (!hasGeneratedContent(it)) return false;
  return !it.genHash || it.genHash !== itemHash(it);
}

/**
 * Élément du plan d'action à ne pas toucher sans « Forcer » : contenu généré puis retouché, ou rédaction
 * à la main (description, points, intérêt, tableau). Des étapes seules, sans génération, sont le plan
 * prévu par le groupe : la génération les reprend et les développe.
 */
export function isManualPlan(it: ListItem): boolean {
  if (it.genHash) return it.genHash !== itemHash(it);
  return !!(it.description?.trim() || it.points?.length || it.interet?.trim() || it.blocks?.length || it.detail?.trim());
}

/** Marque un élément comme écrit par la génération (empreinte de son contenu actuel). */
export function stamp(it: ListItem): ListItem {
  const { genHash: _old, ...rest } = it;
  void _old;
  return { ...rest, genHash: itemHash(rest) };
}
