import { describe, expect, it } from "vitest";
import { cleanUrl, mergeLinks, parseBulkSources, searchDomains } from "@/lib/sources";

const SCENARI = "https://scenari.cesi.fr/scenari/cas/Diffusion_PGE_FISA_INFO_A3_-_SI_et_securite_-_ETU/Assemblage_Securite.html#";

// Bloc tel qu'il est copié depuis la page Scenari du bloc « SI et sécurité ».
const PASTE = `[Ressources pour les étudiants](${SCENARI})
[Cybersécurité](${SCENARI})

* [Guide d'hygiène informatique ANSSI (42 mesures)](https://messervices.cyber.gouv.fr/guides/guide-dhygiene-informatique?utm_source=chatgpt.com)
* [Cybermalveillance.gouv.fr](https://cyber.gouv.fr/?utm_source=chatgpt.com)
https://www.cnil.fr/fr/securite-des-donnees-les-mesures-dhygiene-pour-proteger-votre-systeme-dinformation
https://www.fortinet.com/fr/resources/cyberglossary/types-of-cyber-attacks

[Firewall](${SCENARI})

* Technique de l’ingénieur- ARTICLE DE RÉFÉRENCE | Réf : TE7550 v2 Pare-feu -
[Couteau suisse de la sécurité informatique Auteur(s) : Maryline LAURENT](https://www.techniques-ingenieur.fr/base-documentaire/technologies-de-l-information-th9/securite-des-si-organisation-dans-l-entreprise-et-legislation-42458210/audits-de-securite-h5130/)
Fortinet - Définition du pare-feu : Qu’est-ce qu’un pare-feu réseau ?
https://www.fortinet.com/fr/resources/cyberglossary/firewall
Vidéo Firewall : comprendre l'essentiel en 7 minutes
https://www.youtube.com/watch?v=6Swt51w3EjY&t=40s

[DMZ](${SCENARI})

* [Qu'est-ce qu'une DMZ ? Check Point](https://www.checkpoint.com/fr/cyber-hub/network-security/what-is-firewall/what-is-a-dmz-firewall/?utm_source=chatgpt.com)
* [Qu'est-ce qu'une DMZ ? Fortinet](https://www.fortinet.com/resources/cyberglossary/what-is-dmz?utm_source=chatgpt.com)
* ANSSI- Recommandations pour choisir des pare-feux maîtrisés dans les zones exposées à Internet
https://cyber.gouv.fr/publications/recommandations-pour-choisir-des-pare-feux-maitrises-dans-les-zones-exposees-internet
Chapitre 2
* TECHTARGET-DMZ in networking
[What is a DMZ in Networking? (techtarget.com)](https://www.techtarget.com/searchsecurity/definition/DMZ)
* Vidéo Cookie Connecté La DMZ expliquée en dessins (4 mn)
https://www.youtube.com/watch?v=mY-TvNXFHl0

[Journalisation Windows](${SCENARI})
https://learn.microsoft.com/fr-fr/shows/inside/event-viewer
[RGPD](${SCENARI})
[Mesures d’hygiène pour protéger un SI - CNIL](https://www.cnil.fr/fr/securite-des-donnees-les-mesures-dhygiene-pour-proteger-votre-systeme-dinformation?utm_source=chatgpt.com)
[DMZ](${SCENARI})

* ANSSI- Recommandations pour choisir des pare-feux maîtrisés dans les zones exposées à Internet
https://cyber.gouv.fr/publications/recommandations-pour-choisir-des-pare-feux-maitrises-dans-les-zones-exposees-internet
Chapitre 2

* TECHTARGET-DMZ in networking
[What is a DMZ in Networking? (techtarget.com)](https://www.techtarget.com/searchsecurity/definition/DMZ)
* Vidéo Cookie Connecté La DMZ expliquée en dessins (4 mn)
https://www.youtube.com/watch?v=mY-TvNXFHl0a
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
    expect(urls).toContain("https://cyber.gouv.fr/");
  });

  it("donne aux URL nues le libellé de la ligne du dessus", () => {
    expect(find("cyberglossary/firewall").title).toBe("Fortinet - Définition du pare-feu : Qu’est-ce qu’un pare-feu réseau ?");
    expect(find("6Swt51w3EjY").title).toBe("Vidéo Firewall : comprendre l'essentiel en 7 minutes");
    expect(find("pare-feux-maitrises").title).toBe("ANSSI- Recommandations pour choisir des pare-feux maîtrisés dans les zones exposées à Internet");
    expect(find("techniques-ingenieur").title).toContain("TE7550");
    expect(find("techniques-ingenieur").title).toContain("Couteau suisse");
    expect(find("techtarget").title).toBe("TECHTARGET-DMZ in networking — What is a DMZ in Networking? (techtarget.com)");
  });

  it("rattache « Chapitre 2 » à la source qui précède et classe par catégorie", () => {
    expect(find("pare-feux-maitrises").note).toBe("Chapitre 2");
    expect(find("pare-feux-maitrises").category).toBe("DMZ");
    expect(find("cyberglossary/firewall").category).toBe("Firewall");
    expect(find("event-viewer").category).toBe("Journalisation Windows");
    expect(r.categories).toEqual(["Ressources pour les étudiants", "Cybersécurité", "Firewall", "DMZ", "Journalisation Windows", "RGPD"]);
  });

  it("repère la vidéo en double avec une faute de frappe et le libellé trompeur", () => {
    expect(urls.filter((u) => u.includes("mY-TvNXFHl0"))).toEqual(["https://www.youtube.com/watch?v=mY-TvNXFHl0"]);
    expect(r.warnings.some((w) => w.includes("mY-TvNXFHl0a") && w.includes("faute de frappe"))).toBe(true);
    expect(r.warnings.some((w) => w.includes("Cybermalveillance.gouv.fr") && w.includes("cyber.gouv.fr"))).toBe(true);
  });

  it("classe les sources par type", () => {
    expect(find("youtube").kind).toBe("youtube");
    expect(find("techniques-ingenieur").kind).toBe("payant");
    expect(find("cnil").kind).toBe("web");
  });

  it("donne les domaines pour le filtre de recherche (sans vidéo ni page privée)", () => {
    const d = searchDomains(r.sources);
    expect(d).toContain("learn.microsoft.com");
    expect(d).toContain("cyber.gouv.fr");
    expect(d).toContain("fortinet.com");
    expect(d).not.toContain("youtube.com");
    expect(new Set(d).size).toBe(d.length);
  });
});

describe("cleanUrl / mergeLinks", () => {
  it("normalise une vidéo youtu.be", () => {
    expect(cleanUrl("https://youtu.be/6Swt51w3EjY?utm_source=x")).toBe("https://www.youtube.com/watch?v=6Swt51w3EjY");
  });
  it("fusionne sans doublon et complète un titre manquant", () => {
    const merged = mergeLinks([{ url: "https://www.cnil.fr/fr/page" }], [{ url: "https://cnil.fr/fr/page/", title: "CNIL" }, { url: "https://a.fr/" }]);
    expect(merged).toEqual([{ url: "https://www.cnil.fr/fr/page", title: "CNIL" }, { url: "https://a.fr/" }]);
  });
});
