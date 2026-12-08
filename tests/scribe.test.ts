import { describe, expect, it } from "vitest";
import { isScribe } from "@/lib/scribe";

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
