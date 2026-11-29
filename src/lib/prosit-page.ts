import { parseBulkSources, type ParsedSource } from "./sources";

/**
 * Page d'un prosit copiée en entier (Ctrl+A, Ctrl+C sur Scenari) : on en retire la navigation
 * et on garde trois parties, chacune repérée par son intitulé sur la page :
 * - « Objectifs d'apprentissage » : les AAV, recopiés tels quels (« [2] Expliquer… ») ;
 * - « Sujet » : l'énoncé, jusqu'aux ressources ;
 * - « Ressources pour les étudiants » : les sources, jusqu'à « Évaluation » / « Corbeille ».
 * Sans ces intitulés, on se rabat sur : lignes « [n] … » = AAV, liens = sources, le reste = énoncé.
 */
export interface PrositPage {
  enonce: string;
  aav: string[];
  sources: ParsedSource[];
  warnings: string[];
  /** Numéro de la boucle lu sur la page (« 5-Boucle PBL »), si trouvé. */
  numero?: string;
}

const LINK_LINE = /^\s*(?:[-*•]\s*)?\[[^\]]*\]\([^)]*\)\s*$/;
const HAS_URL = /https?:\/\//;
const AAV_LINE = /^\s*\[\d\]\s+\S/;
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "'")
    .trim();

/** Ligne qui est un intitulé (seule ou sous forme de lien « [Intitulé](…) »). */
function headingOf(line: string): string {
  const m = line.match(/^\s*(?:[-*•]\s*)?\[([^\]]*)\]\([^)]*\)\s*$/);
  return norm(m ? m[1] : line);
}

export function parsePrositPage(text: string): PrositPage {
  const lines = text.replace(/\r/g, "").split("\n");
  const find = (from: number, test: (h: string) => boolean) => {
    for (let i = from; i < lines.length; i++) if (test(headingOf(lines[i]))) return i;
    return -1;
  };

  const iObj = find(0, (h) => h === "objectifs d'apprentissage" || h === "acquis d'apprentissage vises" || h === "aav");
  const iSujet = find(Math.max(0, iObj), (h) => h === "sujet" || h === "enonce");
  const iRes = find(Math.max(0, iSujet), (h) => h === "ressources pour les etudiants" || h === "ressources");
  const iEnd = iRes >= 0 ? find(iRes + 1, (h) => /^(evaluation|corbeille|modalite|exercice redactionnel|precedent|suivant)\b/.test(h)) : -1;
  // Titre de la page (« 5-Boucle PBL ») juste au-dessus des objectifs ; le menu liste aussi les autres boucles.
  const numero = (iObj > 0 ? lines.slice(Math.max(0, iObj - 3), iObj) : lines)
    .map((l) => l.match(/^\s*(\d+)\s*-\s*Boucle PBL\s*$/i)?.[1])
    .filter(Boolean)
    .pop();

  if (iSujet < 0 && iObj < 0) {
    // Pas de structure reconnue : repli ligne par ligne.
    const aav = lines.filter((l) => AAV_LINE.test(l)).map((l) => l.trim());
    const parsed = parseBulkSources(lines.filter((l) => HAS_URL.test(l) || !AAV_LINE.test(l)).join("\n"));
    const sources = parsed.sources.filter((s) => s.kind !== "prive");
    const enonce = lines
      .filter((l) => !AAV_LINE.test(l) && !HAS_URL.test(l))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return { enonce, aav, sources, warnings: [...parsed.warnings.filter((w) => !w.startsWith("Page privée")), "Page non reconnue : vérifie l'énoncé, les AAV et les sources détectés."], numero };
  }

  const aav = iObj >= 0 ? lines.slice(iObj + 1, iSujet > iObj ? iSujet : undefined).filter((l) => AAV_LINE.test(l) || (l.trim() && !LINK_LINE.test(l) && !HAS_URL.test(l))).map((l) => l.trim()) : [];

  const enonceLines = iSujet >= 0 ? lines.slice(iSujet + 1, iRes > iSujet ? iRes : undefined) : [];
  const enonce = enonceLines
    .filter((l) => !LINK_LINE.test(l))
    .map((l) => l.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const resText = iRes >= 0 ? lines.slice(iRes, iEnd > iRes ? iEnd : undefined).join("\n") : "";
  const parsed = parseBulkSources(resText);
  // Les pages Scenari restantes (navigation, corrigés en PDF) demandent une connexion : inutiles à l'IA.
  const sources = parsed.sources.filter((s) => s.kind !== "prive");
  const warnings = parsed.warnings.filter((w) => !w.startsWith("Page privée"));
  if (!enonce) warnings.push("Énoncé non trouvé après « Sujet » : colle-le dans le champ Énoncé.");
  if (!aav.length) warnings.push("Aucun AAV trouvé sous « Objectifs d'apprentissage ».");
  return { enonce, aav, sources, warnings, numero };
}
