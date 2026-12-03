import type { Content, DocType, ListItem } from "../schema";
import { ALLER_TEMPLATE, RETOUR_TEMPLATE, allFields, coerceContent, getTemplate, tidyRetourPlan } from "../templates";
import { formatHypotheses } from "./hypotheses";
import { formatPlanList, parsePoint } from "./plan";
import { splitAavItems } from "../list-ops";
import { cleanMultiline, cleanText, normalizeSpaces, textKey } from "./text";

export { parsePlanText, parsePoint, formatPlanList, hasPlanContent, type ElementPlan } from "./plan";
export { formatHypotheses } from "./hypotheses";
export { cleanText, similarity, stripMarkdown, fixCapitals, normalizeSpaces } from "./text";

/** Champs où le **gras** en ligne est une fonctionnalité voulue (texte de synthèse rédigé à la main). */
const KEEP_BOLD = new Set(["syntheseIntro"]);

/**
 * Titres de rubrique connus (sections, regroupements des styles Classique / Rapport, sous-titres) :
 * un paragraphe qui n'est qu'un de ces titres est un reste d'import (ex. « Analyser le besoin. »).
 */
const STRONG_TITLES = new Set(
  [
    ...[ALLER_TEMPLATE, RETOUR_TEMPLATE].flatMap((t) => t.sections.map((s) => s.title)),
    "Prendre connaissance de la situation et clarifier",
    "Analyser le besoin",
    "Recherche des pistes de solution",
    "Prosit aller",
    "Prosit retour",
    "Prosit retour / CER",
  ].map((t) => textKey(t)),
);
/** Libellés et alias : ne comptent comme titre que s'ils en ont la forme (numérotés, ou finis par « . » / « : »). */
const WEAK_TITLES = new Set(
  [...[ALLER_TEMPLATE, RETOUR_TEMPLATE].flatMap((t) => t.sections.flatMap((s) => [...(s.aliases ?? []), ...s.fields.map((f) => f.label)])), "Problème"].map((t) =>
    textKey(t),
  ),
);

/** Ligne qui n'est qu'un titre de rubrique (éventuellement numéroté « II. » / « 1) » et terminé par « . » ou « : »). */
export function isTitleLine(line: string, opts: { strict?: boolean } = {}): boolean {
  const numbered = /^\s*(?:[IVXLC]+|\d+)\s*[.)]?\s+/.test(line);
  const punctuated = /[.:]\s*$/.test(line);
  const k = textKey(line.replace(/^\s*(?:[IVXLC]+|\d+)\s*[.)]?\s+/, "").replace(/[.:]\s*$/, ""));
  if (!k) return false;
  // strict (éléments de liste) : un mot clé « Contexte » reste un mot clé, seul « Contexte : » / « II. Contexte » est un titre
  if (opts.strict && !numbered && !punctuated) return false;
  return STRONG_TITLES.has(k) || ((numbered || punctuated) && WEAK_TITLES.has(k));
}

function formatTextField(v: string, keepBold: boolean): string {
  const lines = v.split(/\r?\n/).filter((l) => !isTitleLine(l));
  return cleanMultiline(lines.join("\n"), { keepBold });
}

function formatPlainList(items: ListItem[], withDetail: boolean): ListItem[] {
  return items
    .filter((i) => !(isTitleLine(i.text, { strict: true }) && !i.detail?.trim() && !i.blocks?.length))
    .map((i) => {
      const out: ListItem = { ...i };
      // numéro en tête (« [3] » : importance d'un AAV) conservé — ailleurs, « [n] » est une citation retirée
      const lead = /^\s*(\[\d{1,2}\])\s*/.exec(i.text);
      const body = cleanText((lead ? i.text.slice(lead[0].length) : i.text).replace(/\s*\n\s*/g, " "));
      out.text = lead ? (body ? `${lead[1]} ${body}` : lead[1]) : body;
      if (i.detail !== undefined) {
        const d = cleanMultiline(i.detail);
        if (d) out.detail = d;
        else delete out.detail;
      }
      // champ à définitions : « terme : définition » tapé dans le texte → séparé (terme court uniquement)
      if (withDetail && !out.detail) {
        const p = parsePoint(out.text);
        if (p.label) {
          out.text = p.label;
          out.detail = p.texte;
        }
      }
      return out;
    })
    .filter((i) => i.text || i.detail || i.blocks?.length);
}

/** AAV : « [n] » d'importance gardé en tête, le reste nettoyé comme une liste simple. */
function formatAav(items: ListItem[]): ListItem[] {
  return splitAavItems(items).map((i) => {
    const m = i.text.match(/^\s*(\[\d{1,2}\])\s*(.*)$/s);
    if (!m) return formatPlainList([i], false)[0] ?? i;
    const [cleaned] = formatPlainList([{ ...i, text: m[2] }], false);
    return cleaned ? { ...cleaned, text: `${m[1]} ${cleaned.text}`.trim() } : { ...i, text: m[1] };
  });
}

/**
 * Formateur déterministe d'un prosit (aller ou retour) : fonction pure, sans réseau ni IA.
 * Même entrée → même sortie ; appliquer deux fois ne change plus rien (idempotent).
 */
export function formatProsit(content: Content, type: DocType): Content {
  const tpl = getTemplate(type);
  const out = coerceContent(tpl, content);
  for (const f of allFields(tpl)) {
    const v = out[f.key];
    if (f.kind === "role") {
      out[f.key] = typeof v === "string" ? normalizeSpaces(v.replace(/\s*\n\s*/g, " ")) : "";
    } else if (f.kind === "text") {
      out[f.key] = typeof v === "string" ? formatTextField(v, KEEP_BOLD.has(f.key)) : "";
    } else if (Array.isArray(v)) {
      let items = v;
      if (f.plan) items = formatPlanList(items, f.key === "realisation" ? "realisation" : "etude");
      // AAV : l'importance « [3] » en tête n'est pas une référence de citation, elle est gardée ;
      // le statut (acquis ou non) est celui choisi par l'étudiant, sans autre traitement
      else if (f.key === "objectifs") items = formatAav(items);
      else if (f.status) items = formatHypotheses(formatPlainList(items, false));
      // pistes de l'aller (pas de statut ni de justification) : symboles retirés et doublons fusionnés,
      // « hypothèse → précision » reste sur une seule ligne
      else if (f.key === "pistes")
        items = formatHypotheses(formatPlainList(items, false)).map(({ status: _s, detail, ...it }) => (detail ? { ...it, text: `${it.text} → ${detail}` } : it));
      else items = formatPlainList(items, !!f.detail);
      out[f.key] = items;
    }
  }
  return type === "retour" ? tidyRetourPlan(out) : out;
}

/** Nombre de rubriques modifiées par la mise en forme (pour le message affiché). */
export function countChanges(before: Content, after: Content): number {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  let n = 0;
  for (const k of keys) if (JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null)) n++;
  return n;
}
