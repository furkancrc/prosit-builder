/** Sections de la génération du retour (partagé entre l'interface et le serveur). */
export const GEN_SECTIONS = ["relecture", "definitions", "hypotheses", "etudes", "realisations", "tests"] as const;
export type GenSection = (typeof GEN_SECTIONS)[number];

export const SECTION_LABELS: Record<GenSection, string> = {
  relecture: "Relecture des textes du groupe",
  definitions: "Définitions",
  hypotheses: "Hypothèses",
  etudes: "Études",
  realisations: "Réalisation",
  tests: "Tests",
};
