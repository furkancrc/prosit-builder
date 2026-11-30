import type { ListItem } from "../../schema";
import { hash, normalize } from "./text";

/**
 * Empreinte du contenu écrit par la génération. Elle sert à savoir si l'étudiant a retouché un élément
 * depuis : si l'empreinte ne correspond plus, la génération suivante ne l'écrase pas (sauf « Forcer »).
 *
 * Version 2 : le texte est comparé sans casse, accents, ponctuation ni espaces. Le bouton « Mettre en forme »
 * (majuscule de début de phrase, espaces, markdown…) réécrit ces détails sans que l'étudiant ait rien changé ;
 * il ne doit pas faire passer un élément généré pour un élément modifié à la main.
 */
const V2 = "v2:";
const c = (s: string | undefined) => normalize(s ?? "");

function payloadV2(it: ListItem): string {
  return JSON.stringify([
    c(it.detail),
    it.status ?? "",
    c(it.description),
    (it.points ?? []).map((p) => [c(p.label), c(p.texte)]),
    (it.etapes ?? []).map(c),
    c(it.interet),
    (it.cells ?? []).map(c),
    (it.blocks ?? []).map((b) => (b.type === "text" ? ["t", c(b.text)] : b.type === "table" ? ["tb", b.header, b.rows.map((r) => r.map(c))] : ["i", b.images.map((i) => i.assetId)])),
  ]);
}

/** Empreinte des éléments générés avant la version 2 (texte exact) : toujours reconnue, pour ne pas les croire modifiés. */
function payloadV1(it: ListItem): string {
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

export const itemHash = (it: ListItem) => `${V2}${hash(payloadV2(it))}`;

/** L'empreinte enregistrée correspond-elle au contenu actuel ? */
function matches(it: ListItem): boolean {
  if (!it.genHash) return false;
  return it.genHash.startsWith(V2) ? it.genHash === itemHash(it) : it.genHash === hash(payloadV1(it));
}

/** L'élément a-t-il du contenu (définition, statut, détail du plan…) ? */
export function hasGeneratedContent(it: ListItem): boolean {
  return !!(
    it.detail?.trim() ||
    it.status ||
    it.description?.trim() ||
    it.points?.length ||
    it.etapes?.length ||
    it.interet?.trim() ||
    it.cells?.some((x) => x.trim()) ||
    it.blocks?.length
  );
}

/**
 * Élément écrit ou modifié à la main : il a du contenu qui ne correspond pas à la dernière génération.
 * Une nouvelle génération ne l'écrase pas, sauf si l'utilisateur force.
 */
export function isManual(it: ListItem): boolean {
  if (!hasGeneratedContent(it)) return false;
  return !matches(it);
}

/**
 * Élément du plan d'action à ne pas toucher sans « Forcer » : contenu généré puis retouché, ou rédaction
 * à la main (description, points, intérêt, tableau). Des étapes seules, sans génération, sont le plan
 * prévu par le groupe : la génération les reprend et les développe.
 */
export function isManualPlan(it: ListItem): boolean {
  if (it.genHash) return !matches(it);
  return !!(it.description?.trim() || it.points?.length || it.interet?.trim() || it.blocks?.length || it.detail?.trim());
}

/** Marque un élément comme écrit par la génération (empreinte de son contenu actuel). */
export function stamp(it: ListItem): ListItem {
  const { genHash: _old, ...rest } = it;
  void _old;
  return { ...rest, genHash: itemHash(rest) };
}
