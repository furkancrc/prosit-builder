import type { Content, ListItem, Meta } from "../../schema";

/**
 * Résumé d'un prosit retour précédent donné à l'IA : contexte, mots clés, et surtout le plan d'action
 * (réalisation et ses tableaux), qui décrit l'infrastructure déjà en place (serveurs, domaine, groupes,
 * partages, NAS…). Fonction pure : la lecture en base est faite par la route.
 */
export function retourSummary(meta: Pick<Meta, "numero" | "theme" | "nom">, content: Content, maxChars = 5000): string {
  const list = (k: string) => ((content[k] as ListItem[] | undefined) ?? []).filter((i) => i.text.trim());
  const text = (k: string) => String(content[k] ?? "").trim();
  const one = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const tables = (it: ListItem) =>
    (it.blocks ?? [])
      .filter((b) => b.type === "table")
      .flatMap((b) => (b.type === "table" ? b.rows.map((r) => r.map(one).filter(Boolean).join(" | ")) : []))
      .filter(Boolean);
  const element = (it: ListItem, withSteps: boolean) =>
    [
      `- ${one(it.text)}${it.description ? ` : ${one(it.description)}` : it.detail ? ` : ${one(it.detail)}` : ""}`,
      ...(it.points ?? []).map((p) => `  · ${p.label ? `${one(p.label)} : ` : ""}${one(p.texte)}`),
      ...tables(it).map((r) => `  | ${r}`),
      ...(withSteps ? (it.etapes ?? []).map((e, k) => `  ${k + 1}. ${one(e)}`) : []),
    ].join("\n");

  const parts = [
    `Prosit n° ${meta.numero || "?"} — ${meta.theme || meta.nom}`,
    text("contexte") && `Contexte : ${one(text("contexte"))}`,
    list("motsCles").length || list("motsInconnus").length ? `Mots clés : ${[...list("motsCles"), ...list("motsInconnus")].map((i) => one(i.text)).join(", ")}` : "",
    list("realisation").length ? `Réalisation :\n${list("realisation").map((i) => element(i, true)).join("\n")}` : "",
    list("etude").length ? `Études :\n${list("etude").map((i) => element(i, false)).join("\n")}` : "",
  ].filter(Boolean);
  const out = parts.join("\n");
  return out.length > maxChars ? `${out.slice(0, maxChars)}\n[…]` : out;
}

/** Prosits à reprendre : même matière (ou même thème), numéro inférieur, les plus récents d'abord. */
export function pickPrevious<T extends { id: string; numero: string; theme: string; bloc: string; matiereId: string | null }>(current: T, all: T[], max = 3): T[] {
  const num = (s: string) => {
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? null : n;
  };
  const n = num(current.numero);
  const sameBlock = (p: T) => (current.matiereId ? p.matiereId === current.matiereId : !!current.theme && p.theme === current.theme && p.bloc === current.bloc);
  return all
    .filter((p) => p.id !== current.id && sameBlock(p))
    .filter((p) => n === null || (num(p.numero) ?? -1) < n)
    .sort((a, b) => (num(b.numero) ?? -1) - (num(a.numero) ?? -1))
    .slice(0, max);
}
