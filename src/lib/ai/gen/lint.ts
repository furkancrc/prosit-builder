import { cleanGenerated, jaccard, normalize, wordCount } from "./text";

/** Mots trop génériques pour dire si une sous-partie est traitée (verbes de consigne, « principe »…). */
const STOP = new Set(
  "les des une pour avec dans sur par aux est sont mise mettre place faire comprendre savoir comment lister tester definir identifier analyser etudier differentes differents principe fonctionnement notion".split(
    " ",
  ),
);
/** Équivalents courants : un terme anglais et sa traduction comptent pour le même mot. */
const SYNONYMS: [string, string][] = [
  ["pare feu", "firewall"],
  ["pare feux", "firewall"],
  ["logiciel malveillant", "malware"],
  ["rancongiciel", "ransomware"],
  ["hameconnage", "phishing"],
];
const withSynonyms = (s: string) => SYNONYMS.reduce((acc, [fr, en]) => (acc.includes(fr) ? `${acc} ${en}` : acc), s);

/**
 * Contrôles déterministes du contenu renvoyé par l'IA, avant de l'écrire dans le prosit.
 * Une erreur déclenche une seule relance de l'élément ; si elle persiste, autoFix corrige ce qui peut l'être.
 */

export interface GenPoint {
  label: string;
  text: string;
}
export interface GenTable {
  intro?: string | null;
  entetes: string[];
  lignes: string[][];
}
export interface GenElement {
  description: string;
  points?: GenPoint[] | null;
  tableau?: GenTable | null;
  etapes?: string[] | null;
  interet?: string | null;
}
export type ElementKind = "etude" | "realisation";

/** Commandes et code interdits dans les étapes et les points (on décrit des consoles, pas des scripts). */
export const FORBIDDEN: { re: RegExp; label: string }[] = [
  { re: /\b(Get|Set|New|Add|Remove|Install|Enable|Disable|Start|Stop|Invoke|Import|Export|Test|Restart)-[A-Z]\w+/, label: "cmdlet PowerShell" },
  { re: /\b(icacls|wbadmin|dsquery|dsadd|netsh|robocopy|xcopy|gpupdate|gpresult|diskpart|vssadmin|reg (add|delete|query)|sc (config|start|stop)|net (use|share|user|localgroup))\b/i, label: "commande CMD" },
  { re: /`/, label: "code entre backticks" },
  { re: /\$\w+/, label: "variable de script" },
  { re: /(^|\s)(PS [A-Z]:\\|PS>|C:\\>)/, label: "invite de commande" },
  { re: /\bHK(LM|CU|EY_LOCAL_MACHINE|EY_CURRENT_USER)\b/, label: "chemin de registre" },
];

const MARKDOWN: { re: RegExp; label: string }[] = [
  { re: /\*\*|__/, label: "gras markdown" },
  { re: /(^|\n)\s*#{1,6}\s/, label: "titre markdown" },
  { re: /\[(web:)?\d+\]/, label: "référence [n]" },
];
const SYMBOLS = /[✔◐✘✓✗]/;

export function textIssues(where: string, s: string | null | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  for (const m of MARKDOWN) if (m.re.test(s)) out.push(`${where} : ${m.label} interdit`);
  if (SYMBOLS.test(s)) out.push(`${where} : symbole ✔ ◐ ✘ interdit dans le texte`);
  return out;
}

export function commandIssues(where: string, s: string): string[] {
  return FORBIDDEN.filter((f) => f.re.test(s)).map((f) => `${where} : ${f.label} interdit (décrire la console et le chemin de menu)`);
}

export function tableIssues(t: GenTable | null | undefined): string[] {
  if (!t) return [];
  const out: string[] = [];
  const n = t.entetes.length;
  if (n < 2 || n > 5) out.push(`tableau : ${n} colonnes (2 à 5 attendues)`);
  if (!t.lignes.length) out.push("tableau : aucune ligne");
  if (t.lignes.length > 8) out.push(`tableau : ${t.lignes.length} lignes (8 au plus)`);
  t.lignes.forEach((l, i) => {
    if (l.length !== n) out.push(`tableau : la ligne ${i + 1} a ${l.length} cellules au lieu de ${n}`);
  });
  for (const cell of [...t.entetes, ...t.lignes.flat(), t.intro ?? ""]) out.push(...textIssues("tableau", cell));
  return out;
}

/** Erreurs d'un élément du plan (liste vide = valide). */
export function lintElement(el: GenElement, kind: ElementKind): string[] {
  const out: string[] = [];
  if (!el.description?.trim()) out.push("description manquante");
  out.push(...textIssues("description", el.description), ...textIssues("intérêt", el.interet));
  const points = el.points ?? [];
  if (kind === "etude" && (points.length < 3 || points.length > 5)) out.push(`${points.length} points (3 à 5 attendus)`);
  if (kind === "realisation" && points.length > 5) out.push(`${points.length} points (5 au plus)`);
  points.forEach((p, i) => {
    if (wordCount(p.label) > 5) out.push(`point ${i + 1} : libellé de ${wordCount(p.label)} mots (5 au plus)`);
    out.push(...textIssues(`point ${i + 1}`, `${p.label} ${p.text}`), ...commandIssues(`point ${i + 1}`, `${p.label} ${p.text}`));
  });
  const steps = el.etapes ?? [];
  if (kind === "realisation" && (steps.length < 3 || steps.length > 10)) out.push(`${steps.length} étapes (3 à 10 attendues)`);
  steps.forEach((s, i) => out.push(...textIssues(`étape ${i + 1}`, s), ...commandIssues(`étape ${i + 1}`, s)));
  out.push(...tableIssues(el.tableau));
  if (el.interet && /^\s*intérêt\s*:/i.test(el.interet)) out.push("intérêt : ne pas écrire « Intérêt : »");
  return out;
}

/** Retire les doublons d'une liste de textes (similarité de Jaccard ≥ seuil). */
export function dedupe<T>(items: T[], text: (t: T) => string, threshold = 0.8): { kept: T[]; removed: T[] } {
  const kept: T[] = [];
  const removed: T[] = [];
  for (const it of items) {
    const t = text(it);
    if (!normalize(t)) continue;
    if (kept.some((k) => jaccard(text(k), t) >= threshold)) removed.push(it);
    else kept.push(it);
  }
  return { kept, removed };
}

/**
 * Corrige ce qui peut l'être sans IA : markdown et citations retirés, étapes / points contenant une commande
 * supprimés, nombre de points et d'étapes ramené aux bornes, lignes de tableau complétées ou coupées.
 * Renvoie l'élément corrigé et la liste de ce qui a été fait (pour « Points à vérifier »).
 */
export function autoFix(el: GenElement, kind: ElementKind): { el: GenElement; notes: string[] } {
  const notes: string[] = [];
  const hasCommand = (s: string) => FORBIDDEN.some((f) => f.re.test(s));

  let points = (el.points ?? []).map((p) => ({ label: cleanGenerated(p.label), text: cleanGenerated(p.text) })).filter((p) => p.text);
  const withCmd = points.filter((p) => hasCommand(`${p.label} ${p.text}`));
  if (withCmd.length) notes.push(`${withCmd.length} point(s) supprimé(s) car ils contenaient une commande`);
  points = points.filter((p) => !hasCommand(`${p.label} ${p.text}`));
  points = points.map((p) => (wordCount(p.label) > 5 ? { ...p, label: p.label.split(/\s+/).slice(0, 5).join(" ") } : p));
  const dp = dedupe(points, (p) => `${p.label} ${p.text}`);
  if (dp.removed.length) notes.push(`${dp.removed.length} point(s) en double supprimé(s)`);
  points = dp.kept;
  if (points.length > 5) {
    notes.push(`points ramenés de ${points.length} à 5`);
    points = points.slice(0, 5);
  }
  if (kind === "etude" && points.length < 3) notes.push(`seulement ${points.length} point(s) : à compléter`);

  let steps = (el.etapes ?? []).map(cleanGenerated).filter(Boolean);
  const stepsCmd = steps.filter(hasCommand);
  if (stepsCmd.length) notes.push(`${stepsCmd.length} étape(s) supprimée(s) car elles contenaient une commande`);
  steps = steps.filter((s) => !hasCommand(s));
  if (steps.length > 10) {
    notes.push(`étapes ramenées de ${steps.length} à 10`);
    steps = steps.slice(0, 10);
  }
  if (kind === "realisation" && steps.length < 3) notes.push(`seulement ${steps.length} étape(s) : à compléter`);

  let tableau = el.tableau ?? null;
  if (tableau) {
    const entetes = tableau.entetes.map(cleanGenerated).slice(0, 5);
    if (entetes.length < 2) {
      notes.push("tableau retiré (moins de 2 colonnes)");
      tableau = null;
    } else {
      const n = entetes.length;
      const lignes = tableau.lignes
        .map((l) => {
          const cells = l.map(cleanGenerated).slice(0, n);
          while (cells.length < n) cells.push("");
          return cells;
        })
        .filter((l) => l.some(Boolean))
        .slice(0, 8);
      if (tableau.lignes.some((l) => l.length !== n)) notes.push("tableau : lignes incomplètes complétées par des cellules vides");
      if (tableau.lignes.length > 8) notes.push("tableau : ramené à 8 lignes");
      tableau = lignes.length ? { intro: tableau.intro ? cleanGenerated(tableau.intro) : null, entetes, lignes } : null;
    }
  }

  return {
    el: {
      description: cleanGenerated(el.description ?? ""),
      points: points.length ? points : null,
      tableau,
      etapes: steps.length ? steps : null,
      interet: el.interet ? cleanGenerated(el.interet).replace(/^intérêt\s*:\s*/i, "") : null,
    },
    notes,
  };
}

/**
 * Sous-parties prévues par le groupe et absentes de l'élément généré : une sous-partie est traitée si la
 * bonne part (40 %) de ses mots significatifs se retrouvent dans la description, un point, une étape ou le tableau.
 */
export function coverageIssues(el: GenElement, subParts: string[]): string[] {
  const pool = withSynonyms(normalize(
    [
      el.description,
      ...(el.points ?? []).map((p) => `${p.label} ${p.text}`),
      ...(el.etapes ?? []),
      ...(el.tableau ? [...el.tableau.entetes, ...el.tableau.lignes.flat()] : []),
    ].join(" "),
  ));
  const words = new Set(pool.split(" "));
  const has = (w: string) => words.has(w) || (w.length > 5 && pool.includes(w.slice(0, -1)));
  return subParts
    .filter((s) => {
      const ws = withSynonyms(normalize(s))
        .split(" ")
        .filter((w) => w.length >= 4 && !STOP.has(w));
      if (!ws.length) return false;
      return ws.filter(has).length / ws.length < 0.4;
    })
    .map((s) => `sous-partie du groupe non traitée : « ${s} »`);
}
