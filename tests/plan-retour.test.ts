import { describe, expect, it } from "vitest";
import { isManualPlan } from "@/lib/ai/gen/item";
import { formatProsit } from "@/lib/format";
import type { Content, ListItem } from "@/lib/schema";
import { mergeAllerIntoRetour } from "@/lib/templates";

const titles = ["1 Lister les apps à conteneuriser", "2 Conteneuriser une application", "3 Mettre en place un système d’alerte", "4 Choisir une solution de supervision"];
const items = (texts: string[]): ListItem[] => texts.map((text, i) => ({ id: `r${i}`, text, level: 0 }));
const real = (c: Content) => c.realisation as ListItem[];

describe("plan d'action du retour", () => {
  const stale: ListItem[] = items(titles).map((it, i) => (i === 0 ? { ...it, description: titles.slice(1).join("\n") } : it));

  it("retire la description qui recopie les autres titres : l'élément redevient à développer", () => {
    const [first] = real(mergeAllerIntoRetour({ realisation: items(titles) }, { realisation: stale }).content);
    expect(first.description).toBeUndefined();
    expect(isManualPlan(first)).toBe(false);
  });
  it("garde une vraie description", () => {
    const mine = [{ ...items(titles)[0], description: "On liste les applications." }, ...items(titles).slice(1)];
    expect(real(mergeAllerIntoRetour({}, { realisation: mine }).content)[0].description).toBe("On liste les applications.");
  });
  it("remet la réalisation dans l'ordre des numéros, sous-éléments compris", () => {
    const aller = [...items([titles[2], titles[0]]), { id: "s", text: "sous-partie", level: 1 }, { id: "d", text: titles[1], level: 0 }];
    const order = [titles[0], "sous-partie", titles[1], titles[2]];
    expect(real(mergeAllerIntoRetour({ realisation: aller }, {}).content).map((i) => i.text)).toEqual(order);
    expect(real(formatProsit({ realisation: items([titles[1], titles[0]]) }, "retour")).map((i) => i.text)).toEqual([titles[0], titles[1]]);
  });
  it("ne touche pas à l'ordre si un élément n'est pas numéroté, ni à l'aller", () => {
    const mixed = [titles[1], "Documenter", titles[0]];
    expect(real(mergeAllerIntoRetour({ realisation: items(mixed) }, {}).content).map((i) => i.text)).toEqual(mixed);
    expect(real(formatProsit({ realisation: items([titles[1], titles[0]]) }, "aller")).map((i) => i.text)).toEqual([titles[1], titles[0]]);
  });
});

describe("AAV enregistrés en un seul bloc", () => {
  it("sont séparés à la mise en forme (aperçu et export), en gardant leur importance", () => {
    const bloc = "[2] Décrire la virtualisation et la conteneurisation [2] Reconnaître les protocoles (SNMP) et structures (MIB) [3] Expérimenter la conteneurisation (Docker)";
    const once = formatProsit({ objectifs: [{ id: "a", text: bloc, level: 0 }] }, "retour");
    expect((once.objectifs as ListItem[]).map((i) => i.text)).toEqual([
      "[2] Décrire la virtualisation et la conteneurisation",
      "[2] Reconnaître les protocoles (SNMP) et structures (MIB)",
      "[3] Expérimenter la conteneurisation (Docker)",
    ]);
    expect(formatProsit(once, "retour")).toEqual(once);
  });
});
