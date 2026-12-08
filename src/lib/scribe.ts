import type { ListItem } from "./schema";

const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length > 1);

/** Le scribe indiqué dans les rôles est-il l'auteur du prosit ? « Furkan » ou « Furkan C. » pour « Ciraci Furkan ». */
export function isScribe(scribe: string, auteur: string): boolean {
  const mine = new Set(words(auteur));
  const named = words(scribe);
  return named.length > 0 && named.every((w) => mine.has(w));
}

export interface ScribeGroup {
  /** Champ du prosit retour. */
  key: string;
  title: string;
  /** Propriété de l'élément où va la prise de notes. */
  prop: "detail" | "description";
  placeholder: string;
  newLabel: string;
  status?: boolean;
}

export const SCRIBE_GROUPS: ScribeGroup[] = [
  { key: "motsCles", title: "Mots clés", prop: "detail", placeholder: "Définition donnée par le groupe…", newLabel: "Autre mot clé" },
  { key: "motsInconnus", title: "Mots inconnus", prop: "detail", placeholder: "Définition donnée par le groupe…", newLabel: "Autre mot inconnu" },
  { key: "contraintes", title: "Contraintes", prop: "detail", placeholder: "Explication…", newLabel: "Autre contrainte" },
  { key: "pistes", title: "Pistes de solution", prop: "detail", placeholder: "Pourquoi, d’après le groupe…", newLabel: "Autre piste", status: true },
  { key: "etude", title: "Études", prop: "description", placeholder: "Ce qui a été dit…", newLabel: "Autre notion à étudier" },
  { key: "notions", title: "Autres notions", prop: "detail", placeholder: "Explication…", newLabel: "Nouvelle notion" },
];

export const patchItem = (items: ListItem[], id: string, patch: Partial<ListItem>) => items.map((i) => (i.id === id ? { ...i, ...patch } : i));
