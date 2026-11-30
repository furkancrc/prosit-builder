/**
 * Fonctions de texte pures utilisées par la génération du retour : similarité, nettoyage et corrections
 * typographiques déterministes (aucune IA ici).
 */

/** Texte comparable : minuscules, sans accents ni ponctuation, espaces simples. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Distance de Levenshtein (deux lignes de la matrice). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** Similarité de 0 à 1 : 1 − distance / longueur la plus grande. */
export function levenshteinRatio(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - levenshtein(a, b) / max;
}

/** Similarité de Jaccard sur les mots normalisés (doublons d'hypothèses ou d'éléments). */
export function jaccard(a: string, b: string): number {
  const A = new Set(normalize(a).split(" ").filter(Boolean));
  const B = new Set(normalize(b).split(" ").filter(Boolean));
  if (!A.size && !B.size) return 1;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

export const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** Retire un bloc de raisonnement <think>…</think> (modèles qui raisonnent à voix haute). */
export function stripThink(s: string): string {
  return s.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^[\s\S]*<\/think>/i, "");
}

/** Extrait le premier objet JSON d'une réponse (blocs ```json tolérés). */
export function extractJson(s: string): unknown {
  const t = stripThink(s).trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : t;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("réponse sans objet JSON");
  return JSON.parse(body.slice(start, end + 1));
}

const SYMBOLS = /[✔◐✘✓✗✅❌⚠]/g;

/** Retire markdown, citations [1] / [web:1], symboles de statut et sauts de ligne parasites. */
export function cleanGenerated(s: string): string {
  return s
    .replace(/\[(?:web:)?\d+(?:[,\s]+(?:web:)?\d+)*\]/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*#+\s*/gm, "")
    .replace(SYMBOLS, "")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/[ \t ]{2,}/g, " ")
    .trim();
}

/** Majuscules accentuées en début de phrase (« Etude » → « Étude », « A cause » → « À cause »). */
export function fixAccentedCaps(s: string): string {
  const START = String.raw`(^|[.!?:]\s+|[«"(]\s*)`;
  return s
    .replace(new RegExp(START + "E(?=(tude|tudes|tape|tapes|tat|tats|cole|quipe|quipes|lément|léments|valuer|viter|chec|crire|lectrique|nergie|change|changes|criture|tablir|ventuel|ventuelle|galement|xécut)\\b)", "g"), "$1É")
    .replace(new RegExp(START + "A (?=[a-zàâçéèêëîïôûùüÿœ])", "g"), "$1À ");
}

/** Espaces : une seule, et une espace avant « : ; ? ! » (typographie française), sauf dans les URL et heures. */
export function fixSpaces(s: string): string {
  return s
    .replace(/[ \t ]{2,}/g, " ")
    .replace(/(\S)[  ]*([;:!?])(?=\s|$)/g, (_m, before: string, p: string) => `${before} ${p}`)
    .replace(/\s+([,.])(?=\s|$)/g, "$1")
    .trim();
}

/** Corrections déterministes appliquées à tout texte généré. */
export function polish(s: string): string {
  return fixSpaces(fixAccentedCaps(cleanGenerated(s)));
}

export const PARTIAL_PREFIX = "C'est partiellement vrai : ";

/** Justification d'une hypothèse partielle : commence toujours par « C'est partiellement vrai : ». */
export function withPartialPrefix(justification: string): string {
  const t = justification.trim();
  if (/^c['’]est partiellement vrai\b/i.test(t)) return t.replace(/^c['’]est partiellement vrai\s*[:,.]?\s*/i, PARTIAL_PREFIX);
  return PARTIAL_PREFIX + t.charAt(0).toLowerCase() + t.slice(1);
}

/**
 * Correction d'orthographe d'un texte du groupe : acceptée seulement si le texte reste très proche
 * de l'original (similarité ≥ 0,85), sinon on garde l'original.
 */
export function acceptCorrection(original: string, corrected: string | undefined, threshold = 0.85): { text: string; rejected: boolean } {
  const c = corrected?.trim();
  if (!c || c === original.trim()) return { text: original, rejected: false };
  if (levenshteinRatio(original.trim(), c) < threshold) return { text: original, rejected: true };
  return { text: c, rejected: false };
}

/** Empreinte courte et stable (FNV-1a 32 bits) d'une chaîne. */
export function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * Définition renvoyée par l'IA : elle recopie parfois la ligne d'entrée (« motsInconnus:abc | DMZ | … »),
 * l'identifiant et/ou le terme se retrouvaient alors dans le document. On les retire.
 */
export function stripDefinitionEcho(def: string, terme: string): string {
  let s = def.trim().replace(/^[A-Za-z]+:[\w-]+\s*\|\s*/, "");
  const t = terme.trim();
  if (t && normalize(s.slice(0, t.length)) === normalize(t)) {
    const rest = s.slice(t.length).replace(/^\s*(?:[|:–—-])\s*/, "");
    if (rest !== s.slice(t.length) && rest) s = rest;
  }
  return s.trim();
}
