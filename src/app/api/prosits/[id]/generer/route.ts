import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, jsonError } from "@/lib/api";
import { getDocuments, getEnonce, getGeneration, getProsit, listProsits, setEnonce, setGeneration } from "@/lib/db";
import { mergeAllerIntoRetour } from "@/lib/templates";
import { pickPrevious, retourSummary } from "@/lib/ai/gen/history";
import { effectiveMeta } from "@/lib/meta";
import { assistantConfig, completeJson, AiError } from "@/lib/ai/perplexity";
import { DISABLED_HINT } from "@/lib/ai/provider";
import { GEN_SECTIONS, runGeneration, type GenEvent, type ModelCaller } from "@/lib/ai/gen/pipeline";
import { SCHEMAS, SYSTEM_PROMPT } from "@/lib/ai/gen/prompts";
import { extractJson } from "@/lib/ai/gen/text";
import { startHeartbeat } from "@/lib/ai/gen/heartbeat";
import { searchDomains } from "@/lib/sources";
import type { GenerationInfo, Meta } from "@/lib/schema";

export const dynamic = "force-dynamic";
export const maxDuration = 600;
type Ctx = { params: Promise<{ id: string }> };

/** Ce qui part au navigateur : sans le nom du modèle. */
const publicInfo = ({ model: _model, ...info }: GenerationInfo) => info;

const META_KEYS: (keyof Meta)[] = ["nom", "theme", "numero", "bloc", "date", "auteur", "groupe", "lien"];

/** État de la génération : assistant activé, énoncé enregistré, points à vérifier de la dernière génération. */
export function GET(_req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    if (!getProsit(id)) return jsonError(404, "Prosit introuvable");
    const cfg = assistantConfig();
    return NextResponse.json({ enabled: cfg.enabled, enonce: getEnonce(id), generation: publicInfo(getGeneration(id)) });
  });
}

/** Met à jour la liste des points à vérifier (point traité retiré par l'étudiant). */
export function PUT(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    if (!getProsit(id)) return jsonError(404, "Prosit introuvable");
    const { aVerifier } = z.object({ aVerifier: z.array(z.string().max(1000)).max(300) }).parse(await req.json());
    const info = { ...getGeneration(id), aVerifier };
    setGeneration(id, info);
    return NextResponse.json({ generation: publicInfo(info) });
  });
}

const BodySchema = z.object({
  sections: z.array(z.enum(GEN_SECTIONS)).min(1),
  force: z.boolean().optional(),
  only: z.object({ field: z.enum(["etude", "realisation"]), itemId: z.string().min(1).max(64) }).optional(),
  /** Énoncé collé : enregistré avec le prosit avant la génération. */
  enonce: z.string().max(60000).optional(),
});

/**
 * Génère le prosit retour section par section et renvoie la progression en NDJSON :
 * {t:"plan"}, {t:"step"}…, {t:"field", key, value}… (contenu à appliquer au retour), puis {t:"done", generation} ou {t:"error"}.
 * Le serveur n'enregistre pas le contenu : l'éditeur l'applique (annulable) et l'enregistre.
 */
export function POST(req: Request, { params }: Ctx) {
  return handle(async () => {
    const { id } = await params;
    const cfg = assistantConfig();
    if (!cfg.enabled) return jsonError(503, `Aide désactivée : ${DISABLED_HINT}`);
    const body = BodySchema.parse(await req.json());
    const prosit = getProsit(id);
    if (!prosit) return jsonError(404, "Prosit introuvable");
    if (body.enonce !== undefined) setEnonce(id, body.enonce);

    const docs = getDocuments(id);
    const aller = docs.find((d) => d.type === "aller");
    const retour = docs.find((d) => d.type === "retour");
    if (!aller || !retour) return jsonError(404, "Documents introuvables");
    const base = Object.fromEntries(META_KEYS.map((k) => [k, prosit[k] ?? ""])) as Meta;
    const domains = searchDomains(prosit.liensAide);
    const history = previousRetours(prosit);

    // Taille de réponse autorisée (jetons) : plus large pour un élément du plan (étapes + tableau), puis encore
    // après un incident, car une réponse coupée donne un JSON illisible.
    const BASE_TOKENS: Record<string, number> = { relecture: 4000, definitions: 4000, hypotheses: 3000, etude: 3500, realisation: 3500, tests: 3500 };
    const call: ModelCaller = async (key, prompt, attempt) => {
      const s = SCHEMAS[key];
      const base = BASE_TOKENS[key] ?? 3000;
      const { content, sources, truncated } = await completeJson({
        system: SYSTEM_PROMPT,
        user: prompt,
        schemaName: s.name,
        schema: s.json,
        domains,
        maxTokens: attempt === 0 ? base : Math.min(Math.round(base * 1.5), 6000),
        signal: AbortSignal.any([req.signal, AbortSignal.timeout(180_000)]),
      });
      if (truncated) throw new Error("réponse coupée (trop longue)"); // relancé avec une limite plus large
      return { json: extractJson(content), sources };
    };

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (o: unknown) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(o) + "\n"));
          } catch {}
        };
        const stopBeat = startHeartbeat(send);
        try {
          const info = await runGeneration(
            {
              meta: effectiveMeta(base, "retour", retour.metaOverrides),
              aller: aller.content,
              retour: retour.content,
              enonce: body.enonce ?? getEnonce(id),
              links: prosit.liensAide,
              sections: body.sections,
              force: body.force,
              only: body.only,
              model: cfg.model,
              history,
              signal: req.signal,
            },
            call,
            (e: GenEvent) => send(e),
          );
          const full = !body.only && GEN_SECTIONS.every((s) => body.sections.includes(s));
          const prev = getGeneration(id);
          const merged: GenerationInfo = full
            ? info
            : {
                ...info,
                aVerifier: [...new Set([...prev.aVerifier, ...info.aVerifier])],
                citations: [...prev.citations, ...info.citations.filter((c) => !prev.citations.some((p) => p.url === c.url && p.section === c.section))],
              };
          setGeneration(id, merged);
          send({ t: "done", generation: publicInfo(merged) });
        } catch (e) {
          if (!req.signal.aborted) {
            console.error(e);
            send({ t: "error", error: e instanceof AiError ? e.message : "Erreur pendant la génération." });
          }
        } finally {
          stopBeat();
          try {
            controller.close();
          } catch {}
        }
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no", // pas de mise en mémoire tampon par un proxy nginx
      },
    });
  });
}

/**
 * Prosits retour précédents du même bloc (même entreprise) : leur plan d'action décrit l'infrastructure
 * déjà en place, que la génération doit reprendre au lieu d'inventer des noms.
 */
function previousRetours(current: NonNullable<ReturnType<typeof getProsit>>): string {
  const parts: string[] = [];
  for (const p of pickPrevious(current, listProsits())) {
    const docs = getDocuments(p.id);
    const aller = docs.find((d) => d.type === "aller")?.content ?? {};
    const retour = docs.find((d) => d.type === "retour")?.content ?? {};
    const content = mergeAllerIntoRetour(aller, retour).content;
    const summary = retourSummary(p, content);
    if (summary.split("\n").length > 2) parts.push(summary);
  }
  return parts.join("\n\n").slice(0, 14000);
}
