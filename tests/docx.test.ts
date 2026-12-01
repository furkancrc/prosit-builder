import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildDocx } from "@/lib/docx/builder";
import { importDocx, importFromXml } from "@/lib/docx/import";
import { buildDocModel } from "@/lib/doc-model";
import { DEFAULT_SETTINGS, type Content, type ListItem, type Meta } from "@/lib/schema";

const meta: Meta = {
  nom: "Prosit aller Stats OS - 1",
  theme: "Stats OS : Clefs de Performance",
  numero: "1",
  bloc: "SI et Sécurité 2026-27",
  date: "2026-11-17",
  auteur: "Dupont Jean",
  groupe: "FISA A3",
  lien: "",
};

const li = (text: string, level = 0) => ({ id: Math.random().toString(36).slice(2), text, level });

const content: Content = {
  roleAnimateur: "Alice",
  roleSecretaire: "Bruno",
  roleScribe: "Furkan",
  roleGestionnaire: "Bruno",
  motsCles: [li("Statistiques descriptives"), li("Switch & Routeur <L3>")],
  contexte: "Emma est stagiaire…\nDeuxième paragraphe.",
  probleme: "Comment analyser statistiquement les données ?",
  contraintes: [li("Données sur 24 h")],
  livrables: [li("Script Python d'analyse"), li("Seuils de vigilance")],
  generalisation: "Statistiques descriptives",
  pistes: [li("Calculer moyenne, médiane, écart-type")],
  etude: [li("Lecture des documents")],
  realisation: [li("Charger le CSV"), li("Lister les colonnes", 1), li("Nettoyer", 1), li("Tracer les graphiques")],
};

async function unzip(buf: Buffer) {
  const zip = await JSZip.loadAsync(buf);
  const read = async (p: string) => (await zip.file(p)?.async("string")) ?? "";
  const find = (re: RegExp) => Object.keys(zip.files).find((f) => re.test(f));
  return { zip, read, find };
}

describe("buildDocx (modèle Boucle PBL)", () => {
  it("reproduit la structure du modèle", async () => {
    const buf = await buildDocx({ meta, type: "aller", content, settings: DEFAULT_SETTINGS });
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const { read, find } = await unzip(buf);
    const doc = await read("word/document.xml");

    expect(doc).toContain("PROSIT ALLER");
    expect(doc).toContain('w:fill="000000"'); // bandeau noir
    expect(doc).toContain("Boucle PBL : Stats OS : Clefs de Performance");
    expect(doc).toContain('w:fill="FFE600"'); // bloc titre / repères à la couleur d'accent
    expect(doc).toContain("RÔLES");
    expect(doc).toContain("Animateur : Alice");
    for (const t of ["MOTS CLÉS", "CONTEXTE", "PROBLÉMATIQUE", "CONTRAINTES", "LIVRABLES", "GÉNÉRALISATION", "PISTES DE SOLUTION", "PLAN D’ACTION"]) {
      expect(doc, t).toContain(t);
    }
    expect(doc).toMatch(/>VIII <\/w:t>/); // numéro romain de la 8e section
    expect(doc).toContain('w:color w:val="EE85A0"'); // numéros en rose
    expect(doc).toContain("Études :");
    expect(doc).toContain("Switch &amp; Routeur &lt;L3&gt;");
    expect(doc).toContain("Prosit n° 1");
    expect(doc).toContain("17/11/2026");
    expect(doc).toContain('w:w="11906"'); // A4

    const numbering = await read("word/numbering.xml");
    expect(numbering).toContain('w:val="■"');
    expect(numbering).toContain("EE85A0");

    const header = find(/word\/header\d*\.xml/);
    const h = header ? await read(header) : "";
    expect(h).toContain("CESI");
    expect(h).toContain("_ÉCOLE D&apos;INGÉNIEURS");
    const footer = find(/word\/footer\d*\.xml/);
    const f = footer ? await read(footer) : "";
    expect(f).toContain("PROSIT  _  ");
    expect(f).toContain("PAGE");
  });

  it("applique la police et les couleurs des réglages", async () => {
    const buf = await buildDocx({
      meta,
      type: "aller",
      content,
      settings: { ...DEFAULT_SETTINGS, docFont: "Calibri", accentColor: "#22C55E", docSecondaryColor: "#111111" },
    });
    const { read } = await unzip(buf);
    const doc = await read("word/document.xml");
    expect(doc).toContain('w:ascii="Calibri"');
    expect(doc).toContain('w:fill="22C55E"');
    expect(doc).not.toContain("EE85A0");
  });

  it("le prosit retour exporte définitions, surlignages, images, tableaux et se ré-importe", async () => {
    // PNG 1×1 valide
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const assets = new Map([
      ["img-a", { type: "png" as const, mime: "image/png", width: 1, height: 1, data: png }],
      ["img-b", { type: "png" as const, mime: "image/png", width: 1, height: 1, data: png }],
    ]);
    const retour: Content = {
      ...content,
      motsCles: [{ ...li("Accès"), detail: "Possibilité d’utiliser une ressource" }, li("CPU")],
      motsInconnus: [{ ...li("NAS"), detail: "Stockage relié au réseau" }],
      pistes: [
        { ...li("Segmentation réseau"), status: "valid", detail: "Confirmé par le schéma" },
        { ...li("DHCP mal paramétré"), status: "partial", blocks: [{ id: "t1", type: "text", text: "C'est partiellement vrai." }] },
        { ...li("Rôles par adresse IP"), status: "invalid" },
      ],
      etude: [
        {
          ...li("Réaliser le schéma du SI"),
          blocks: [
            { id: "i1", type: "images", columns: 1, images: [{ assetId: "img-a", caption: "Schéma Packet Tracer" }] },
            { id: "i2", type: "images", columns: 2, images: [{ assetId: "img-a", caption: "Étoile" }, { assetId: "img-b", caption: "Bus" }] },
            { id: "tb", type: "table", header: true, rows: [["Composante", "Exemples"], ["Matériel", "postes, serveurs"]] },
          ],
        },
        li("Rappel des rôles"),
      ],
      questions: [{ ...li("Qu’est-ce qu’un SI ?"), detail: "Voir au-dessus" }],
      objectifs: [{ ...li("[3] Schématiser le SI"), status: "valid" }, { ...li("[4] Cartographie"), status: "partial" }],
    };
    const buf = await buildDocx({ meta, type: "retour", content: retour, settings: DEFAULT_SETTINGS, assets });
    const { read, zip } = await unzip(buf);
    const doc = await read("word/document.xml");
    expect(doc).toContain("PROSIT RETOUR");
    expect(doc).toContain("PROSIT RETOUR / CER");
    expect(doc).toContain(">Mot clé<"); // mots clés en tableau (format CER)
    expect(doc).toMatch(/MOTS CLÉS[\s\S]*>Accès<[\s\S]*MOTS INCONNUS[\s\S]*>Mot inconnu<[\s\S]*>NAS<[\s\S]*CONTEXTE/); // tableau séparé
    expect(doc).toContain(">Possibilité d’utiliser une ressource<");
    expect(doc).toContain('w:fill="9BE89B"'); // surlignage vert
    expect(doc).toContain('w:fill="FFC870"'); // orange
    expect(doc).toContain('w:fill="FF8A8A"'); // rouge
    expect(doc).toContain("Partiellement validée"); // légende
    expect(doc).toContain("QUESTIONS DU TUTEUR");
    expect(doc).toMatch(/>X <\/w:t>[\s\S]*?AAV/);
    expect(doc).toContain("Schéma Packet Tracer");
    expect(doc).toContain("<w:drawing>");
    expect(Object.keys(zip.files).filter((f) => f.startsWith("word/media/")).length).toBeGreaterThanOrEqual(1);

    // ré-import : définitions, statuts, paragraphes, images et tableau retrouvés
    let n = 0;
    const back = await importDocx(buf, "retour", () => `asset-${++n}`);
    type It = { text: string; detail?: string; status?: string; blocks?: { type: string; columns?: number; images?: { caption: string }[]; rows?: string[][]; text?: string }[] };
    const get = (k: string) => back.content[k] as It[];
    expect(get("motsCles").map((i) => [i.text, i.detail])).toEqual([
      ["Accès", "Possibilité d’utiliser une ressource"],
      ["CPU", undefined],
    ]);
    expect(get("motsInconnus").map((i) => [i.text, i.detail])).toEqual([["NAS", "Stockage relié au réseau"]]);
    expect(get("pistes").map((i) => [i.text, i.status])).toEqual([
      ["Segmentation réseau", "valid"],
      ["DHCP mal paramétré", "partial"],
      ["Rôles par adresse IP", "invalid"],
    ]);
    expect(get("pistes")[1].blocks?.[0]).toMatchObject({ type: "text", text: "C'est partiellement vrai." });
    const blocks = get("etude")[0].blocks ?? [];
    expect(blocks.map((b) => b.type)).toEqual(["images", "images", "table"]);
    expect(blocks[0].images?.[0].caption).toBe("Schéma Packet Tracer");
    expect(blocks[1]).toMatchObject({ columns: 2 });
    expect(blocks[1].images?.map((i) => i.caption)).toEqual(["Étoile", "Bus"]);
    expect(blocks[2].rows).toEqual([["Composante", "Exemples"], ["Matériel", "postes, serveurs"]]);
    expect(get("etude").map((i) => i.text)).toEqual(["Réaliser le schéma du SI", "Rappel des rôles"]);
    expect(get("questions").map((i) => [i.text, i.detail])).toEqual([["Qu’est-ce qu’un SI ?", "Voir au-dessus"]]);
    // AAV : « [n] » = importance, conservé ; statut coloré validé / partiel / non validé
    expect(get("objectifs").map((i) => [i.text, i.status])).toEqual([
      ["[3] Schématiser le SI", "valid"],
      ["[4] Cartographie", "partial"],
    ]);
    expect(doc.match(/Partiellement validée/g)).toHaveLength(1); // légende des pistes
    expect(doc).toMatch(/Partiellement validé <[\s\S]*\[3\] Schématiser le SI/); // légende des AAV, au masculin
  });

  it("l'aller n'exporte ni définitions ni statuts", async () => {
    const c: Content = { ...content, pistes: [{ ...li("Piste"), status: "valid", detail: "x" }] };
    const doc = await (await unzip(await buildDocx({ meta, type: "aller", content: c, settings: DEFAULT_SETTINGS }))).read("word/document.xml");
    expect(doc).not.toContain("2E7D32");
    expect(doc).not.toContain("Partiellement validée");
  });

  it("est ré-importable (docx → champs)", async () => {
    const buf = await buildDocx({ meta, type: "aller", content, settings: DEFAULT_SETTINGS });
    const res = await importDocx(buf);
    expect(res.type).toBe("aller");
    expect(res.meta.numero).toBe("1");
    expect(res.meta.theme).toBe(meta.theme);
    for (const k of ["roleAnimateur", "roleSecretaire", "roleScribe", "roleGestionnaire", "contexte", "probleme", "generalisation"]) {
      expect(res.content[k], k).toBe(content[k]);
    }
    const strip = (v: unknown) => (v as { text: string; level: number }[]).map(({ text, level }) => ({ text, level }));
    for (const k of ["motsCles", "contraintes", "livrables", "pistes", "etude"]) {
      expect(strip(res.content[k]), k).toEqual(strip(content[k]));
    }
    // plan d'action : les sous-éléments reviennent dans l'élément parent (étapes / points), comme après formatProsit
    const real = res.content.realisation as ListItem[];
    expect(real.map((i) => i.text)).toEqual(["Charger le CSV", "Tracer les graphiques"]);
    expect([...(real[0].etapes ?? []), ...(real[0].points ?? []).map((p) => p.texte)]).toEqual(["Lister les colonnes", "Nettoyer"]);
  });
});

const p = (style: string, text: string, num?: { id: number; lvl: number }) =>
  `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${
    num ? `<w:numPr><w:ilvl w:val="${num.lvl}"/><w:numId w:val="${num.id}"/></w:numPr>` : ""
  }</w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const doc = (paras: string[]) => `<w:document><w:body>${paras.join("")}</w:body></w:document>`;
const t = (r: { content: Content }, k: string) => (r.content[k] as { text: string; level: number }[]).map((i) => [i.text, i.level]);

describe("import du format « Boucle PBL » (titres en tableau, puces ■ en texte)", () => {
  const xml = doc([
    p("", "PROSIT ALLER"),
    p("", "Boucle PBL : Stats OS : Clefs de Performance"),
    p("", "RÔLES"),
    p("", "■ Animateur : Alice"),
    p("", "■ Gestionnaire du temps : Bruno"),
    p("", "I MOTS CLEES "),
    p("", "■ CPU"),
    p("", "■ Python"),
    p("", "II CONTEXTE"),
    p("", "Emma est stagiaire."),
    p("", "III PROBLEMATIQUE"),
    p("", "Comment analyser ?"),
    p("", "IV CONTRAINTE"),
    p("", "■ Données sur 24 h"),
    p("", "V LIVRABLE"),
    p("", "■ Script Python"),
    p("", "VI GENERALISATION"),
    p("", "Statistiques descriptives"),
    p("", "VII PISTE DE SOLUTIONS"),
    p("", "■ Calculer la moyenne"),
    p("", "VIII PLAN D'ACTION"),
    p("", "Études :"),
    p("", "■ Lecture des documents"),
    p("", "Réalisation :"),
    p("", "■ Charger le CSV"),
  ]);

  it("retrouve rôles, rubriques et métadonnées", () => {
    const r = importFromXml(xml);
    expect(r.type).toBe("aller");
    expect(r.meta.theme).toBe("Stats OS : Clefs de Performance");
    expect(r.content.roleAnimateur).toBe("Alice");
    expect(r.content.roleGestionnaire).toBe("Bruno");
    expect(t(r, "motsCles")).toEqual([["CPU", 0], ["Python", 0]]);
    expect(r.content.contexte).toBe("Emma est stagiaire.");
    expect(r.content.probleme).toBe("Comment analyser ?");
    expect(t(r, "contraintes")).toEqual([["Données sur 24 h", 0]]);
    expect(t(r, "livrables")).toEqual([["Script Python", 0]]);
    expect(r.content.generalisation).toBe("Statistiques descriptives");
    expect(t(r, "pistes")).toEqual([["Calculer la moyenne", 0]]);
    expect(t(r, "etude")).toEqual([["Lecture des documents", 0]]);
    expect(t(r, "realisation")).toEqual([["Charger le CSV", 0]]);
  });
});

describe("import de l'ancien format (styles Titre 1 / Titre 2)", () => {
  const xml = doc([
    p("Titre", "Prosit  Aller n° 3"),
    p("Titre1", "Prendre connaissance de la situation et clarifier "),
    p("Titre2", "Mots inconnus :"),
    p("Paragraphedeliste", "Routeur", { id: 24, lvl: 0 }),
    p("Titre2", "Contexte :"),
    p("", "Une PME."),
    p("Titre1", "Analyser le besoin"),
    p("Titre2", "P roblème :"),
    p("", "Comment faire ?"),
    p("Titre2", "Livrables :"),
    p("", "1.   Inventaire"),
    p("", "3 .Schéma (packet tracer)"),
    p("Titre1", "Généralisation "),
    p("Paragraphedeliste", "Représentation du SI", { id: 24, lvl: 0 }),
    p("Titre1", "Recherche des pistes de solution"),
    p("Paragraphedeliste", "Segmentation", { id: 24, lvl: 0 }),
    p("Titre1", "Plan d’action"),
    p("Titre2", "Etude :", { id: 18, lvl: 0 }),
    p("Paragraphedeliste", "Comprendre un SI", { id: 2, lvl: 1 }),
    p("Titre2", "Réalisation :"),
    p("Paragraphedeliste", "Inventaire", { id: 24, lvl: 0 }),
    p("Paragraphedeliste", "Lister", { id: 2, lvl: 1 }),
  ]);

  it("retrouve les rubriques malgré espaces, accents et numérotation manuelle", () => {
    const r = importFromXml(xml);
    expect(r.type).toBe("aller");
    expect(r.meta.numero).toBe("3");
    expect(t(r, "motsInconnus")).toEqual([["Routeur", 0]]);
    expect(r.content.contexte).toBe("Une PME.");
    expect(r.content.probleme).toBe("Comment faire ?");
    expect(t(r, "livrables")).toEqual([["Inventaire", 0], ["Schéma (packet tracer)", 0]]);
    expect(r.content.generalisation).toBe("Représentation du SI");
    expect(t(r, "pistes")).toEqual([["Segmentation", 0]]);
    expect(t(r, "etude")).toEqual([["Comprendre un SI", 0]]);
    expect(t(r, "realisation")).toEqual([["Inventaire", 0]]);
    const inv = (r.content.realisation as ListItem[])[0];
    expect([...(inv.etapes ?? []), ...(inv.points ?? []).map((p) => p.texte)]).toEqual(["Lister"]);
  });
});

describe("import : titres de regroupement en texte simple", () => {
  it("« Analyser le besoin. » n'est pas rangé dans le contexte", () => {
    const xml = doc([
      p("Titre", "Prosit aller n° 2"),
      p("Titre2", "Contexte :"),
      p("", "Une PME."),
      p("", "Analyser le besoin."),
      p("Titre2", "Problématique :"),
      p("", "Comment faire ?"),
    ]);
    const r = importFromXml(xml);
    expect(r.content.contexte).toBe("Une PME.");
    expect(r.content.probleme).toBe("Comment faire ?");
  });
});

describe("buildDocModel", () => {
  it("numérote les sections sauf Rôles et signale les champs vides", () => {
    const m = buildDocModel(meta, "aller", {});
    const sections = m.blocks.filter((b) => b.kind === "section");
    expect(sections).toHaveLength(10);
    expect(sections[0]).toMatchObject({ title: "RÔLES", num: undefined });
    expect(sections[9]).toMatchObject({ num: "IX" });
    expect(m.blocks.some((b) => b.kind === "empty")).toBe(true);
    expect(m.title).toBe("Boucle PBL : Stats OS : Clefs de Performance");
    expect(m.info).toContain("17/11/2026");
  });
});

describe("import d'un retour détaillé (justifications et plan structuré en retrait)", () => {
  // paragraphe de liste sans puce, en retrait de 720 (justification, description, intérêt)
  const ind = (text: string) => `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="720"/></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`;
  const xml = doc([
    p("", "Prosit retour n° 3"),
    p("", "Recherche des pistes de solution."),
    p("ListParagraph", "✔ L'accès se met en place via des GPO", { id: 6, lvl: 0 }),
    ind("Les GPO montent les lecteurs réseau."),
    p("ListParagraph", "◐ Il faut deux serveurs", { id: 6, lvl: 0 }),
    ind("Pas obligatoire : un seul serveur suffit."),
    p("", "Plan d'action."),
    p("", "Études :"),
    p("ListParagraph", "Définir la méthode AGDLP", { id: 6, lvl: 0 }),
    ind("Méthode recommandée par Microsoft."),
    p("ListParagraph", "A (Accounts) : les comptes", { id: 6, lvl: 1 }),
    ind("Règles de calcul :"),
    p("ListParagraph", "Cumul : les droits s'additionnent", { id: 6, lvl: 1 }),
    ind("Intérêt : un seul groupe à modifier."),
    p("", "Réalisation :"),
    p("ListParagraph", "Créer les dossiers partagés", { id: 6, lvl: 0 }),
    p("ListParagraph", "Préparer le serveur", { id: 9, lvl: 0 }),
    p("ListParagraph", "Créer l'arborescence", { id: 9, lvl: 0 }),
  ]);
  const formats = new Map([
    ["6:0", "bullet"],
    ["6:1", "bullet"],
    ["9:0", "decimal"],
  ]);

  it("rattache la justification à l'hypothèse et reconstruit les éléments du plan", () => {
    const r = importFromXml(xml, undefined, new Map(), new Map(), formats);
    expect(r.type).toBe("retour");
    expect((r.content.pistes as ListItem[]).map((i) => [i.status, i.text, i.detail])).toEqual([
      ["valid", "L'accès se met en place via des GPO", "Les GPO montent les lecteurs réseau."],
      ["partial", "Il faut deux serveurs", "Pas obligatoire : un seul serveur suffit."],
    ]);
    const [agdlp] = r.content.etude as ListItem[];
    expect(agdlp).toMatchObject({
      text: "Définir la méthode AGDLP",
      description: "Méthode recommandée par Microsoft.",
      points: [{ label: "A (Accounts)", texte: "Les comptes" }, { label: "Règles de calcul", texte: "" }, { label: "Cumul", texte: "Les droits s'additionnent" }],
      interet: "un seul groupe à modifier.",
    });
    expect(r.content.realisation).toEqual([expect.objectContaining({ text: "Créer les dossiers partagés", etapes: ["Préparer le serveur", "Créer l'arborescence"] })]);
  });
});

describe("import d'un plan d'action écrit à la main dans Word", () => {
  // « Prosit Aller -5.docx » : tous les éléments du plan sont au niveau 1 d'une même liste (numId 2, ilvl 1)
  const flat = doc([
    p("Titre1", "Plan d’action"),
    p("Titre2", "Etude :"),
    p("Paragraphedeliste", "Se renseigner sur la DMZ et comment l’implémenter ", { id: 2, lvl: 1 }),
    p("Paragraphedeliste", "Comprendre le fonctionnement du FireWall (logiciel, matériel, installation)", { id: 2, lvl: 1 }),
    p("Paragraphedeliste", "Lister les différentes menaces", { id: 2, lvl: 1 }),
    p("Paragraphedeliste", "Comprendre le principe de la RGPD ", { id: 2, lvl: 1 }),
    p("Titre2", "Réalisation :"),
    p("Paragraphedeliste", "Mettre en place le firewall", { id: 2, lvl: 1 }),
    p("Paragraphedeliste", "Mettre en place une DMZ", { id: 2, lvl: 1 }),
    p("Paragraphedeliste", "Tester la sécurité mise en place", { id: 2, lvl: 1 }),
  ]);
  const items = (r: { content: Content }, k: string) => r.content[k] as { text: string; etapes?: string[]; points?: unknown[] }[];

  it("sans puces ni numérotation : chaque ligne est un élément du plan", () => {
    const plain = doc([
      p("Titre1", "Plan d’action"),
      p("Titre2", "Etude :"),
      p("Normal", "Comprendre Docker et le principe de conteneurisation"),
      p("Normal", "Comprendre les images"),
      p("Titre2", "Réalisation :"),
      p("Normal", "1 Lister les apps à conteneuriser"),
      p("Normal", "2 Conteneuriser une application"),
    ]);
    const r = importFromXml(plain, "aller", new Map(), new Map(), new Map());
    expect(items(r, "etude").map((i) => i.text)).toEqual(["Comprendre Docker et le principe de conteneurisation", "Comprendre les images"]);
    expect(items(r, "realisation").map((i) => i.text)).toEqual(["1 Lister les apps à conteneuriser", "2 Conteneuriser une application"]);
  });

  it("garde chaque élément frère comme un élément du plan, pas comme une étape du premier", () => {
    const r = importFromXml(flat, "aller", new Map(), new Map(), new Map([["2:1", "bullet"]]));
    expect(items(r, "etude").map((i) => i.text)).toEqual([
      "Se renseigner sur la DMZ et comment l’implémenter",
      "Comprendre le fonctionnement du FireWall (logiciel, matériel, installation)",
      "Lister les différentes menaces",
      "Comprendre le principe de la RGPD",
    ]);
    expect(items(r, "realisation").map((i) => i.text)).toEqual(["Mettre en place le firewall", "Mettre en place une DMZ", "Tester la sécurité mise en place"]);
    expect(items(r, "etude").every((i) => !i.etapes && !i.points)).toBe(true);
  });

  it("garde le même résultat avec une numérotation décimale au niveau 1", () => {
    const r = importFromXml(flat, "aller", new Map(), new Map(), new Map([["2:1", "decimal"]]));
    expect(items(r, "etude")).toHaveLength(4);
    expect(items(r, "realisation")).toHaveLength(3);
  });

  it("reconnaît toujours les sous-éléments plus profonds que le titre", () => {
    const nested = doc([
      p("Titre2", "Réalisation :"),
      p("Paragraphedeliste", "Mettre en place le firewall", { id: 2, lvl: 1 }),
      p("Paragraphedeliste", "Définir les règles", { id: 2, lvl: 2 }),
      p("Paragraphedeliste", "Tester", { id: 2, lvl: 2 }),
      p("Paragraphedeliste", "Documenter", { id: 2, lvl: 1 }),
    ]);
    const r = importFromXml(nested, "aller", new Map(), new Map(), new Map([["2:1", "bullet"], ["2:2", "bullet"]]));
    expect(items(r, "realisation").map((i) => i.text)).toEqual(["Mettre en place le firewall", "Documenter"]);
    expect(items(r, "realisation")[0].points).toHaveLength(2);
  });
});
