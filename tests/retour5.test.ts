import { describe, expect, it } from "vitest";
import { effectiveRetourContent, sameItem } from "@/lib/templates";
import { formatProsit } from "@/lib/format";
import { coverageIssues } from "@/lib/ai/gen/lint";
import { pickPrevious, retourSummary } from "@/lib/ai/gen/history";
import { runGeneration, type GenEvent, type ModelCaller } from "@/lib/ai/gen/pipeline";
import type { Content, ListItem, Meta } from "@/lib/schema";

/** Retours du prosit 5 (S.I, sécurité) : AAV sans numéro, mots clés ajoutés, plan d'action non généré, contraintes en double. */

const li = (id: string, text: string, extra: Partial<ListItem> = {}): ListItem => ({ id, text, level: 0, ...extra });

describe("fusion aller → retour après correction d'orthographe", () => {
  it("reconnaît le même élément corrigé", () => {
    expect(sameItem("Cyber-attaque déjà en cours", "Cyberattaque déjà en cours")).toBe(true);
    expect(sameItem("Respecter la RGPD", "Respecter le RGPD")).toBe(true);
    expect(sameItem("Il faut former les employés pour les sensibilisé au phishing", "Il faut former les employés pour les sensibiliser au phishing.")).toBe(true);
    expect(sameItem("Mettre en place une DMZ", "Mettre en place le firewall")).toBe(false);
    expect(sameItem("Lister les menaces", "Comprendre le principe de la RGPD")).toBe(false);
  });

  it("ne remet pas en double les contraintes de l'aller corrigées dans le retour", () => {
    const aller: Content = { contraintes: [li("c1", "Cyber-attaque déjà en cours"), li("c2", "Infrastructure en production"), li("c3", "Respecter la RGPD")] };
    const retour: Content = { contraintes: [li("c1-m", "Cyberattaque déjà en cours"), li("c2-m", "Infrastructure en production"), li("c3-m", "Respecter le RGPD")] };
    expect((effectiveRetourContent(aller, retour).contraintes as ListItem[]).map((i) => i.text)).toEqual(["Cyberattaque déjà en cours", "Infrastructure en production", "Respecter le RGPD"]);
  });
});

describe("AAV", () => {
  it("garde l'importance « [n] » et le statut choisi", () => {
    const out = formatProsit(
      { objectifs: [li("a1", "[2] Expliquer le principe de DMZ et du filtrage réseau", { status: "valid" }), li("a2", "[1]  Rappeler le cadre légal (RGPD / LPM)", { status: "invalid" })] },
      "retour",
    ).objectifs as ListItem[];
    expect(out.map((i) => [i.text, i.status])).toEqual([
      ["[2] Expliquer le principe de DMZ et du filtrage réseau", "valid"],
      ["[1] Rappeler le cadre légal (RGPD / LPM)", "invalid"],
    ]);
  });
});

describe("plan d'action : sous-parties du groupe", () => {
  it("repère une sous-partie non traitée", () => {
    const el = { description: "La DMZ isole le portail web.", points: [{ label: "Pare-feu", text: "logiciel ou matériel, filtre les flux" }, { label: "Menaces", text: "phishing, malware, ransomware" }] };
    expect(coverageIssues(el, ["Comprendre le fonctionnement du FireWall (logiciel, matériel, installation)", "Lister les différentes menaces"])).toEqual([]);
    expect(coverageIssues(el, ["Comprendre le principe de la RGPD"])).toEqual(["sous-partie du groupe non traitée : « Comprendre le principe de la RGPD »"]);
  });

  const meta: Meta = { nom: "Prosit 5", theme: "S.I - Sécurité", numero: "5", bloc: "", date: "", auteur: "", groupe: "", lien: "" };
  const etudeAvecEtapes = li("e1", "Se renseigner sur la DMZ et comment l'implémenter", {
    etapes: ["Comprendre le fonctionnement du FireWall (logiciel, matériel, installation)", "Lister les différentes menaces", "Comprendre le principe de la RGPD"],
  });
  const realisation = [li("r1", "Mettre en place le firewall"), li("r1a", "Mettre en place une DMZ", { level: 1 }), li("r1b", "Tester la sécurité mise en place", { level: 1 })];
  const etude = {
    description: "La DMZ est une zone tampon entre Internet et le réseau interne.",
    points: [
      { label: "Pare-feu", texte: "logiciel ou matériel, son installation filtre les flux entre les zones." },
      { label: "Menaces", texte: "lister les différentes menaces : phishing, malware, ransomware." },
      { label: "RGPD", texte: "le principe de la RGPD impose de protéger les données personnelles." },
    ],
    interet: "Le portail web est exposé sans ouvrir le réseau interne.",
    aVerifier: [],
  };
  const real = {
    description: "On installe le pare-feu et la DMZ, puis on teste.",
    etapes: ["Créer la DMZ et y placer le portail web.", "Définir les règles du pare-feu.", "Tester la sécurité mise en place depuis Internet et le réseau interne."],
    aVerifier: [],
  };

  async function run(retour: Content, calls: string[] = [], prompts: string[] = []) {
    const call: ModelCaller = async (key, prompt) => {
      calls.push(key);
      prompts.push(prompt);
      return { json: key === "etude" ? etude : real, sources: [] };
    };
    const events: GenEvent[] = [];
    await runGeneration(
      { meta, aller: { etude: [li("e1", etudeAvecEtapes.text)], realisation }, retour, enonce: "", links: [], sections: ["etudes", "realisations"], history: "Prosit n° 4 — Réalisation : SRV-FIC01, DC1" },
      call,
      (e) => events.push(e),
    );
    const fields: Record<string, Content[string]> = {};
    for (const e of events) if (e.t === "field") fields[e.key] = e.value;
    return { fields, events };
  }

  it("développe un élément qui n'a que les étapes prévues par le groupe et fond les sous-éléments", async () => {
    const calls: string[] = [];
    const prompts: string[] = [];
    const { fields } = await run({ etude: [etudeAvecEtapes], realisation }, calls, prompts);
    expect(calls.sort()).toEqual(["etude", "realisation"]);
    expect(prompts.join("\n")).toContain("1) Comprendre le fonctionnement du FireWall");
    expect(prompts.join("\n")).toContain("2) Tester la sécurité mise en place");
    expect(prompts[0]).toContain("Prosits retour précédents du même bloc");
    const e = (fields.etude as ListItem[])[0];
    expect(e.description).toBe(etude.description);
    expect(e.points).toHaveLength(3);
    const r = fields.realisation as ListItem[];
    expect(r.map((i) => i.text)).toEqual(["Mettre en place le firewall"]); // sous-éléments fondus dans l'élément
    expect(r[0].etapes).toHaveLength(3);
  });

  it("ne touche pas un élément dont la description a été écrite à la main", async () => {
    const calls: string[] = [];
    const { events } = await run({ etude: [{ ...etudeAvecEtapes, description: "Mon texte." }], realisation }, calls);
    expect(calls).toEqual(["realisation"]);
    expect(events.some((e) => e.t === "step" && e.id === "etude:e1" && e.state === "skipped")).toBe(true);
  });
});

describe("prosits précédents", () => {
  const p = (id: string, numero: string, matiereId: string | null = "m1") => ({ id, numero, theme: "S.I", bloc: "", matiereId });
  it("prend les prosits du même bloc avant celui-ci, les plus récents d'abord", () => {
    const all = [p("a", "1"), p("b", "4"), p("c", "5"), p("d", "6"), p("e", "3", "m2"), p("f", "2")];
    expect(pickPrevious(p("c", "5"), all).map((x) => x.id)).toEqual(["b", "f", "a"]);
  });
  it("résume le plan d'action, ses tableaux et ses étapes", () => {
    const s = retourSummary(
      { numero: "4", theme: "Sauvegarde", nom: "" },
      {
        contexte: "NeoLink a perdu un serveur de fichiers.",
        realisation: [
          li("r", "Définir une solution", {
            description: "Redondance et sauvegarde 3-2-1.",
            blocks: [{ id: "t", type: "table", header: true, rows: [["Élément", "Choix"], ["Données critiques", "DFS-R de SRV-FIC01 vers SRV-FIC02"]] }],
            etapes: ["Installer Sauvegarde Windows Server."],
          }),
        ],
      },
    );
    expect(s).toContain("Prosit n° 4 — Sauvegarde");
    expect(s).toContain("DFS-R de SRV-FIC01 vers SRV-FIC02");
    expect(s).toContain("1. Installer Sauvegarde Windows Server.");
  });
});
