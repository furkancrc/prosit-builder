import { type Content, type GenerationInfo, type ListItem, type Meta, type PisteStatus, type RichBlock } from "../../schema";
import { coerceContent, mergeAllerIntoRetour, RETOUR_TEMPLATE } from "../../templates";
import type { HelpLink } from "../../sources";
import { autoFix, dedupe, lintElement, textIssues, type ElementKind, type GenElement } from "./lint";
import { FEW_SHOT_TEXT, SCHEMAS, SYSTEM_PROMPT, type SchemaKey } from "./prompts";
import { acceptCorrection, cleanGenerated, fixSpaces, jaccard, normalize, polish, stripDefinitionEcho, withPartialPrefix } from "./text";
import { isManual, isManualPlan, stamp } from "./item";
import { coverageIssues } from "./lint";

/**
 * Génération du prosit retour, section par section. L'IA n'écrit que du contenu (JSON validé) ;
 * tout le reste (contrôles, corrections, protection des modifications manuelles) est déterministe.
 * La fonction d'appel au modèle est injectée : Perplexity en production, une fausse en test.
 */

import { GEN_SECTIONS, SECTION_LABELS, type GenSection } from "./sections";
export { GEN_SECTIONS, SECTION_LABELS, type GenSection };

export interface GenSource {
  url: string;
  title: string;
}

/**
 * Appel au modèle : renvoie l'objet JSON (non validé) et les pages consultées.
 * `attempt` vaut 0 au premier essai, puis 1 et 2 aux relances après un incident : l'appelant peut
 * alors autoriser une réponse plus longue (réponse coupée).
 */
export type ModelCaller = (key: SchemaKey, prompt: string, attempt: number) => Promise<{ json: unknown; sources: GenSource[] }>;

/** Incident passager (délai dépassé, réseau, limite de requêtes, erreur serveur, JSON coupé) ? Les refus d'accès ou de crédit non. */
export function isTransient(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  if (typeof status === "number") return status === 408 || status === 429 || status >= 500;
  return true;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export type GenEvent =
  | { t: "plan"; steps: { id: string; label: string }[] }
  | { t: "step"; id: string; state: "running" | "done" | "error" | "skipped"; note?: string }
  | { t: "field"; key: string; value: Content[string] };

export interface GenInput {
  meta: Meta;
  aller: Content;
  retour: Content;
  enonce: string;
  links: HelpLink[];
  sections: GenSection[];
  /** Écraser aussi les éléments modifiés à la main. */
  force?: boolean;
  /** Ne régénérer qu'un élément du plan. */
  only?: { field: "etude" | "realisation"; itemId: string };
  model?: string;
  concurrency?: number;
  /** Prosits retour précédents du même bloc (infrastructure déjà en place), en texte. */
  history?: string;
  /** Annulation par l'utilisateur : plus aucune relance. */
  signal?: AbortSignal;
  /** Attentes (ms) avant chaque relance après un incident passager ; 2 relances par défaut. */
  retryDelaysMs?: number[];
}

const STATUS: Record<string, PisteStatus> = { validee: "valid", partielle: "partial", non_validee: "invalid" };

let blockSeq = 0;
const blockId = () => `g${Date.now().toString(36)}${(blockSeq++).toString(36)}`;

/** Exécute des tâches avec au plus n en parallèle. */
async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

export async function runGeneration(input: GenInput, call: ModelCaller, emit: (e: GenEvent) => void): Promise<GenerationInfo> {
  const aVerifier: string[] = [];
  const citations: GenerationInfo["citations"] = [];
  const sections = new Set(input.only ? [input.only.field === "etude" ? "etudes" : "realisations"] : input.sections);
  const force = !!input.force;

  // Base : le retour enregistré, complété par ce qui manque de l'aller (rien n'est écrasé).
  let content: Content = coerceContent(RETOUR_TEMPLATE, mergeAllerIntoRetour(input.aller, input.retour).content);
  const list = (key: string) => (content[key] as ListItem[]).filter((i) => i.text.trim());
  const text = (key: string) => String(content[key] ?? "");
  const setField = (key: string, value: Content[string]) => {
    content = { ...content, [key]: value };
    emit({ t: "field", key, value });
  };
  const patchItem = (key: string, id: string, fn: (it: ListItem) => ListItem) =>
    setField(
      key,
      (content[key] as ListItem[]).map((it) => (it.id === id ? fn(it) : it)),
    );

  // Les champs repris de l'aller sont envoyés une première fois (retour vide ou incomplet).
  for (const key of ["motsCles", "motsInconnus", "contexte", "probleme", "contraintes", "livrables", "generalisation", "pistes", "etude", "realisation"])
    if (JSON.stringify(content[key]) !== JSON.stringify(coerceContent(RETOUR_TEMPLATE, input.retour)[key])) emit({ t: "field", key, value: content[key] });

  const etudes = list("etude").filter((i) => i.level === 0 && (!input.only || input.only.itemId === i.id));
  const reals = list("realisation").filter((i) => i.level === 0 && (!input.only || input.only.itemId === i.id));

  // ---------- plan des étapes ----------
  const steps: { id: string; label: string }[] = [{ id: "contexte", label: "Lecture de l'énoncé" }];
  if (sections.has("relecture")) steps[0].label = SECTION_LABELS.relecture;
  if (sections.has("definitions")) steps.push({ id: "definitions", label: SECTION_LABELS.definitions });
  if (sections.has("hypotheses")) steps.push({ id: "hypotheses", label: SECTION_LABELS.hypotheses });
  if (sections.has("etudes")) for (const it of etudes) steps.push({ id: `etude:${it.id}`, label: `Étude : ${it.text}` });
  if (sections.has("realisations")) for (const it of reals) steps.push({ id: `realisation:${it.id}`, label: `Réalisation : ${it.text}` });
  if (sections.has("tests")) steps.push({ id: "tests", label: SECTION_LABELS.tests });
  emit({ t: "plan", steps });

  const step = (id: string, state: "running" | "done" | "error" | "skipped", note?: string) => emit({ t: "step", id, state, ...(note ? { note } : {}) });
  const flag = (where: string, msg: string) => {
    const m = cleanGenerated(msg);
    if (m) aVerifier.push(`${where} : ${m}`);
  };
  const cite = (section: string, sources: GenSource[]) => {
    for (const s of sources) if (!citations.some((c) => c.url === s.url && c.section === section)) citations.push({ url: s.url, title: s.title.slice(0, 300), section });
  };

  /** Appel au modèle, relancé après un incident passager (jamais après une annulation ni un refus d'accès). */
  async function callRetry(key: SchemaKey, prompt: string) {
    const delays = input.retryDelaysMs ?? [2000, 5000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await call(key, prompt, attempt);
      } catch (e) {
        if (input.signal?.aborted || !isTransient(e)) throw e;
        if (attempt >= delays.length) throw new Error(`${(e as Error).message} (après ${attempt + 1} essais)`);
        await wait(delays[attempt]);
      }
    }
  }

  /** Appel + validation zod + contrôles ; une seule relance avec la liste des erreurs. */
  async function callChecked<K extends SchemaKey>(
    key: K,
    prompt: string,
    section: string,
    check: (v: ReturnType<(typeof SCHEMAS)[K]["zod"]["parse"]>) => string[],
  ): Promise<{ value: ReturnType<(typeof SCHEMAS)[K]["zod"]["parse"]>; errors: string[] }> {
    let errors: string[] = [];
    let value: ReturnType<(typeof SCHEMAS)[K]["zod"]["parse"]> | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const p = attempt === 0 ? prompt : `${prompt}\n\nTa réponse précédente ne respectait pas ces règles, corrige-les :\n${errors.map((e) => `- ${e}`).join("\n")}`;
      const { json, sources } = await callRetry(key, p);
      cite(section, sources);
      // Les marqueurs de citation [1] / [web:1] sont retirés sans relance : Perplexity en ajoute presque toujours.
      const parsed = SCHEMAS[key].zod.safeParse(stripCitationsDeep(json));
      if (!parsed.success) {
        errors = parsed.error.issues.slice(0, 8).map((i) => `champ « ${i.path.join(".") || "racine"} » : ${i.message}`);
        continue;
      }
      value = parsed.data as ReturnType<(typeof SCHEMAS)[K]["zod"]["parse"]>;
      errors = check(value);
      if (!errors.length) break;
    }
    if (!value) throw new Error(`réponse illisible (${errors.join(" ; ")})`);
    return { value, errors };
  }

  // ---------- contexte partagé ----------
  const planTitles = () =>
    [`Études : ${list("etude").filter((i) => i.level === 0).map((i, k) => `${k + 1}) ${i.text}`).join(" ; ") || "—"}`, `Réalisation : ${list("realisation").filter((i) => i.level === 0).map((i, k) => `${k + 1}) ${i.text}`).join(" ; ") || "—"}`].join("\n");
  const sourcesText = input.links.length
    ? input.links
        .map((l) => `- ${l.category ? `[${l.category}] ` : ""}${l.title ?? l.url} — ${l.url}${l.note ? ` (${l.note})` : ""}`)
        .join("\n")
    : "(aucune ressource fournie : utilise des sources fiables comme learn.microsoft.com, cyber.gouv.fr, cnil.fr)";
  let entreprise = "";
  let services: string[] = [];
  const context = () =>
    [
      `Prosit n° ${input.meta.numero || "?"} — ${input.meta.theme || input.meta.nom}`,
      `Entreprise du scénario : ${entreprise || "(voir l'énoncé)"}${services.length ? ` ; services : ${services.join(", ")}` : ""}`,
      "",
      "Énoncé :",
      "<<<",
      input.enonce.trim().slice(0, 15000) || text("contexte") || "(non fourni)",
      ">>>",
      "",
      "Prosit aller du groupe :",
      `Contexte : ${text("contexte")}`,
      `Problématique : ${text("probleme")}`,
      `Contraintes : ${list("contraintes").map((i) => i.text).join(" ; ")}`,
      `Livrables : ${list("livrables").map((i) => i.text).join(" ; ")}`,
      `Généralisation : ${text("generalisation")}`,
      "",
      "Plan d'action (titres, pour éviter les redites entre éléments) :",
      planTitles(),
      "",
      ...(input.history?.trim()
        ? [
            "Prosits retour précédents du même bloc (même entreprise : l'infrastructure décrite ici est déjà en place ;",
            "réutilise exactement ces noms de serveurs, domaine, groupes et partages, et pars de cet existant) :",
            "<<<",
            input.history.trim(),
            ">>>",
            "",
          ]
        : []),
      "Ressources fournies par l'école (sources prioritaires) :",
      sourcesText,
      "",
      FEW_SHOT_TEXT,
    ].join("\n");

  // ---------- 0. relecture (orthographe seulement) + entreprise ----------
  {
    step("contexte", "running");
    const ids: { id: string; text: string }[] = [];
    if (sections.has("relecture")) {
      for (const key of ["contexte", "probleme", "generalisation"]) if (text(key).trim()) ids.push({ id: key, text: text(key) });
      for (const key of ["motsCles", "motsInconnus", "contraintes", "livrables", "pistes", "etude", "realisation"]) for (const it of list(key)) ids.push({ id: `${key}:${it.id}`, text: it.text });
    }
    if (ids.length || input.enonce.trim()) {
      try {
        const prompt = [
          context(),
          "",
          "Tâche :",
          "1) Donne le nom de l'entreprise du scénario et la liste de ses services (d'après l'énoncé).",
          ids.length
            ? "2) Corrige UNIQUEMENT l'orthographe, la grammaire, les accords et la ponctuation de chaque texte ci-dessous. Ne reformule pas, ne change pas le sens ni l'ordre des mots, ne rajoute rien. Garde le même id. Renvoie tous les textes."
            : "2) Renvoie une liste « textes » vide.",
          ...ids.map((t) => `${t.id} | ${t.text.replace(/\n/g, " ⏎ ")}`),
        ].join("\n");
        const { value } = await callChecked("relecture", prompt, "Relecture", () => []);
        entreprise = cleanGenerated(value.entreprise);
        services = value.services.map(cleanGenerated).filter(Boolean).slice(0, 12);
        const byId = new Map(value.textes.map((t) => [t.id, t.texte.replace(/\s*⏎\s*/g, "\n")]));
        for (const t of ids) {
          const corrected = byId.get(t.id);
          const { text: kept, rejected } = acceptCorrection(t.text, corrected);
          if (rejected) flag("Relecture", `correction refusée car trop différente de l'original pour « ${t.text.slice(0, 80)} » (proposée : « ${(corrected ?? "").slice(0, 80)} »)`);
          const final = kept === t.text ? t.text : kept.split("\n").map(fixSpaces).join("\n");
          if (final === t.text) continue;
          const [key, itemId] = t.id.split(":");
          if (itemId) patchItem(key, itemId, (it) => ({ ...it, text: final.replace(/\s*\n\s*/g, " ") }));
          else setField(key, final);
        }
        step("contexte", "done", entreprise || undefined);
      } catch (e) {
        step("contexte", "error", (e as Error).message);
        flag("Relecture", `étape en échec (${(e as Error).message})`);
      }
    } else step("contexte", "skipped");
  }

  // ---------- 1. définitions ----------
  if (sections.has("definitions")) {
    step("definitions", "running");
    try {
      const terms: { id: string; terme: string }[] = [];
      for (const key of ["motsCles", "motsInconnus"]) for (const it of list(key)) if (force || !isManual(it)) terms.push({ id: `${key}:${it.id}`, terme: it.text });
      const prompt = [
        context(),
        "",
        "Tâche : rédige la définition de chaque terme ci-dessous (id | terme). Garde le même id.",
        "N'ajoute aucun autre terme : la liste est celle du groupe.",
        ...terms.map((t) => `${t.id} | ${t.terme}`),
      ].join("\n");
      const { value, errors } = await callChecked("definitions", prompt, "Définitions", (v) => v.definitions.flatMap((d) => textIssues(`définition ${d.id}`, d.definition)));
      if (errors.length) flag("Définitions", `corrigé automatiquement : ${errors.join(" ; ")}`);
      const termById = new Map(terms.map((t) => [t.id, t.terme]));
      const defs = new Map(value.definitions.map((d) => [d.id, polish(stripDefinitionEcho(d.definition, termById.get(d.id) ?? ""))]));
      const byTerm = new Map<string, string>();
      for (const t of terms) {
        const d = defs.get(t.id);
        if (d) byTerm.set(normalize(t.terme), d);
      }
      for (const key of ["motsCles", "motsInconnus"]) {
        setField(
          key,
          (content[key] as ListItem[]).map((it) => {
            if (!terms.some((t) => t.id === `${key}:${it.id}`)) return it;
            const d = defs.get(`${key}:${it.id}`) ?? byTerm.get(normalize(it.text));
            if (!d) {
              flag("Définitions", `pas de définition reçue pour « ${it.text} »`);
              return it;
            }
            return stamp({ ...it, detail: d });
          }),
        );
      }
      for (const v of value.aVerifier ?? []) flag("Définitions", v);
      step("definitions", "done", `${defs.size} définition(s)`);
    } catch (e) {
      step("definitions", "error", (e as Error).message);
      flag("Définitions", `étape en échec (${(e as Error).message})`);
    }
  }

  // ---------- 2. hypothèses ----------
  if (sections.has("hypotheses")) {
    step("hypotheses", "running");
    try {
      const hyps = list("pistes");
      const todo = hyps.map((it, i) => ({ it, i })).filter(({ it }) => force || !isManual(it));
      const dup = dedupe(hyps, (h) => h.text);
      for (const d of dup.removed) flag("Hypothèses", `« ${d.text} » ressemble beaucoup à une autre hypothèse`);
      if (!todo.length) step("hypotheses", "skipped", "toutes modifiées à la main");
      else {
        const prompt = [
          context(),
          "",
          "Hypothèses du groupe (index | texte). Ne réécris pas leur texte :",
          ...hyps.map((h, i) => `${i} | ${h.text}`),
          "",
          `Donne le statut et la justification des hypothèses d'index : ${todo.map((t) => t.i).join(", ")}.`,
        ].join("\n");
        const { value, errors } = await callChecked("hypotheses", prompt, "Hypothèses", (v) => {
          const errs = v.hypotheses.flatMap((h) => textIssues(`hypothèse ${h.index}`, h.justification));
          const missing = todo.filter((t) => !v.hypotheses.some((h) => h.index === t.i)).map((t) => t.i);
          if (missing.length) errs.push(`hypothèses manquantes : ${missing.join(", ")}`);
          return errs;
        });
        if (errors.length) flag("Hypothèses", `corrigé automatiquement : ${errors.join(" ; ")}`);
        const byIndex = new Map(value.hypotheses.map((h) => [h.index, h]));
        let n = 0;
        for (const { it, i } of todo) {
          const h = byIndex.get(i);
          if (!h) {
            flag("Hypothèses", `pas de statut reçu pour « ${it.text} »`);
            continue;
          }
          const status = STATUS[h.statut];
          let just = polish(h.justification);
          if (status === "partial") just = withPartialPrefix(just);
          patchItem("pistes", it.id, (cur) => stamp({ ...cur, status, detail: just }));
          n++;
        }
        for (const v of value.aVerifier ?? []) flag("Hypothèses", v);
        step("hypotheses", "done", `${n} hypothèse(s)`);
      }
    } catch (e) {
      step("hypotheses", "error", (e as Error).message);
      flag("Hypothèses", `étape en échec (${(e as Error).message})`);
    }
  }

  // ---------- 3 et 4. éléments du plan ----------
  const element = async (field: "etude" | "realisation", it: ListItem) => {
    const kind: ElementKind = field;
    const id = `${field}:${it.id}`;
    const where = `${field === "etude" ? "Étude" : "Réalisation"} « ${it.text} »`;
    if (!force && isManualPlan(it)) {
      step(id, "skipped", "description, points ou intérêt écrits à la main (Forcer pour écraser)");
      return;
    }
    // Sous-parties prévues par le groupe : étapes déjà notées sous l'élément (avant toute génération)
    // et sous-éléments de la liste. Elles doivent toutes être traitées, puis sont fondues dans l'élément.
    const all = content[field] as ListItem[];
    const at = all.findIndex((x) => x.id === it.id);
    const children: ListItem[] = [];
    for (let k = at + 1; k < all.length && all[k].level > 0; k++) children.push(all[k]);
    const subParts = [...(it.genHash ? [] : (it.etapes ?? [])), ...children.map((c) => c.text)].map((s) => s.trim()).filter(Boolean);
    step(id, "running");
    try {
      const prompt = [
        context(),
        "",
        `Tâche : rédige le détail de l'élément ${field === "etude" ? "d'étude" : "de réalisation"} « ${it.text} ».`,
        field === "realisation"
          ? "Explique comment le faire : concrètement (console, menu, réglages) quand l'outil est connu par l'énoncé, les ressources ou les prosits précédents, sinon la démarche théorique. Donne description et etapes ; points, tableau et interet seulement s'ils apportent quelque chose."
          : "Explique la notion et comment elle s'applique à l'entreprise du scénario. Donne description, 3 à 5 points, interet ; tableau seulement s'il clarifie.",
        ...(subParts.length
          ? [
              "Sous-parties prévues par le groupe pour cet élément, à traiter toutes, dans cet ordre :",
              ...subParts.map((s, k) => `${k + 1}) ${s}`),
              field === "realisation"
                ? "Chaque sous-partie devient une ou plusieurs étapes."
                : "Chaque sous-partie devient un point (label de 1 à 5 mots qui la nomme) ou une ligne du tableau.",
            ]
          : []),
        "Ne répète pas le contenu des autres éléments du plan.",
      ].join("\n");
      const key = field === "etude" ? "etude" : "realisation";
      const { value, errors } = await callChecked(key, prompt, where, (v) => [...lintElement(toElement(v), kind), ...coverageIssues(toElement(v), subParts)]);
      let el = toElement(value);
      if (errors.length) {
        const fixed = autoFix(el, kind);
        el = fixed.el;
        flag(where, `corrigé automatiquement après relance : ${[...errors, ...fixed.notes].join(" ; ")}`);
      } else el = autoFix(el, kind).el; // nettoyage (markdown résiduel, espaces) sans note
      // sous-parties toujours absentes : remises telles quelles pour ne rien perdre du plan du groupe
      const missing = subParts.filter((s) => coverageIssues(el, [s]).length);
      if (missing.length) {
        if (kind === "realisation") el = { ...el, etapes: [...(el.etapes ?? []), ...missing] };
        else el = { ...el, points: [...(el.points ?? []), ...missing.map((s) => ({ label: s, text: "à compléter." }))] };
        flag(where, `sous-partie(s) du groupe non développée(s), reprise(s) telle(s) quelle(s) : ${missing.join(" ; ")}`);
      }
      for (const v of value.aVerifier ?? []) flag(where, v);
      const childIds = new Set(children.map((c) => c.id));
      setField(
        field,
        (content[field] as ListItem[]).filter((x) => !childIds.has(x.id)).map((x) => (x.id === it.id ? stamp(applyElement(x, el)) : x)),
      );
      step(id, "done");
    } catch (e) {
      step(id, "error", (e as Error).message);
      flag(where, `génération en échec (${(e as Error).message})`);
    }
  };
  const jobs: [("etude" | "realisation"), ListItem][] = [
    ...(sections.has("etudes") ? etudes.map((it): ["etude", ListItem] => ["etude", it]) : []),
    ...(sections.has("realisations") ? reals.map((it): ["realisation", ListItem] => ["realisation", it]) : []),
  ];
  await pool(jobs, input.concurrency ?? 3, ([f, it]) => element(f, it));

  // Redites entre éléments : signalées, pas corrigées.
  const descs = [...list("etude"), ...list("realisation")].filter((i) => i.description?.trim());
  for (let a = 0; a < descs.length; a++)
    for (let b = a + 1; b < descs.length; b++)
      if (jaccard(descs[a].description!, descs[b].description!) >= 0.8) flag("Plan d'action", `« ${descs[a].text} » et « ${descs[b].text} » ont des descriptions presque identiques`);

  // ---------- 5. tests ----------
  if (sections.has("tests")) {
    const current = list("tests");
    if (!force && current.some(isManual)) step("tests", "skipped", "tests modifiés à la main (Forcer pour écraser)");
    else {
      step("tests", "running");
      try {
        const prompt = [context(), "", "Tâche : rédige la partie Tests qui valide la solution de réalisation (5 à 8 lignes, puis 2 à 3 vérifications)."].join("\n");
        const { value, errors } = await callChecked("tests", prompt, "Tests", (v) => {
          const errs: string[] = [];
          if (v.lignes.length < 5 || v.lignes.length > 8) errs.push(`${v.lignes.length} lignes de test (5 à 8 attendues)`);
          if (v.verifications.length < 2 || v.verifications.length > 3) errs.push(`${v.verifications.length} vérifications (2 à 3 attendues)`);
          v.lignes.forEach((l, i) => errs.push(...textIssues(`test ${i + 1}`, `${l.scenario} ${l.action} ${l.resultat}`)));
          return errs;
        });
        if (errors.length) flag("Tests", `corrigé automatiquement : ${errors.join(" ; ")}`);
        const lignes = dedupe(value.lignes, (l) => `${l.scenario} ${l.action}`).kept.slice(0, 8);
        const t = Date.now().toString(36);
        if (value.intro.trim() && (force || !text("testsIntro").trim())) setField("testsIntro", polish(value.intro));
        setField(
          "tests",
          lignes.map((l, k) => stamp({ id: `test-${t}-${k}`, text: polish(l.scenario), level: 0, detail: polish(l.action), cells: [polish(l.resultat)] })),
        );
        setField(
          "verifications",
          value.verifications.slice(0, 3).map((v, k) => ({ id: `verif-${t}-${k}`, text: polish(v), level: 0 })),
        );
        for (const v of value.aVerifier ?? []) flag("Tests", v);
        step("tests", "done", `${lignes.length} test(s)`);
      } catch (e) {
        step("tests", "error", (e as Error).message);
        flag("Tests", `étape en échec (${(e as Error).message})`);
      }
    }
  }

  return { at: new Date().toISOString(), model: input.model, aVerifier: [...new Set(aVerifier)], citations };
}

function stripCitationsDeep(v: unknown): unknown {
  if (typeof v === "string") return v.replace(/\s?\[(?:web:)?\d+(?:[,\s]+(?:web:)?\d+)*\]/g, "");
  if (Array.isArray(v)) return v.map(stripCitationsDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, stripCitationsDeep(x)]));
  return v;
}

/** Réponse validée → élément du plan (points « texte » renommés). */
function toElement(v: {
  description: string;
  points?: { label: string; texte: string }[] | null;
  tableau?: { intro?: string | null; entetes: string[]; lignes: string[][] } | null;
  etapes?: string[] | null;
  interet?: string | null;
}): GenElement {
  return {
    description: v.description,
    points: v.points?.map((p) => ({ label: p.label, text: p.texte })) ?? null,
    tableau: v.tableau && v.tableau.entetes.length ? v.tableau : null,
    etapes: v.etapes ?? null,
    interet: v.interet ?? null,
  };
}

/**
 * Écrit l'élément généré dans l'élément de liste : description, points, tableau → blocs
 * (phrase d'introduction + tableau), étapes, intérêt. Les sous-éléments et le titre ne changent pas.
 */
export function applyElement(it: ListItem, el: GenElement): ListItem {
  const blocks: RichBlock[] = [];
  if (el.tableau) {
    if (el.tableau.intro?.trim()) blocks.push({ id: blockId(), type: "text", text: polish(el.tableau.intro) });
    blocks.push({ id: blockId(), type: "table", header: true, rows: [el.tableau.entetes.map(polish), ...el.tableau.lignes.map((l) => l.map(polish))] });
  }
  const next: ListItem = {
    id: it.id,
    text: it.text,
    level: it.level,
    description: polish(el.description),
    ...(el.points?.length ? { points: el.points.map((p) => ({ ...(p.label.trim() ? { label: polish(p.label) } : {}), texte: polish(p.text) })) } : {}),
    ...(blocks.length ? { blocks } : {}),
    ...(el.etapes?.length ? { etapes: el.etapes.map(polish) } : {}),
    ...(el.interet?.trim() ? { interet: polish(el.interet) } : {}),
  };
  return next;
}
