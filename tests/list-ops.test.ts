import { describe, expect, it } from "vitest";
import { moveItem, moveSibling, pasteAav, shiftLevel, splitAav } from "@/lib/list-ops";
import type { ListItem } from "@/lib/schema";

const L = (spec: string): ListItem[] =>
  spec.split(",").map((s) => {
    const level = s.length - s.trimStart().length;
    return { id: s.trim(), text: s.trim(), level };
  });
const show = (items: ListItem[]) => items.map((i) => " ".repeat(i.level) + i.id).join(",");

describe("opérations sur les listes", () => {
  const base = L("a, a1, a2,b,c, c1");

  it("déplace un élément avec ses sous-éléments vers le bas", () => {
    expect(show(moveItem(base, 0, 3))).toBe("b,a, a1, a2,c, c1");
  });
  it("déplace vers le haut", () => {
    expect(show(moveItem(base, 4, 0))).toBe("c, c1,a, a1, a2,b");
  });
  it("refuse de déposer un élément dans son propre sous-arbre", () => {
    expect(moveItem(base, 0, 1)).toBe(base);
  });
  it("un sous-élément déplacé en tête redevient niveau 0", () => {
    expect(show(moveItem(base, 1, 0))).toBe("a1,a, a2,b,c, c1");
  });
  it("indente / désindente avec le sous-arbre", () => {
    expect(show(shiftLevel(base, 3, 1))).toBe("a, a1, a2, b,c, c1");
    expect(show(shiftLevel(base, 0, 1))).toBe(show(base)); // premier élément : impossible
    expect(show(shiftLevel(L("a, b,  c"), 1, -1))).toBe("a,b, c");
  });
  it("monte / descend parmi les frères", () => {
    expect(show(moveSibling(base, 3, -1))).toBe("b,a, a1, a2,c, c1");
    expect(show(moveSibling(base, 1, 1))).toBe("a, a2, a1,b,c, c1");
    expect(moveSibling(base, 2, 1)).toBe(base); // dernier enfant
  });
});

describe("collage des AAV", () => {
  const aav = ["[2] Décrire la virtualisation", "[2] Reconnaître les protocoles (SNMP)", "[5] Proposer une supervision"];

  it("sépare un AAV par ligne, sans puces ni lignes vides", () => {
    expect(splitAav(`• ${aav[0]}\r\n\r\n${aav[1]}\n${aav[2]}\n`)).toEqual(aav);
  });
  it("sépare à chaque « [n] » quand tout est sur une ligne", () => {
    expect(splitAav(aav.join(" "))).toEqual(aav);
  });
  it("remplit l'élément vide puis ajoute les suivants, en gardant le reste de la liste", () => {
    const items: ListItem[] = [{ id: "a", text: "", level: 0, status: "partial" }, { id: "z", text: "fin", level: 0 }];
    const res = pasteAav(items, 0, 0, 0, aav.join("\n"))!;
    expect(res.items.map((i) => i.text)).toEqual([...aav, "fin"]);
    expect(res.items[0].id).toBe("a");
    expect(res.items[0].status).toBe(items[0].status);
    expect(res.lastId).toBe(res.items[2].id);
  });
  it("conserve le texte déjà saisi comme un élément à part", () => {
    const res = pasteAav([{ id: "a", text: "[1] Déjà là", level: 0 }], 0, 11, 11, aav.join("\n"))!;
    expect(res.items.map((i) => i.text)).toEqual(["[1] Déjà là", ...aav]);
  });
  it("laisse le collage normal pour un seul AAV", () => {
    expect(pasteAav([{ id: "a", text: "", level: 0 }], 0, 0, 0, `${aav[0]}\n`)).toBeNull();
  });
});
