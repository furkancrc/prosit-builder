import { describe, expect, it } from "vitest";
import type { ListItem } from "@/lib/schema";
import { applyNotes, isScribe, parseNotes } from "@/lib/scribe";

describe("scribe", () => {
  it("reconnaît l'auteur par son prénom", () => {
    expect(isScribe("Furkan", "Ciraci Furkan")).toBe(true);
    expect(isScribe("furkan c.", "Furkan CIRACI")).toBe(true);
    expect(isScribe("Zoé", "Martin Zoe")).toBe(true);
  });
  it("ignore un autre scribe ou un champ vide", () => {
    expect(isScribe("Camille", "Ciraci Furkan")).toBe(false);
    expect(isScribe("", "Ciraci Furkan")).toBe(false);
    expect(isScribe("Furkan", "")).toBe(false);
  });
});

describe("texte collé", () => {
  const teams = [
    "Routeur",
    "Équipement qui relie des réseaux.",
    "Exemple : relier deux sites.",
    "Pare-feu",
    "Filtre le trafic entre deux zones.",
    "B. Tableau récapitulatif",
    "\u00a0",
    "Équipement",
    "\t",
    "Couche",
    "",
    "",
    "Routeur",
    "\t",
    "3",
  ].join("\r\n");

  it("découpe les termes et garde le tableau", () => {
    expect(parseNotes(teams, [])).toEqual([
      { title: "Routeur", body: "Équipement qui relie des réseaux.\nExemple : relier deux sites." },
      { title: "Pare-feu", body: "Filtre le trafic entre deux zones." },
      { title: "Tableau récapitulatif", body: "", rows: [["Équipement", "Couche"], ["Routeur", "3"]] },
    ]);
  });

  it("remplit la notion du même nom et met le reste dans les autres notions", () => {
    let n = 0;
    const content = { motsCles: [{ id: "a", text: "Routeur", level: 0, detail: "Déjà noté." }] };
    const { patch, filled, added } = applyNotes(content, teams, () => `n${n++}`);
    expect(filled).toEqual(["Routeur"]);
    expect(added).toEqual(["Pare-feu", "Tableau récapitulatif"]);
    expect((patch.motsCles as ListItem[])[0].detail).toBe("Déjà noté.\nÉquipement qui relie des réseaux.\nExemple : relier deux sites.");
    expect((patch.notions as ListItem[])[1].blocks?.[0]).toMatchObject({ type: "table", header: true });
  });

  it("accepte « Terme : définition » pour un terme connu", () => {
    expect(parseNotes("VLAN : réseau logique.", ["VLAN"])).toEqual([{ title: "VLAN", body: "réseau logique." }]);
  });
});
