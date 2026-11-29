import { describe, expect, it } from "vitest";
import { mapScroll } from "@/lib/scroll-sync";

describe("mapScroll", () => {
  // aperçu : en-tête 0, rubriques 1 à 3 ; formulaire : mêmes rubriques, plus hautes
  const preview = [{ nav: 0, top: 0 }, { nav: 1, top: 200 }, { nav: 2, top: 600 }, { nav: 3, top: 700 }];
  const form = [{ nav: 0, top: 0 }, { nav: 1, top: 400 }, { nav: 2, top: 1400 }, { nav: 3, top: 1900 }];

  it("garde l'avancée dans la rubrique", () => {
    expect(mapScroll(preview, 1000, 0, form, 2500)).toEqual({ y: 0, nav: 0 });
    expect(mapScroll(preview, 1000, 200, form, 2500)).toEqual({ y: 400, nav: 1 });
    expect(mapScroll(preview, 1000, 400, form, 2500)).toEqual({ y: 900, nav: 1 }); // à mi-chemin de la rubrique 1
    expect(mapScroll(preview, 1000, 650, form, 2500)).toEqual({ y: 1650, nav: 2 });
  });

  it("va jusqu'à la fin du formulaire en bas de l'aperçu", () => {
    expect(mapScroll(preview, 1000, 1000, form, 2500)).toEqual({ y: 2500, nav: 3 });
    expect(mapScroll(preview, 1000, 5000, form, 2500)).toEqual({ y: 2500, nav: 3 }); // au-delà : borné
  });

  it("ignore une rubrique masquée dans l'aperçu : le formulaire la parcourt avec la précédente", () => {
    const hidden = [{ nav: 0, top: 0 }, { nav: 1, top: 200 }, { nav: 3, top: 700 }]; // rubrique 2 vide, non affichée
    expect(mapScroll(hidden, 1000, 450, form, 2500)).toEqual({ y: 1150, nav: 1 }); // milieu de 1 → milieu de 1 + 2 (400 → 1900)
  });

  it("renvoie null sans rubrique commune", () => {
    expect(mapScroll([{ nav: 9, top: 0 }], 100, 10, form, 2500)).toBeNull();
  });
});
