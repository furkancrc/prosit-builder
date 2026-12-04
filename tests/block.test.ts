import { describe, expect, it } from "vitest";
import { applyBlock, blockDisplay, blockFields, buildBlockPrompt, parseBlockAnswer, type BlockTarget } from "../src/lib/ai/block";
import type { Content, ListItem } from "../src/lib/schema";
import { RETOUR_TEMPLATE } from "../src/lib/templates";

const section = (title: string) => RETOUR_TEMPLATE.sections.find((s) => s.title === title)!;
const target = (title: string, content: Content): BlockTarget => ({ kind: "block", tab: "retour", section: title, nonce: "n", fields: blockFields(section(title), content) });
const answer = (json: unknown) => `Voici.\n\`\`\`prosit-bloc\n${JSON.stringify(json)}\n\`\`\`\nRésumé.`;

const aav: ListItem[] = [
  { id: "a", text: "[2] Décrire la virtualisation", level: 0, status: "valid", blocks: [{ id: "t", type: "text", text: "note" }] },
  { id: "b", text: "[3] Expérimenter Docker", level: 0 },
];

describe("IA sur une rubrique entière", () => {
  it("envoie le contenu avec un repère par élément", () => {
    const { prompt } = buildBlockPrompt(target("AAV", { objectifs: aav }), "corrige les fautes");
    expect(prompt).toContain("corrige les fautes");
    expect(prompt).toContain('"id": "e2"');
    expect(prompt).toContain("[3] Expérimenter Docker");
  });

  it("garde statut, contenu riche et « [n] » en tête ; ajoute et supprime", () => {
    const t = target("AAV", { objectifs: aav });
    const changes = parseBlockAnswer(t, answer({ objectifs: [{ id: "e1", texte: "[2] Expliquer la virtualisation [4]" }, { texte: "[5] Superviser", detail: "à revoir" }] }))!;
    const v = applyBlock(t, changes, { objectifs: aav }).objectifs as ListItem[];
    expect(v.map((i) => i.text)).toEqual(["[2] Expliquer la virtualisation", "[5] Superviser"]);
    expect(v[0]).toMatchObject({ id: "a", status: "valid", blocks: aav[0].blocks });
    expect(blockDisplay(t, answer({ objectifs: [{ id: "e1" }] }), false)).toContain("Supprimé : « [3] Expérimenter Docker »");
    // appliquer deux fois ne duplique rien
    expect(applyBlock(t, changes, { objectifs: v }).objectifs).toEqual(v);
  });

  it("ne perd pas ce qui a été saisi après la demande", () => {
    const t = target("AAV", { objectifs: aav });
    const changes = parseBlockAnswer(t, answer({ objectifs: [{ id: "e1", texte: aav[0].text }, { id: "e2", texte: "[3] Utiliser Docker" }] }))!;
    const now: ListItem[] = [{ ...aav[0], text: "[2] Retouché" }, { ...aav[1], status: "partial" }, { id: "c", text: "Nouveau", level: 0 }];
    const v = applyBlock(t, changes, { objectifs: now }).objectifs as ListItem[];
    expect(v.map((i) => i.text)).toEqual(["[2] Retouché", "[3] Utiliser Docker", "Nouveau"]);
    expect(v[1].status).toBe("partial");
  });

  it("rubrique à plusieurs champs : seuls les champs cités changent", () => {
    const content: Content = { etude: [{ id: "x", text: "Étudier SNMP", level: 0, points: [{ texte: "MIB" }] }], testsIntro: "Intro" };
    const t = target("Plan d’action", content);
    const changed = applyBlock(t, parseBlockAnswer(t, answer({ testsIntro: "Nouvelle intro" }))!, content);
    expect(changed).toEqual({ testsIntro: "Nouvelle intro" });
  });

  it("réponse tronquée : rien à appliquer", () => {
    const t = target("AAV", { objectifs: aav });
    expect(parseBlockAnswer(t, '```prosit-bloc\n{"objectifs": [{"texte": "x"')).toBeNull();
    expect(blockDisplay(t, '```prosit-bloc\n{"obj', true)).toContain("Préparation");
  });
});
