/**
 * Choix de l'IA. Deux possibilités, réglées par les variables d'environnement :
 * - un service « compatible OpenAI » (AI_BASE_URL + AI_MODEL, AI_API_KEY si le service en demande une) ;
 * - sinon Perplexity (PERPLEXITY_API_KEY), qui ajoute la recherche web et les sources.
 * Module pur (pas de réseau), testable.
 */
export type Provider = "perplexity" | "compatible";

export interface AssistantConfig {
  enabled: boolean;
  provider: Provider;
  model: string;
}

type Env = Record<string, string | undefined>;

/** Réglages publics (renvoyés au navigateur) : jamais de clé ni d'adresse. */
export function assistantConfig(env: Env = process.env): AssistantConfig {
  if (env.AI_BASE_URL?.trim()) {
    const model = env.AI_MODEL?.trim() ?? "";
    return { enabled: !!model, provider: "compatible", model };
  }
  return { enabled: !!env.PERPLEXITY_API_KEY, provider: "perplexity", model: env.PERPLEXITY_MODEL || "perplexity/sonar" };
}

/** Adresse de discussion d'un service compatible OpenAI (« …/v1 » ou l'adresse complète). */
export function chatUrl(base: string): string {
  const clean = base.trim().replace(/\/+$/, "");
  return clean.endsWith("/chat/completions") ? clean : `${clean}/chat/completions`;
}

export const PROVIDER_LABEL: Record<Provider, string> = { perplexity: "Perplexity", compatible: "IA" };

export const DISABLED_HINT = "configure une IA dans .env (PERPLEXITY_API_KEY, ou AI_BASE_URL et AI_MODEL) puis redémarre le serveur.";

export class AiError extends Error {
  constructor(
    public status: number,
    detail: string,
    provider: Provider = assistantConfig().provider,
  ) {
    super(AiError.describe(status, detail, provider));
  }
  static describe(status: number, detail: string, provider: Provider): string {
    const name = provider === "perplexity" ? "Perplexity" : "du service d’IA";
    const keyVar = provider === "perplexity" ? "PERPLEXITY_API_KEY" : "AI_API_KEY";
    if (status === 401 || status === 403) return `Clé API ${name} refusée : vérifie ${keyVar}.`;
    if (status === 429) return `Limite de requêtes ${name} atteinte, réessaie dans un instant.`;
    if (status === 402) return `Crédit ${name} insuffisant.`;
    let msg = detail;
    try {
      const j = JSON.parse(detail);
      msg = j?.error?.message ?? j?.message ?? detail;
    } catch {}
    return `Erreur ${name} (${status})${msg ? ` : ${String(msg).slice(0, 300)}` : ""}`;
  }
}

export interface CompatibleRequest {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  model: string;
  maxTokens: number;
}

/** Façon de demander le JSON et la taille de réponse : tous les services n'acceptent pas les mêmes options. */
export interface CompatibleMode {
  format: "schema" | "object" | "none";
  tokens: "max_tokens" | "max_completion_tokens";
}

export function compatibleBody(r: CompatibleRequest, mode: CompatibleMode) {
  // le schéma est aussi écrit dans la consigne : les services qui ignorent response_format le suivent ainsi
  const system = `${r.system}\n\nRéponds uniquement par un objet JSON conforme à ce schéma, sans texte autour :\n${JSON.stringify(r.schema)}`;
  return {
    model: r.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: r.user },
    ],
    [mode.tokens]: r.maxTokens,
    ...(mode.format === "schema" ? { response_format: { type: "json_schema", json_schema: { name: r.schemaName, schema: r.schema } } } : {}),
    ...(mode.format === "object" ? { response_format: { type: "json_object" } } : {}),
  };
}

/** Après un refus (400 / 422) : option suivante à essayer, ou `null` s'il n'y a plus rien à retirer. */
export function nextMode(mode: CompatibleMode, status: number, detail: string): CompatibleMode | null {
  if (status !== 400 && status !== 422) return null;
  if (mode.tokens === "max_tokens" && detail.includes("max_completion_tokens")) return { ...mode, tokens: "max_completion_tokens" };
  if (mode.format === "schema") return { ...mode, format: "object" };
  if (mode.format === "object") return { ...mode, format: "none" };
  return null;
}
