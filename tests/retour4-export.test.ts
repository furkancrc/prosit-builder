import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildDocx } from "@/lib/docx/builder";
import { DEFAULT_SETTINGS, type Content, type ListItem, type Meta } from "@/lib/schema";
import fixture from "./fixtures/retour4.json";

/**
 * Prosit retour 4 de référence (entièrement fictif, au volume d'un vrai rendu) exporté au style
 * « Rapport (Times) » : c'est le rendu visé par « Générer le retour ».
 */
const meta = fixture.meta as Meta;
const content = fixture.content as unknown as Content;
const settings = { ...DEFAULT_SETTINGS, docStyle: "rapport" as const, docFont: "Times New Roman" as const };

async function build(c: Content = content) {
  const buf = await buildDocx({ meta, type: "retour", content: c, settings });
  const zip = await JSZip.loadAsync(buf);
  return { buf, doc: (await zip.file("word/document.xml")!.async("string")) ?? "", numbering: (await zip.file("word/numbering.xml")?.async("string")) ?? "" };
}
const texts = (xml: string) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
const paragraphs = (xml: string) => xml.match(/<w:p>[\s\S]*?<\/w:p>|<w:p [\s\S]*?<\/w:p>|<w:p\/>/g) ?? [];

describe("export du retour 4 de référence (style Rapport)", () => {
  it("a les rubriques du prosit rendu, en Times New Roman", async () => {
    const { doc } = await build();
    const t = texts(doc);
    for (const h of ["Boucle PBL 4", "Prendre connaissance de la situation et clarifier", "Mots clés", "Analyser le besoin", "Recherche des pistes de solution", "Études", "Réalisation"])
      expect(t, h).toContain(h);
    expect(doc).toContain('w:ascii="Times New Roman"');
  });

  it("met chaque élément du plan dans l'ordre titre → description → points → tableau → étapes → intérêt", async () => {
    const t = texts((await build()).doc);
    const order = (parts: string[]) => parts.map((s) => t.indexOf(s));
    const etude = order(["Lister les types de VLAN", "Un VLAN est un réseau local virtuel", "Par port", "Critère de rattachement", "La médiathèque peut commencer"]);
    expect(etude.every((v, i) => v >= 0 && (i === 0 || v > etude[i - 1])), JSON.stringify(etude)).toBe(true);
    const real = order(["Définir une solution selon", "La solution proposée à la médiathèque", "Pourquoi un VLAN de gestion", "Choix pour les Tilleuls", "Valider avec la direction"]);
    expect(real.every((v, i) => v >= 0 && (i === 0 || v > real[i - 1])), JSON.stringify(real)).toBe(true);
  });

  it("a 7 tableaux et les 6 hypothèses surlignées selon leur statut", async () => {
    const { doc } = await build();
    expect(doc.match(/<w:tbl>/g)).toHaveLength(7);
    // hypothèses : 3 partielles, 1 non validée, 2 validées (la légende peut ajouter une occurrence de chaque)
    const count = (fill: string) => (doc.match(new RegExp(`w:fill="${fill}"`, "g")) ?? []).length;
    expect(count("FFC870")).toBeGreaterThanOrEqual(3);
    expect(count("FF8A8A")).toBeGreaterThanOrEqual(1);
    expect(count("9BE89B")).toBeGreaterThanOrEqual(2);
    for (const p of content.pistes as ListItem[]) expect(p.text).not.toMatch(/[✔◐✘]/);
  });

  it("fait repartir chaque liste d'étapes à 1", async () => {
    const { doc, numbering } = await build();
    const ids = new Set<string>();
    for (const p of paragraphs(doc)) {
      const m = p.match(/<w:numId w:val="(\d+)"\/>/);
      if (m && /Consulter les journaux|Valider avec la direction/.test(texts(p))) ids.add(m[1]);
    }
    expect(ids.size).toBe(2);
    for (const id of ids) expect(numbering.match(new RegExp(`<w:num w:numId="${id}"[^>]*>[\\s\\S]*?</w:num>`))![0]).toMatch(/<w:startOverride w:val="1"\/>/);
  });

  it("rend les tests en tableau Scénario | Action | Résultat attendu", async () => {
    const withTests: Content = {
      ...content,
      testsIntro: "Pour valider la solution, on réalise les tests suivants.",
      tests: [{ id: "t1", text: "Fichier supprimé par erreur", level: 0, detail: "Restaurer les versions précédentes", cells: ["Fichier retrouvé"] }],
      verifications: [{ id: "v1", text: "Chronométrer la restauration.", level: 0 }],
    };
    const { doc } = await build(withTests);
    const t = texts(doc);
    expect(doc.match(/<w:tbl>/g)).toHaveLength(8);
    for (const s of ["Scénario", "Résultat attendu", "Fichier retrouvé", "Chronométrer la restauration."]) expect(t, s).toContain(s);
  });

  const soffice = process.env.SOFFICE_PATH || (fs.existsSync("C:/Program Files/LibreOffice/program/soffice.exe") ? "C:/Program Files/LibreOffice/program/soffice.exe" : "");
  it.skipIf(!soffice)("donne un PDF de 7 à 8 pages", async () => {
    const { buf } = await build();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "retour4-"));
    const input = path.join(dir, "retour4.docx");
    fs.writeFileSync(input, buf);
    execFileSync(soffice, ["--headless", "--convert-to", "pdf", "--outdir", dir, input], { timeout: 120_000 });
    const pdf = fs.readFileSync(path.join(dir, "retour4.pdf")).toString("latin1");
    const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    fs.rmSync(dir, { recursive: true, force: true });
    expect(pages).toBeGreaterThanOrEqual(7);
    expect(pages).toBeLessThanOrEqual(8);
  }, 150_000);
});
