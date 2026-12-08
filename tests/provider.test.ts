import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { completeJson, streamAgent } from "@/lib/ai/perplexity";
import { assistantConfig, chatUrl } from "@/lib/ai/provider";

describe("choix de l'IA", () => {
  it("préfère le service compatible OpenAI dès que AI_BASE_URL est rempli", () => {
    expect(assistantConfig({ AI_BASE_URL: "http://x/v1", AI_MODEL: "m", PERPLEXITY_API_KEY: "p" })).toEqual({ enabled: true, provider: "compatible", model: "m" });
    expect(assistantConfig({ AI_BASE_URL: "http://x/v1" }).enabled).toBe(false); // modèle manquant
    expect(assistantConfig({ PERPLEXITY_API_KEY: "p" })).toEqual({ enabled: true, provider: "perplexity", model: "perplexity/sonar" });
    expect(assistantConfig({}).enabled).toBe(false);
  });
  it("complète l'adresse de discussion", () => {
    expect(chatUrl("http://x/v1/")).toBe("http://x/v1/chat/completions");
    expect(chatUrl("http://x/v1/chat/completions")).toBe("http://x/v1/chat/completions");
  });
});

describe("service compatible OpenAI (faux serveur local)", () => {
  let server: Server;
  let received: { url?: string; auth?: string; body: Record<string, unknown> }[] = [];
  let reply: (body: Record<string, unknown>) => [number, string];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (d) => (raw += d));
      req.on("end", () => {
        const body = JSON.parse(raw);
        received.push({ url: req.url, auth: req.headers.authorization, body });
        const [status, text] = reply(body);
        res.writeHead(status).end(text);
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
  afterAll(() => void server.close());
  afterEach(() => {
    vi.unstubAllEnvs();
    received = [];
  });
  const use = () => {
    vi.stubEnv("AI_BASE_URL", `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
    vi.stubEnv("AI_MODEL", "modele-test");
    vi.stubEnv("AI_API_KEY", "");
  };
  const ok = (content: string): [number, string] => [200, JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] })];
  const ask = () => completeJson({ system: "s", user: "u", schemaName: "n", schema: { type: "object" } });

  it("demande du JSON, sans clé quand le service n'en veut pas", async () => {
    use();
    reply = () => ok('{"a":1}');
    expect(await ask()).toEqual({ content: '{"a":1}', sources: [], truncated: false });
    expect(received[0]).toMatchObject({ url: "/v1/chat/completions", auth: undefined, body: { model: "modele-test", max_tokens: 2000, response_format: { type: "json_schema" } } });
  });

  it("réessaie sans les options refusées", async () => {
    use();
    reply = (b) => {
      if ("max_tokens" in b) return [400, "use max_completion_tokens"];
      return b.response_format ? [400, "response_format non géré"] : ok("{}");
    };
    expect((await ask()).content).toBe("{}");
    expect(received).toHaveLength(4);
    expect(received[3].body).toMatchObject({ max_completion_tokens: 2000 });
  });

  it("explique une clé refusée sans parler de Perplexity", async () => {
    use();
    reply = () => [401, "{}"];
    await expect(ask()).rejects.toThrow("vérifie la clé dans .env");
  });

  it("diffuse la réponse de l'assistant au fil de l'eau", async () => {
    use();
    reply = () => [200, ['data: {"choices":[{"delta":{"content":"Bon"}}]}', 'data: {"choices":[{"delta":{"content":"jour"}}]}', "data: [DONE]", ""].join("\n\n")];
    let text = "";
    for await (const ev of streamAgent({ instructions: "s", input: [{ role: "user", content: "u" }] })) if (ev.type === "text") text += ev.text;
    expect(text).toBe("Bonjour");
    expect(received[0].body).toMatchObject({ stream: true, messages: [{ role: "system" }, { role: "user" }] });
  });
});
