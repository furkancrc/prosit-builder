import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parsePrositPage } from "@/lib/prosit-page";

const page = fs.readFileSync(path.join(__dirname, "fixtures", "scenari-boucle5.txt"), "utf8");

describe("parsePrositPage (Ctrl+A sur la page Scenari)", () => {
  const r = parsePrositPage(page);

  it("garde les AAV tels quels, avec leur importance", () => {
    expect(r.aav).toEqual([
      "[2] Expliquer le principe des réseaux virtuels (VLAN)",
      "[4] Analyser les causes d'un réseau saturé",
      "[3] Configurer un point d'accès Wi-Fi",
      "[5] Concevoir une architecture réseau segmentée",
      "[1] Citer les règles d'hébergement d'un accès public",
    ]);
  });

  it("extrait l'énoncé sans la navigation ni le lien « Énoncé »", () => {
    expect(r.enonce.startsWith("Prosit : Le Wi-Fi des Tilleuls")).toBe(true);
    expect(r.enonce).toContain("Médiathèque des Tilleuls");
    expect(r.enonce).toContain("un accès ouvert au public.");
    expect(r.enonce).not.toMatch(/https?:|Cadrage du bloc|Ressources pour les étudiants/);
  });

  it("garde uniquement les sources de la partie Ressources", () => {
    const urls = r.sources.map((s) => s.url);
    expect(urls).toHaveLength(8); // le lien sur les obligations revient deux fois
    expect(urls.some((u) => u.includes("scenari"))).toBe(false); // navigation, catégories, corrigé PDF privé
    expect(r.sources.find((s) => s.url.includes("event-viewer"))!.category).toBe("Journalisation Windows");
    expect(r.sources.find((s) => s.url.includes("pare-feux-maitrises"))!.note).toBe("Chapitre 2");
    expect(r.numero).toBe("5");
  });

  it("se rabat sur un découpage ligne par ligne si la page n'est pas reconnue", () => {
    const f = parsePrositPage("[3] Configurer un pare-feu\nUne PME veut ouvrir un portail web.\nhttps://cyber.gouv.fr/");
    expect(f.aav).toEqual(["[3] Configurer un pare-feu"]);
    expect(f.enonce).toBe("Une PME veut ouvrir un portail web.");
    expect(f.sources.map((s) => s.url)).toEqual(["https://cyber.gouv.fr/"]);
  });
});
