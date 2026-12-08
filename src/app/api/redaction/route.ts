import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, jsonError } from "@/lib/api";
import { getProsit } from "@/lib/db";
import { DocTypeSchema } from "@/lib/schema";
import { prositContext } from "@/lib/ai/context";
import { assistantConfig, AiError, streamAgent } from "@/lib/ai/perplexity";
import { DISABLED_HINT } from "@/lib/ai/provider";
import { buildInstructions } from "@/lib/ai/prompt";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export function GET() {
  // seul l'état activé / désactivé part au navigateur
  return NextResponse.json({ enabled: assistantConfig().enabled });
}

const BodySchema = z.object({
  prositId: z.string().min(1).max(64),
  type: DocTypeSchema,
  /** Rubrique en cours, donnée comme indice à l'assistant. */
  focus: z.string().max(200).optional(),
  /** Réponse longue attendue (rubrique entière renvoyée au complet). */
  long: z.boolean().optional(),
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(60000) }))
    .min(1)
    .max(40)
    .refine((m) => m[m.length - 1].role === "user", "Le dernier message doit venir de l'utilisateur"),
});

/**
 * Pose une question à l'assistant. Le serveur relit le prosit enregistré (aller + retour) et les liens d'aide,
 * puis renvoie la réponse en NDJSON : {t:"links"}, {t:"delta"}…, {t:"sources"}, {t:"done"} ou {t:"error"}.
 */
export function POST(req: Request) {
  return handle(async () => {
    const cfg = assistantConfig();
    if (!cfg.enabled) return jsonError(503, `Aide désactivée : ${DISABLED_HINT}`);
    const body = BodySchema.parse(await req.json());
    const prosit = getProsit(body.prositId);
    if (!prosit) return jsonError(404, "Prosit introuvable");

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (o: unknown) => controller.enqueue(encoder.encode(JSON.stringify(o) + "\n"));
        try {
          const { context, links } = (await prositContext(prosit.id, body.type, body.focus))!;
          send({ t: "links", links: links.map((l) => ({ url: l.url, ok: l.ok, title: l.title, error: l.error })) });
          // Le contexte (document + ressources) est rattaché à la dernière question : il reflète toujours l'état actuel.
          const messages = body.messages.map((m, i) =>
            i === body.messages.length - 1 ? { role: m.role, content: `${context}\n\n---\nDemande de l'étudiant :\n${m.content}` } : m,
          );
          for await (const ev of streamAgent({ instructions: buildInstructions(), input: messages, signal: req.signal, maxTokens: body.long ? 12000 : undefined })) {
            if (ev.type === "text") send({ t: "delta", text: ev.text });
            else send({ t: "sources", sources: ev.sources });
          }
          send({ t: "done" });
        } catch (e) {
          if (!req.signal.aborted) {
            console.error(e);
            send({ t: "error", error: e instanceof AiError ? e.message : "Erreur pendant la demande." });
          }
        } finally {
          try {
            controller.close();
          } catch {}
        }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
  });
}
