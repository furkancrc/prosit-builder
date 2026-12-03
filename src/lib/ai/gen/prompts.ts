import { z } from "zod";

/** Consignes système envoyées à chaque appel de génération (reprises telles quelles du cahier des charges). */
export const SYSTEM_PROMPT = `Tu rédiges le contenu d'un prosit retour pour un étudiant ingénieur CESI (FISA A3, bloc SI et Sécurité).
Tu réponds uniquement avec le JSON demandé.

Règles d'écriture :
- Français, phrases courtes et précises. Pas de markdown, pas d'emoji, pas de références [1].
- Toujours appliquer au scénario : nom de l'entreprise, ses services et les noms réels de son
  infrastructure (serveurs, domaine, groupes, partages) tels qu'ils figurent dans l'énoncé ou dans
  les prosits retour précédents fournis. N'invente jamais un nom de serveur, de groupe ou de partage :
  s'il n'est pas connu, désigne-le de façon générique (« le contrôleur de domaine », « le serveur de fichiers »).
- Appuie-toi sur les sources fournies. Si une information n'y figure pas, formule-la prudemment
  et ajoute une phrase dans "aVerifier".

Définitions : 1 à 2 phrases, définition précise puis lien avec le scénario.
Si le terme est probablement confondu avec un autre (NFS/NTFS, partage/réplication…), le signaler en une phrase.

Hypothèses : statut "validee", "partielle" ou "non_validee".
Justification de 1 à 2 phrases tirée des sources, sans recopier l'hypothèse, sans symbole.

Élément d'étude :
- description : 1 phrase (35 mots max) qui explique la notion.
- points : 3 à 5 points, "label" de 1 à 5 mots, "texte" de 30 mots max.
- tableau : seulement s'il clarifie (comparaison, application au scénario) ; 2 à 5 colonnes,
  8 lignes max, 15 mots max par cellule.
- interet : 1 phrase reliée au besoin de l'entreprise du scénario, sans écrire "Intérêt :".

Élément de réalisation :
- description : 1 phrase.
- etapes : 3 à 10 étapes, une phrase d'action chacune, qui nomme la console Windows et le chemin
  de menu avec " > " (ex. Gestionnaire de serveur > Outils > Sauvegarde Windows Server).
- INTERDIT : commandes PowerShell, CMD, scripts, code, chemins de registre.
- tableau facultatif (ex. comparaison de solutions).

Tests : 5 à 8 lignes { scenario, action, resultat } concrètes et vérifiables,
puis 2 à 3 vérifications complémentaires.`;

/** Exemple fictif du niveau attendu (few-shot), donné à chaque appel. */
export const FEW_SHOT = {
  hypotheses: [
    {
      index: 0,
      statut: "partielle",
      justification:
        "C'est partiellement vrai : un second point d'accès répartit les appareils et améliore la couverture. Mais les visiteurs et le personnel restent sur le même réseau : il ne les sépare pas.",
    },
    {
      index: 2,
      statut: "non_validee",
      justification:
        "Masquer le nom du réseau ne l'isole pas : il reste détectable, et un appareil connecté atteint les mêmes machines. Seule une séparation avec filtrage répond au besoin.",
    },
  ],
  etude: {
    titre: "Comprendre le plan d'adressage.",
    description:
      "Un plan d'adressage attribue un sous-réseau à chaque usage : l'adresse d'un appareil indique alors à quel groupe il appartient, ce qui simplifie le filtrage et le dépannage.",
    tableau: {
      entetes: ["VLAN", "Usage", "Application à la médiathèque"],
      lignes: [
        ["10", "Personnel", "Postes de prêt et portables des bibliothécaires"],
        ["20", "Visiteurs", "Wi-Fi public, limité à l'accès internet"],
        ["99", "Gestion", "Interfaces du commutateur et des points d'accès"],
      ],
    },
    interet: "Les règles de filtrage s'écrivent par sous-réseau, sans devoir lister chaque appareil.",
  },
  realisation: {
    titre: "Comprendre l'origine du ralentissement.",
    description: "Avant de modifier le réseau, on établit ce qui ralentit, à quel moment, et quels appareils sont concernés.",
    etapes: [
      "Consulter les journaux du point d'accès (interface d'administration > Journaux) pour relever le nombre d'appareils et les coupures.",
      "Mesurer le débit et la latence depuis le poste de prêt, une fois au calme et une fois aux heures d'affluence.",
      "Consigner les résultats avec leur date : ils serviront de référence après les changements.",
    ],
  },
  tests: {
    lignes: [
      { scenario: "Visiteur cherchant l'imprimante", action: "Depuis le Wi-Fi public, tenter de joindre l'imprimante", resultat: "L'imprimante reste injoignable" },
      { scenario: "Poste de prêt aux heures d'affluence", action: "Mesurer la latence vers le serveur", resultat: "La latence reste sous 30 ms" },
    ],
    verifications: ["Comparer les mesures aux relevés faits avant la segmentation."],
  },
};

export const FEW_SHOT_TEXT = `Exemple de niveau attendu (autre prosit : ne recopie ni son contenu ni ses noms de serveurs ou de dossiers, sauf s'ils figurent aussi dans l'énoncé ou les prosits précédents) :\n${JSON.stringify(FEW_SHOT, null, 1)}`;

// ---------- schémas (zod pour valider, JSON Schema non récursif pour response_format) ----------

const str = { type: "string" } as const;
const strArr = { type: "array", items: str } as const;
const obj = (properties: Record<string, unknown>, required: string[]) => ({ type: "object", properties, required, additionalProperties: false });

const tableJson = obj({ intro: str, entetes: strArr, lignes: { type: "array", items: strArr } }, ["entetes", "lignes"]);
const pointJson = obj({ label: str, texte: str }, ["label", "texte"]);

export const SCHEMAS = {
  relecture: {
    name: "relecture",
    json: obj(
      {
        entreprise: str,
        services: strArr,
        textes: { type: "array", items: obj({ id: str, texte: str }, ["id", "texte"]) },
      },
      ["entreprise", "services", "textes"],
    ),
    zod: z.object({
      entreprise: z.string().default(""),
      services: z.array(z.string()).default([]),
      textes: z.array(z.object({ id: z.string(), texte: z.string() })).default([]),
    }),
  },
  definitions: {
    name: "definitions",
    json: obj(
      {
        definitions: { type: "array", items: obj({ id: str, definition: str }, ["id", "definition"]) },
        aVerifier: strArr,
      },
      ["definitions", "aVerifier"],
    ),
    zod: z.object({
      definitions: z.array(z.object({ id: z.string(), definition: z.string() })),
      aVerifier: z.array(z.string()).nullish(),
    }),
  },
  hypotheses: {
    name: "hypotheses",
    json: obj(
      {
        hypotheses: { type: "array", items: obj({ index: { type: "integer" }, statut: { type: "string", enum: ["validee", "partielle", "non_validee"] }, justification: str }, ["index", "statut", "justification"]) },
        aVerifier: strArr,
      },
      ["hypotheses", "aVerifier"],
    ),
    zod: z.object({
      hypotheses: z.array(z.object({ index: z.number().int(), statut: z.enum(["validee", "partielle", "non_validee"]), justification: z.string() })),
      aVerifier: z.array(z.string()).nullish(),
    }),
  },
  etude: {
    name: "element_etude",
    json: obj(
      { description: str, points: { type: "array", items: pointJson }, tableau: tableJson, interet: str, aVerifier: strArr },
      ["description", "points", "interet", "aVerifier"],
    ),
    zod: z.object({
      description: z.string(),
      points: z.array(z.object({ label: z.string(), texte: z.string() })).nullish(),
      tableau: z.object({ intro: z.string().nullish(), entetes: z.array(z.string()), lignes: z.array(z.array(z.string())) }).nullish(),
      interet: z.string().nullish(),
      aVerifier: z.array(z.string()).nullish(),
    }),
  },
  realisation: {
    name: "element_realisation",
    json: obj(
      { description: str, etapes: strArr, points: { type: "array", items: pointJson }, tableau: tableJson, interet: str, aVerifier: strArr },
      ["description", "etapes", "aVerifier"],
    ),
    zod: z.object({
      description: z.string(),
      etapes: z.array(z.string()),
      points: z.array(z.object({ label: z.string(), texte: z.string() })).nullish(),
      tableau: z.object({ intro: z.string().nullish(), entetes: z.array(z.string()), lignes: z.array(z.array(z.string())) }).nullish(),
      interet: z.string().nullish(),
      aVerifier: z.array(z.string()).nullish(),
    }),
  },
  tests: {
    name: "tests",
    json: obj(
      {
        intro: str,
        lignes: { type: "array", items: obj({ scenario: str, action: str, resultat: str }, ["scenario", "action", "resultat"]) },
        verifications: strArr,
        aVerifier: strArr,
      },
      ["intro", "lignes", "verifications", "aVerifier"],
    ),
    zod: z.object({
      intro: z.string().default(""),
      lignes: z.array(z.object({ scenario: z.string(), action: z.string(), resultat: z.string() })),
      verifications: z.array(z.string()).default([]),
      aVerifier: z.array(z.string()).nullish(),
    }),
  },
} as const;

export type SchemaKey = keyof typeof SCHEMAS;
