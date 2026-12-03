import { describe, expect, it } from "vitest";
import { cleanUrl, mergeLinks, parseBulkSources, searchDomains } from "@/lib/sources";

const SCENARI = "https://scenari.cesi.fr/scenari/cas/Exemple_fictif/boucle5.html#";

// Bloc fictif, à la forme d'une copie de page Scenari.
const PASTE = `[Ressources pour les étudiants](${SCENARI})
[Généralités](${SCENARI})

* [Guide des réseaux locaux](https://guides.example.org/reseaux-locaux?utm_source=chatgpt.com)
* [Portail-securite.example.net](https://securite.example.org/?utm_source=chatgpt.com)
https://donnees.example.org/obligations-acces-public
https://constructeur.example.com/panorama-des-pannes

[Wi-Fi](${SCENARI})

* Technique de l’ingénieur- ARTICLE DE RÉFÉRENCE | Réf : EX0000 v1 Réseaux sans fil -
[Réseaux sans fil Auteur(s) : Exemple FICTIF](https://www.techniques-ingenieur.fr/base-documentaire/exemple-fictif/)
Constructeur - Définition : Qu’est-ce qu’un point d’accès ?
https://constructeur.example.com/glossaire/point-acces
Vidéo Wi-Fi : comprendre les canaux en 7 minutes
https://www.youtube.com/watch?v=exemple0001&t=40s

[VLAN](${SCENARI})

* [Qu'est-ce qu'un VLAN ? Cours](https://cours.example.org/vlan/definition?utm_source=chatgpt.com)
* [Qu'est-ce qu'un VLAN ? Constructeur](https://constructeur.example.com/glossaire/vlan?utm_source=chatgpt.com)
* Recommandations pour choisir des pare-feux dans un petit réseau
https://securite.example.org/publications/pare-feux-maitrises-petit-reseau
Chapitre 2
* ENCYCLOPEDIE-VLAN in networking
[What is a VLAN? (encyclopedie.example.net)](https://encyclopedie.example.net/definition/vlan)
* Vidéo Chaîne Exemple Les VLAN expliqués en dessins (4 mn)
https://www.youtube.com/watch?v=exemple0002

[Journalisation Windows](${SCENARI})
https://documentation.example.org/event-viewer
[Obligations](${SCENARI})
[Accès public : les obligations](https://donnees.example.org/obligations-acces-public?utm_source=chatgpt.com)
[VLAN](${SCENARI})

* Recommandations pour choisir des pare-feux dans un petit réseau
https://securite.example.org/publications/pare-feux-maitrises-petit-reseau
Chapitre 2

* ENCYCLOPEDIE-VLAN in networking
[What is a VLAN? (encyclopedie.example.net)](https://encyclopedie.example.net/definition/vlan)
* Vidéo Chaîne Exemple Les VLAN expliqués en dessins (4 mn)
https://www.youtube.com/watch?v=exemple0002a
`;

describe("parseBulkSources", () => {
  const r = parseBulkSources(PASTE);
  const urls = r.sources.map((s) => s.url);
  const find = (part: string) => r.sources.find((s) => s.url.includes(part))!;

  it("garde chaque source une seule fois et ignore les liens de catégorie Scenari", () => {
    expect(urls).toHaveLength(13);
    expect(urls.some((u) => u.includes("scenari"))).toBe(false);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("retire les paramètres utm", () => {
    expect(urls.some((u) => u.includes("utm_"))).toBe(false);
    expect(urls).toContain("https://securite.example.org/");
  });

  it("donne aux URL nues le libellé de la ligne du dessus", () => {
    expect(find("glossaire/point-acces").title).toBe("Constructeur - Définition : Qu’est-ce qu’un point d’accès ?");
    expect(find("exemple0001").title).toBe("Vidéo Wi-Fi : comprendre les canaux en 7 minutes");
    expect(find("pare-feux-maitrises").title).toBe("Recommandations pour choisir des pare-feux dans un petit réseau");
    expect(find("techniques-ingenieur").title).toContain("EX0000");
    expect(find("techniques-ingenieur").title).toContain("Réseaux sans fil");
    expect(find("encyclopedie").title).toBe("ENCYCLOPEDIE-VLAN in networking — What is a VLAN? (encyclopedie.example.net)");
  });

  it("rattache « Chapitre 2 » à la source qui précède et classe par catégorie", () => {
    expect(find("pare-feux-maitrises").note).toBe("Chapitre 2");
    expect(find("pare-feux-maitrises").category).toBe("VLAN");
    expect(find("glossaire/point-acces").category).toBe("Wi-Fi");
    expect(find("event-viewer").category).toBe("Journalisation Windows");
    expect(r.categories).toEqual(["Ressources pour les étudiants", "Généralités", "Wi-Fi", "VLAN", "Journalisation Windows", "Obligations"]);
  });

  it("repère la vidéo en double avec une faute de frappe et le libellé trompeur", () => {
    expect(urls.filter((u) => u.includes("exemple0002"))).toEqual(["https://www.youtube.com/watch?v=exemple0002"]);
    expect(r.warnings.some((w) => w.includes("exemple0002a") && w.includes("faute de frappe"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("Portail-securite.example.net") && w.includes("securite.example.org"))).toBe(true);
  });

  it("classe les sources par type", () => {
    expect(find("youtube").kind).toBe("youtube");
    expect(find("techniques-ingenieur").kind).toBe("payant");
    expect(find("donnees.example.org").kind).toBe("web");
  });

  it("donne les domaines pour le filtre de recherche (sans vidéo ni page privée)", () => {
    const d = searchDomains(r.sources);
    expect(d).toContain("documentation.example.org");
    expect(d).toContain("securite.example.org");
    expect(d).toContain("constructeur.example.com");
    expect(d).not.toContain("youtube.com");
    expect(new Set(d).size).toBe(d.length);
  });
});

describe("cleanUrl / mergeLinks", () => {
  it("normalise une vidéo youtu.be", () => {
    expect(cleanUrl("https://youtu.be/exemple0001?utm_source=x")).toBe("https://www.youtube.com/watch?v=exemple0001");
  });
  it("fusionne sans doublon et complète un titre manquant", () => {
    const merged = mergeLinks([{ url: "https://www.example.org/fr/page" }], [{ url: "https://example.org/fr/page/", title: "Exemple" }, { url: "https://a.fr/" }]);
    expect(merged).toEqual([{ url: "https://www.example.org/fr/page", title: "Exemple" }, { url: "https://a.fr/" }]);
  });
});
