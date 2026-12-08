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

export const DISABLED_HINT = "service non configuré : complète .env (voir .env.example) puis redémarre le serveur.";

export class AiError extends Error {
  /** Le message est affiché à l'écran : il ne nomme pas le service. Le détail reste dans le journal du serveur. */
  constructor(
    public status: number,
    public detail: string,
  ) {
    super(AiError.describe(status));
  }
  static describe(status: number): string {
    if (status === 401 || status === 403) return "Accès au service refusé : vérifie la clé dans .env.";
    if (status === 429) return "Trop de demandes, réessaie dans un instant.";
    if (status === 402) return "Crédit du service insuffisant.";
    return `Service indisponible (${status}), réessaie dans un instant.`;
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
