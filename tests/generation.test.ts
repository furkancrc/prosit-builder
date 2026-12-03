import { describe, expect, it } from "vitest";
import { autoFix, lintElement, type GenElement } from "@/lib/ai/gen/lint";
import { acceptCorrection, extractJson, fixAccentedCaps, fixSpaces, jaccard, levenshteinRatio, polish, withPartialPrefix } from "@/lib/ai/gen/text";
import { isManual, stamp } from "@/lib/ai/gen/item";
import { runGeneration, type GenEvent, type ModelCaller } from "@/lib/ai/gen/pipeline";
import type { Content, ListItem, Meta } from "@/lib/schema";

const good: GenElement = {
  description: "Une sauvegarde est une copie des données conservée à part de la production.",
  points: [
    { label: "Complète", text: "copie toutes les données à chaque fois." },
    { label: "Incrémentielle", text: "copie ce qui a changé depuis la dernière sauvegarde." },
    { label: "Différentielle", text: "copie ce qui a changé depuis la dernière complète." },
  ],
  interet: "AquaLys sauvegarde chaque nuit sans saturer le stockage.",
};

describe("linter", () => {
  it("accepte un élément d'étude correct", () => {
    expect(lintElement(good, "etude")).toEqual([]);
  });

  it("refuse une étape contenant New-SmbShare et la supprime à la correction", () => {
    const el: GenElement = {
      description: "Créer le partage.",
      etapes: ["Ouvrir le Gestionnaire de serveur > Outils.", "Exécuter New-SmbShare -Name Compta -Path D:\\Compta.", "Vérifier les droits NTFS.", "Tester l'accès."],
    };
    expect(lintElement(el, "realisation").some((e) => e.includes("cmdlet PowerShell"))).toBe(true);
    const { el: fixed, notes } = autoFix(el, "realisation");
    expect(fixed.etapes).toHaveLength(3);
    expect(fixed.etapes!.join(" ")).not.toContain("New-SmbShare");
    expect(notes.join(" ")).toContain("commande");
  });

  it("refuse les commandes CMD, backticks, variables et invites", () => {
    for (const s of ["Lancer robocopy D:\\ E:\\", "Taper `gpupdate`", "Utiliser $share", "PS C:\\> dir", "net share Compta=D:\\Compta"]) {
      expect(lintElement({ description: "x", etapes: [s, "a", "b"] }, "realisation").length, s).toBeGreaterThan(0);
    }
  });

  it("refuse le **gras** markdown, les références [2] et les symboles de statut", () => {
    expect(lintElement({ ...good, description: "Une **sauvegarde** est utile [2]." }, "etude")).toEqual(
      expect.arrayContaining([expect.stringContaining("gras markdown"), expect.stringContaining("référence [n]")]),
    );
    expect(lintElement({ ...good, interet: "✔ utile" }, "etude").some((e) => e.includes("symbole"))).toBe(true);
  });

  it("refuse 7 points et les ramène à 5", () => {
    const el = { ...good, points: Array.from({ length: 7 }, (_, i) => ({ label: `Point ${i}`, text: `texte différent numéro ${i} ${"abcdefg"[i]}` })) };
    expect(lintElement(el, "etude")).toContain("7 points (3 à 5 attendus)");
    expect(autoFix(el, "etude").el.points).toHaveLength(5);
  });

  it("refuse un tableau à lignes incomplètes et le complète", () => {
    const el = { ...good, tableau: { entetes: ["Type", "Copie", "Restauration"], lignes: [["Complète", "Tout"], ["Incrémentielle", "Changements", "Longue"]] } };
    expect(lintElement(el, "etude")).toContain("tableau : la ligne 1 a 2 cellules au lieu de 3");
    expect(autoFix(el, "etude").el.tableau!.lignes[0]).toEqual(["Complète", "Tout", ""]);
  });

  it("refuse un libellé de plus de 5 mots", () => {
    const el = { ...good, points: [{ label: "un deux trois quatre cinq six", text: "x" }, ...good.points!.slice(1)] };
    expect(lintElement(el, "etude").some((e) => e.includes("libellé de 6 mots"))).toBe(true);
  });
});

describe("formateur", () => {
  it("ajoute « C'est partiellement vrai : » aux hypothèses partielles", () => {
    expect(withPartialPrefix("Le cloud apporte la copie hors site.")).toBe("C'est partiellement vrai : le cloud apporte la copie hors site.");
    expect(withPartialPrefix("C'est partiellement vrai, le cloud aide.")).toBe("C'est partiellement vrai : le cloud aide.");
  });

  it("met les majuscules accentuées en début de phrase", () => {
    expect(fixAccentedCaps("Etude des sauvegardes. A cause de la panne, Etat du système.")).toBe("Étude des sauvegardes. À cause de la panne, Etat du système.");
    expect(fixAccentedCaps("Etat du système")).toBe("État du système");
    expect(fixAccentedCaps("A3 FISA")).toBe("A3 FISA");
  });

  it("corrige les espaces sans toucher aux URL ni aux heures", () => {
    expect(fixSpaces("Intérêt: la  sauvegarde ; le PRA?")).toBe("Intérêt : la sauvegarde ; le PRA ?");
    expect(fixSpaces("voir https://cyber.gouv.fr à 12:30")).toBe("voir https://cyber.gouv.fr à 12:30");
  });

  it("nettoie le texte généré (gras, citations, symboles)", () => {
    expect(polish("**Le NAS** stocke les sauvegardes [1][web:2] ✔")).toBe("Le NAS stocke les sauvegardes");
  });

  it("dédoublonne avec Jaccard et garde l'original si la correction change trop le texte", () => {
    expect(jaccard("Faire des sauvegardes sur un cloud", "faire des sauvegardes sur le cloud")).toBeGreaterThan(0.6);
    expect(acceptCorrection("Aqualys se rend compte que certains serveurs de fichier sont inaccessibles", "AquaLys se rend compte que certains serveurs de fichiers sont inaccessibles")).toEqual({
      text: "AquaLys se rend compte que certains serveurs de fichiers sont inaccessibles",
      rejected: false,
    });
    expect(acceptCorrection("Temps", "Le temps manque pour tout faire")).toEqual({ text: "Temps", rejected: true });
    expect(levenshteinRatio("abc", "abc")).toBe(1);
  });

  it("lit le JSON même entouré d'un <think> ou d'un bloc ```json", () => {
    expect(extractJson('<think>je réfléchis</think>```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe("élément modifié à la main", () => {
  it("détecte une modification après génération", () => {
    const gen = stamp({ id: "1", text: "x", level: 0, detail: "généré" });
    expect(isManual(gen)).toBe(false);
    expect(isManual({ ...gen, detail: "modifié" })).toBe(true);
    expect(isManual({ id: "2", text: "x", level: 0 })).toBe(false);
    expect(isManual({ id: "3", text: "x", level: 0, detail: "écrit à la main" })).toBe(true);
  });
});

// ---------- pipeline avec un faux modèle ----------

const meta: Meta = { nom: "Prosit 4", theme: "S.I - Sécurité", numero: "4", bloc: "", date: "2026-11-27", auteur: "", groupe: "FISA A3", lien: "" };
const li = (id: string, text: string, extra: Partial<ListItem> = {}): ListItem => ({ id, text, level: 0, ...extra });
const aller: Content = {
  motsCles: [li("k1", "NAS"), li("k2", "RPO/RTO")],
  contexte: "Aqualys se rend compte que certains serveurs de fichier sont inaccessibles.",
  probleme: "Comment protéger les données ?",
  contraintes: [li("c1", "Temps")],
  livrables: [li("l1", "Plan de sauvegarde")],
  generalisation: "Sauvegarde et continuité des données.",
  pistes: [li("p1", "Faire des sauvegardes sur un cloud permet d'éviter les problèmes."), li("p2", "La redondance est un élément clé du PCA.")],
  etude: [li("e1", "Comprendre la stratégie 3-2-1")],
  realisation: [li("r1", "Comprendre l'origine de la panne")],
};

function fakeModel(overrides: Partial<Record<string, unknown[]>> = {}): { call: ModelCaller; calls: string[] } {
  const calls: string[] = [];
  const queues: Record<string, unknown[]> = { ...overrides } as Record<string, unknown[]>;
  const defaults: Record<string, unknown> = {
    relecture: {
      entreprise: "AquaLys",
      services: ["Bureau d'Études", "Comptabilité"],
      textes: [{ id: "contexte", texte: "AquaLys se rend compte que certains serveurs de fichiers sont inaccessibles." }],
    },
    definitions: {
      definitions: [
        { id: "motsCles:k1", definition: "Network Attached Storage : stockage relié au réseau." },
        { id: "motsCles:k2", definition: "Objectifs de perte et de durée d'interruption maximales." },
      ],
      aVerifier: [],
    },
    hypotheses: {
      hypotheses: [
        { index: 0, statut: "partielle", justification: "Le cloud apporte la copie hors site [1]." },
        { index: 1, statut: "validee", justification: "Le PCA repose sur des éléments doublés." },
      ],
      aVerifier: [],
    },
    etude: { description: good.description, points: good.points!.map((p) => ({ label: p.label, texte: p.text })), interet: good.interet, aVerifier: [] },
    realisation: { description: "On établit ce qui est tombé.", etapes: ["Consulter les journaux (Observateur d'événements > Journaux Windows > Système).", "Lister les partages.", "Consigner l'incident."], aVerifier: ["Vérifier le modèle du NAS."] },
    tests: {
      intro: "Pour valider la solution, on réalise les tests suivants.",
      lignes: Array.from({ length: 5 }, (_, i) => ({ scenario: `Scénario ${i} ${"abcde"[i]}`, action: `Action ${"vwxyz"[i]}`, resultat: "OK" })),
      verifications: ["Chronométrer la restauration.", "Relire les rapports."],
      aVerifier: [],
    },
  };
  const call: ModelCaller = async (key, prompt) => {
    calls.push(key);
    const q = queues[key];
    let json = q?.length ? q.shift() : defaults[key];
    // comme le vrai modèle, les définitions reprennent les identifiants donnés dans le prompt (« motsCles:k1-m | NAS »)
    if (key === "definitions" && !q?.length) {
      const byTerm = new Map((defaults.definitions as { definitions: { id: string; definition: string }[] }).definitions.map((d) => [d.id.split(":")[1], d.definition]));
      const lines = [...prompt.matchAll(/^((?:motsCles|motsInconnus):(\S+)) \| (.+)$/gm)];
      json = { definitions: lines.map((m) => ({ id: m[1], definition: byTerm.get(m[2].replace(/-m$/, "")) ?? `Définition de ${m[3]}.` })), aVerifier: [] };
    }
    return { json, sources: [{ url: "https://learn.microsoft.com/x", title: "X" }] };
  };
  return { call, calls };
}

async function run(retour: Content = {}, opts: { force?: boolean; overrides?: Partial<Record<string, unknown[]>> } = {}) {
  const { call, calls } = fakeModel(opts.overrides);
  const events: GenEvent[] = [];
  const info = await runGeneration(
    { meta, aller, retour, enonce: "AquaLys, PME…", links: [], sections: ["relecture", "definitions", "hypotheses", "etudes", "realisations", "tests"], force: opts.force },
    call,
    (e) => events.push(e),
  );
  const fields: Record<string, Content[string]> = {};
  for (const e of events) if (e.t === "field") fields[e.key] = e.value;
  return { info, events, fields, calls };
}

describe("runGeneration", () => {
  it("remplit toutes les sections sans toucher au sens des textes du groupe", async () => {
    const { fields, info, calls } = await run();
    expect(calls).toEqual(["relecture", "definitions", "hypotheses", "etude", "realisation", "tests"]);
    expect(fields.contexte).toBe("AquaLys se rend compte que certains serveurs de fichiers sont inaccessibles.");
    const mots = fields.motsCles as ListItem[];
    expect(mots.map((m) => m.text)).toEqual(["NAS", "RPO/RTO"]); // aucun mot clé ajouté par l'IA
    expect(mots.every((m) => m.detail)).toBe(true);
    const pistes = fields.pistes as ListItem[];
    expect(pistes[0]).toMatchObject({ status: "partial", detail: "C'est partiellement vrai : le cloud apporte la copie hors site." });
    expect(pistes[1].status).toBe("valid");
    const etude = (fields.etude as ListItem[])[0];
    expect(etude.points).toHaveLength(3);
    expect(etude.interet).toBe(good.interet);
    expect((fields.realisation as ListItem[])[0].etapes).toHaveLength(3);
    expect(etude.description).toBe(good.description);
    expect(etude.points![0]).toEqual({ label: "Complète", texte: "copie toutes les données à chaque fois." });
    expect(fields.tests as ListItem[]).toHaveLength(5);
    expect((fields.tests as ListItem[])[0].cells).toEqual(["OK"]);
    expect(info.aVerifier).toContain("Réalisation « Comprendre l'origine de la panne » : Vérifier le modèle du NAS.");
    expect(info.citations.length).toBeGreaterThan(0);
  });

  it("relance une seule fois puis corrige automatiquement", async () => {
    const bad = { description: "Créer le partage.", etapes: ["New-SmbShare -Name X", "Ouvrir la console.", "Vérifier.", "Tester."], aVerifier: [] };
    const { fields, info, calls } = await run({}, { overrides: { realisation: [bad, bad] } });
    expect(calls.filter((c) => c === "realisation")).toHaveLength(2);
    expect((fields.realisation as ListItem[])[0].etapes).toEqual(["Ouvrir la console.", "Vérifier.", "Tester."]);
    expect(info.aVerifier.some((a) => a.includes("corrigé automatiquement après relance"))).toBe(true);
  });

  it("n'écrase pas un élément modifié à la main, sauf si on force", async () => {
    const retour: Content = { ...aller, etude: [li("e1", "Comprendre la stratégie 3-2-1", { description: "Mon texte à moi." })] };
    const { fields, events } = await run(retour);
    expect(fields.etude).toBeUndefined();
    expect(events.some((e) => e.t === "step" && e.id === "etude:e1" && e.state === "skipped")).toBe(true);
    const forced = await run(retour, { force: true });
    expect((forced.fields.etude as ListItem[])[0].description).toBe(good.description);
  });

  it("ne renvoie jamais les AAV", async () => {
    const { fields } = await run({ objectifs: [li("a1", "Différencier les types de sauvegarde")] });
    expect(fields.objectifs).toBeUndefined();
  });
});

// ---------- incidents de l'API : relances ----------

describe("relances après un incident de l'API", () => {
  const meta2: Meta = { nom: "P", theme: "T", numero: "5", bloc: "", date: "", auteur: "", groupe: "", lien: "" };
  const aller2: Content = { motsCles: [li("k1", "DMZ")] };
  const okDefs = { definitions: [{ id: "motsCles:k1-m", definition: "Zone réseau intermédiaire." }], aVerifier: [] };
  const withStatus = (status: number, message = `Erreur ${status}`) => Object.assign(new Error(message), { status });

  /** Modèle dont les premiers appels échouent avec les erreurs données. */
  function flaky(failures: unknown[]) {
    const attempts: number[] = [];
    const call: ModelCaller = async (key, _prompt, attempt) => {
      attempts.push(attempt);
      if (key === "definitions" && failures.length) throw failures.shift();
      return { json: key === "definitions" ? okDefs : { entreprise: "", services: [], textes: [] }, sources: [] };
    };
    return { call, attempts };
  }
  async function run2(call: ModelCaller, extra: Partial<Parameters<typeof runGeneration>[0]> = {}) {
    const events: GenEvent[] = [];
    const info = await runGeneration({ meta: meta2, aller: aller2, retour: {}, enonce: "x", links: [], sections: ["definitions"], retryDelaysMs: [0, 0], ...extra }, call, (e) => events.push(e));
    const step = events.filter((e) => e.t === "step" && e.id === "definitions").pop() as Extract<GenEvent, { t: "step" }>;
    return { info, step };
  }

  it("relance une limite de requêtes (429) puis réussit, avec un essai numéroté", async () => {
    const { call, attempts } = flaky([withStatus(429)]);
    const { step, info } = await run2(call);
    expect(step.state).toBe("done");
    expect(attempts).toEqual([0, 0, 1]); // relecture, 1er essai raté, relance
    expect(info.aVerifier).toEqual([]);
  });

  it("relance un JSON coupé ou illisible (erreur sans statut) et un délai dépassé", async () => {
    const { call } = flaky([new Error("réponse sans objet JSON"), Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" })]);
    expect((await run2(call)).step.state).toBe("done");
  });

  it("abandonne après 3 essais, dit combien et le signale dans les points à vérifier", async () => {
    const { call, attempts } = flaky([withStatus(503), withStatus(503), withStatus(503)]);
    const { step, info } = await run2(call);
    expect(step.state).toBe("error");
    expect(step.note).toContain("après 3 essais");
    expect(info.aVerifier.some((a) => a.startsWith("Définitions") && a.includes("3 essais"))).toBe(true);
    expect(attempts.slice(1)).toEqual([0, 1, 2]);
  });

  it("ne relance pas un refus d'accès ou de crédit", async () => {
    for (const status of [401, 402, 403, 400]) {
      const { call, attempts } = flaky([withStatus(status)]);
      const { step } = await run2(call);
      expect(step.state, String(status)).toBe("error");
      expect(attempts.slice(1), String(status)).toEqual([0]);
    }
  });

  it("ne relance plus une fois la génération arrêtée par l'utilisateur", async () => {
    const ctrl = new AbortController();
    const attempts: number[] = [];
    const call: ModelCaller = async (key, _p, attempt) => {
      attempts.push(attempt);
      if (key === "definitions") {
        ctrl.abort();
        throw withStatus(503);
      }
      return { json: { entreprise: "", services: [], textes: [] }, sources: [] };
    };
    const { step } = await run2(call, { signal: ctrl.signal });
    expect(step.state).toBe("error");
    expect(attempts.slice(1)).toEqual([0]);
  });
});

describe("incident passager ou non", () => {
  it("classe les erreurs", async () => {
    const { isTransient } = await import("@/lib/ai/gen/pipeline");
    expect([408, 429, 500, 502, 503].every((s) => isTransient({ status: s }))).toBe(true);
    expect([400, 401, 402, 403, 404].some((s) => isTransient({ status: s }))).toBe(false);
    expect(isTransient(new Error("fetch failed"))).toBe(true);
  });
});

describe("AAV : jamais rédigés par l'IA", () => {
  it("n'ont ni bouton ✦ ni génération structurée, malgré leur statut coloré", async () => {
    const { RETOUR_TEMPLATE, allFields } = await import("@/lib/templates");
    const { genKindFor } = await import("@/lib/ai/structured");
    const aav = allFields(RETOUR_TEMPLATE).find((f) => f.key === "objectifs")!;
    expect(aav.kind === "list" && aav.status && aav.noAi).toBe(true);
    expect(genKindFor(aav as Parameters<typeof genKindFor>[0])).toBeNull();
    // les hypothèses, elles, gardent la justification générée
    expect(genKindFor({ status: true, detail: "Justification" })).toBe("justification");
  });
});

describe("maintien de connexion", () => {
  it("envoie un ping régulier jusqu'à l'arrêt", async () => {
    const { vi } = await import("vitest");
    const { startHeartbeat } = await import("@/lib/ai/gen/heartbeat");
    vi.useFakeTimers();
    const sent: unknown[] = [];
    const stop = startHeartbeat((o) => sent.push(o), 15_000);
    vi.advanceTimersByTime(14_999);
    expect(sent).toHaveLength(0);
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(30_000);
    expect(sent).toEqual([{ t: "ping" }, { t: "ping" }, { t: "ping" }]);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(sent).toHaveLength(3);
    vi.useRealTimers();
  });
});

import { stripDefinitionEcho } from "../src/lib/ai/gen/text";
describe("stripDefinitionEcho", () => {
  it("retire l'id et le terme recopiés par l'IA", () => {
    expect(stripDefinitionEcho("MotsInconnus:impmx2fo0ui0-m | DMZ : zone réseau séparée.", "DMZ")).toBe("zone réseau séparée.");
    expect(stripDefinitionEcho("Zone réseau séparée.", "DMZ")).toBe("Zone réseau séparée.");
  });
});

describe("« Mettre en forme » ne change pas la protection des éléments générés", () => {
  it("un élément du plan généré reste « généré » après le formateur, mais une vraie retouche reste détectée", async () => {
    const { formatProsit } = await import("@/lib/format");
    const { applyElement } = await import("@/lib/ai/gen/pipeline");
    const { isManualPlan, stamp: st, itemHash } = await import("@/lib/ai/gen/item");
    const generated = st(
      applyElement(
        { id: "e1", text: "Comprendre la DMZ.", level: 0 },
        {
          description: "La DMZ est une zone tampon entre Internet et le réseau interne.",
          points: [{ label: "Pare-feu", text: "filtre les flux entre les zones." }, { label: "Portail web", text: "exposé sans ouvrir le réseau interne." }, { label: "Segmentation", text: "limite la propagation." }],
          tableau: { entetes: ["Zone", "Rôle"], lignes: [["DMZ", "Services exposés"], ["LAN", "Postes et serveurs"]] },
          etapes: ["Ouvrir la console du pare-feu.", "Créer la zone DMZ."],
          interet: "Le portail client est accessible sans exposer le réseau interne.",
        },
      ),
    );
    expect(isManualPlan(generated)).toBe(false);
    const formatted = (formatProsit({ etude: [generated], motsCles: [] }, "retour").etude as ListItem[])[0];
    expect(formatted.points![0].texte).toBe("Filtre les flux entre les zones."); // le formateur a bien réécrit le texte
    expect(isManualPlan(formatted)).toBe(false); // …sans que l'élément passe pour retouché
    expect(isManual(formatted)).toBe(false);
    // une retouche réelle (autre contenu) est toujours détectée
    expect(isManualPlan({ ...formatted, description: "Ma propre description de la DMZ." })).toBe(true);
    expect(isManualPlan({ ...formatted, points: [...formatted.points!, { label: "Ajout", texte: "un point de plus" }] })).toBe(true);
    expect(isManualPlan({ ...formatted, status: "valid" })).toBe(true);
    expect(itemHash(formatted).startsWith("v2:")).toBe(true);
  });

  it("reconnaît toujours un élément généré avec l'ancienne empreinte (texte exact)", async () => {
    const { hash } = await import("@/lib/ai/gen/text");
    const it: ListItem = { id: "p1", text: "La DMZ limite la propagation.", level: 0, status: "partial", detail: "C'est partiellement vrai : elle isole les services." };
    const legacy = hash(JSON.stringify([it.detail, it.status, "", [], [], "", [], []]));
    expect(isManual({ ...it, genHash: legacy })).toBe(false);
    expect(isManual({ ...it, detail: "Autre texte.", genHash: legacy })).toBe(true);
  });
});
