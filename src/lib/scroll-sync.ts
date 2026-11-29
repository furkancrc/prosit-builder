/**
 * Défilement synchronisé entre le formulaire et l'aperçu : chaque colonne est découpée en rubriques
 * (entrée de navigation n°, position de son début) ; une position dans l'une correspond à la même
 * avancée dans la même rubrique de l'autre. Fonction pure, testée sans navigateur.
 */
export interface Anchor {
  /** Entrée de navigation : 0 = en-tête, i + 1 = rubrique i du gabarit. */
  nav: number;
  /** Position du début de la rubrique dans sa colonne (px depuis le haut du contenu). */
  top: number;
}

export interface Mapped {
  /** Position correspondante dans l'autre colonne. */
  y: number;
  /** Rubrique en cours de lecture. */
  nav: number;
}

/**
 * @param from    rubriques de la colonne qui défile (l'aperçu)
 * @param fromEnd fin du contenu de cette colonne
 * @param y       position lue dans cette colonne
 * @param to      rubriques de l'autre colonne (le formulaire)
 * @param toEnd   fin du contenu de l'autre colonne
 *
 * Seules les rubriques présentes dans les deux colonnes comptent : l'aperçu du retour masque les
 * rubriques vides, le formulaire garde tout ; la rubrique masquée est parcourue avec la précédente.
 */
export function mapScroll(from: Anchor[], fromEnd: number, y: number, to: Anchor[], toEnd: number): Mapped | null {
  const pairs = from
    .map((f) => ({ f, t: to.find((t) => t.nav === f.nav) }))
    .filter((p): p is { f: Anchor; t: Anchor } => !!p.t)
    .sort((a, b) => a.f.top - b.f.top);
  if (!pairs.length) return null;
  let i = 0;
  for (let k = 0; k < pairs.length; k++) if (pairs[k].f.top <= y) i = k;
  const a = pairs[i];
  const b = pairs[i + 1];
  const fromStop = b ? b.f.top : fromEnd;
  const toStop = b ? b.t.top : toEnd;
  const span = fromStop - a.f.top;
  const p = span > 0 ? Math.min(1, Math.max(0, (y - a.f.top) / span)) : 0;
  return { y: a.t.top + p * (toStop - a.t.top), nav: a.f.nav };
}
