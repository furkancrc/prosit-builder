import { z } from "zod";

/**
 * Sources d'un prosit (ressources données par l'école) collées en vrac :
 * liens Markdown « [titre](url) », URL nues avec leur libellé sur la ligne du dessus,
 * titres de catégorie (liens Scenari qui pointent tous vers la même page), doublons, paramètres utm…
 */

export type SourceKind = "web" | "youtube" | "pdf" | "payant" | "prive";

export const HelpLinkSchema = z.object({
  url: z.string().trim().url().max(1000).regex(/^https?:\/\//i, "Lien http(s) attendu"),
  title: z.string().trim().max(300).optional(),
  category: z.string().trim().max(120).optional(),
  /** Précision sur la partie utile (ex. « Chapitre 2 »). */
  note: z.string().trim().max(200).optional(),
});
export type HelpLink = z.infer<typeof HelpLinkSchema>;

/** Liens d'aide enregistrés : anciennes données (simples URL) acceptées et converties. */
export const HelpLinksSchema = z
  .array(z.union([z.string().trim().url().max(1000).regex(/^https?:\/\//i, "Lien http(s) attendu"), HelpLinkSchema]))
  .max(60)
  .transform((arr) => arr.map((l) => (typeof l === "string" ? { url: l } : l)));

export interface ParsedSource extends HelpLink {
  kind: SourceKind;
}

export interface ParseResult {
  sources: ParsedSource[];
  categories: string[];
  /** Remarques à montrer avant d'enregistrer (doublon retiré, lien suspect…). */
  warnings: string[];
}

const MD_LINK = /\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g;
const BARE_URL = /https?:\/\/[^\s<>"')\]]+/g;
const BULLET = /^\s*(?:[-*•·▪◦]|\d+[.)])\s+/;
const PAYWALL = ["techniques-ingenieur.fr"];
const PRIVATE = [/(^|\.)scenari\.cesi\.fr$/, /(^|\.)moodle\./, /(^|\.)ent\./, /(^|\.)teams\.microsoft\.com$/, /sharepoint\.com$/];

/** URL nettoyée : paramètres de suivi retirés, ponctuation finale retirée, vidéo YouTube normalisée. */
export function cleanUrl(raw: string): string {
  let s = raw.trim().replace(/[.,;:!?»]+$/, "");
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return s;
  }
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|mc_[ce]id$)/i.test(k)) u.searchParams.delete(k);
  u.hostname = u.hostname.toLowerCase();
  const yt = youtubeId(u);
  if (yt) {
    const t = u.searchParams.get("t");
    return `https://www.youtube.com/watch?v=${yt}${t ? `&t=${t}` : ""}`;
  }
  s = u.toString();
  return s.replace(/\?$/, "");
}

function youtubeId(u: URL): string | null {
  const h = u.hostname.replace(/^www\.|^m\./, "");
  if (h === "youtu.be") return u.pathname.slice(1) || null;
  if (h === "youtube.com") return u.searchParams.get("v") || u.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1] || null;
  return null;
}

/** Clé de dédoublonnage : sans fragment, sans « / » final, sans www, et sans le temps d'une vidéo. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    const yt = youtubeId(u);
    if (yt) return `yt:${yt}`;
    u.hash = "";
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function sourceKind(url: string): SourceKind {
  const host = hostOf(url);
  if (!host) return "web";
  if (PRIVATE.some((re) => re.test(host)) || /\/cas\//.test(url)) return "prive";
  if (host === "youtube.com" || host === "youtu.be" || host === "m.youtube.com") return "youtube";
  if (PAYWALL.some((d) => host === d || host.endsWith(`.${d}`))) return "payant";
  if (/\.pdf($|\?)/i.test(url)) return "pdf";
  return "web";
}

const cleanText = (s: string) =>
  s
    .replace(BULLET, "")
    .replace(/\s+/g, " ")
    .replace(/[\s\-–—:|]+$/, "")
    .trim();

/** Le titre ressemble à un nom de domaine (« Cybermalveillance.gouv.fr ») qui n'est pas celui du lien ? */
function titleDomainMismatch(title: string, url: string): string | null {
  const m = title.match(/\b([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:fr|com|org|net|gouv\.fr|eu|io))\b/i);
  if (!m) return null;
  const named = m[1].toLowerCase().replace(/^www\./, "");
  const host = hostOf(url);
  return host && !host.endsWith(named) && !named.endsWith(host) ? named : null;
}

/**
 * Découpe un bloc de liens collé en vrac en sources distinctes.
 * - « [Titre](url#) » dont l'URL revient avec plusieurs titres, ou finit par « # » : titre de catégorie.
 * - URL nue : son titre est la ligne de texte juste au-dessus (puce retirée).
 * - Ligne de texte juste après une source (« Chapitre 2 ») : précision ajoutée à cette source.
 */
export function parseBulkSources(text: string): ParseResult {
  const lines = text.split(/\r?\n/);

  // URL utilisées par plusieurs liens Markdown de titres différents → pages de catégories.
  const titlesByUrl = new Map<string, Set<string>>();
  for (const line of lines)
    for (const m of line.matchAll(MD_LINK)) {
      const set = titlesByUrl.get(m[2]) ?? new Set<string>();
      set.add(m[1].trim());
      titlesByUrl.set(m[2], set);
    }
  const isCategoryLink = (url: string, title: string) => /#$/.test(url) || ((titlesByUrl.get(url)?.size ?? 0) > 1 && !!title);

  const out: ParsedSource[] = [];
  const byKey = new Map<string, ParsedSource>();
  const categories: string[] = [];
  const warnings: string[] = [];
  let category: string | undefined;
  let pending: string | null = null; // ligne de texte en attente d'une URL
  let last: ParsedSource | null = null; // dernière source ajoutée (pour « Chapitre 2 »)

  const add = (rawUrl: string, title: string | undefined) => {
    const url = cleanUrl(rawUrl);
    let parsedOk = true;
    try {
      new URL(url);
    } catch {
      parsedOk = false;
    }
    if (!parsedOk) {
      warnings.push(`Lien ignoré (illisible) : ${rawUrl}`);
      return;
    }
    const key = urlKey(url);
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.title && title) existing.title = title;
      last = existing;
      return;
    }
    // Identifiant YouTube de 12 caractères dont les 11 premiers existent déjà : faute de frappe.
    const yt = key.startsWith("yt:") ? key.slice(3) : null;
    if (yt && yt.length !== 11) {
      const twin = [...byKey.keys()].find((k) => k.startsWith("yt:") && (yt.startsWith(k.slice(3)) || k.slice(3).startsWith(yt)));
      if (twin) {
        warnings.push(`Doublon probable retiré : ${url} (même vidéo que ${byKey.get(twin)!.url}, avec une faute de frappe).`);
        last = byKey.get(twin)!;
        return;
      }
      warnings.push(`Identifiant de vidéo inhabituel (${yt.length} caractères au lieu de 11) : ${url}`);
    }
    const src: ParsedSource = { url, kind: sourceKind(url), ...(title ? { title } : {}), ...(category ? { category } : {}) };
    const named = title && titleDomainMismatch(title, url);
    if (named) warnings.push(`« ${title} » pointe vers ${hostOf(url)}, pas vers ${named}.`);
    byKey.set(key, src);
    out.push(src);
    last = src;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      pending = null;
      continue;
    }
    const mdLinks = [...line.matchAll(MD_LINK)];
    if (mdLinks.length) {
      const rest = cleanText(line.replace(MD_LINK, " "));
      for (const m of mdLinks) {
        const linkTitle = cleanText(m[1]);
        if (isCategoryLink(m[2], linkTitle)) {
          category = linkTitle || category;
          if (category && !categories.includes(category)) categories.push(category);
          pending = null;
          last = null;
          continue;
        }
        const prefix = [pending, rest].filter(Boolean).join(" ");
        add(m[2], [prefix, linkTitle].filter(Boolean).join(" — ") || undefined);
        pending = null;
      }
      continue;
    }
    const bare = [...line.matchAll(BARE_URL)];
    if (bare.length) {
      const rest = cleanText(line.replace(BARE_URL, " "));
      for (const m of bare) add(m[0], [pending, rest].filter(Boolean).join(" — ") || undefined);
      pending = null;
      continue;
    }
    // ligne de texte seule
    const t = cleanText(line);
    if (!t) continue;
    if (!BULLET.test(rawLine) && last && pending === null && t.length <= 60 && /^(chapitre|partie|section|p\.|pages?|§|annexe)\b/i.test(t)) {
      const src: ParsedSource = last;
      if (!src.note?.split(", ").includes(t)) src.note = src.note ? `${src.note}, ${t}` : t;
      continue;
    }
    pending = pending ? `${pending} ${t}` : t;
  }

  for (const s of out) {
    if (s.kind === "prive") warnings.push(`Page privée (connexion requise), seul son titre sera utilisé : ${s.title ?? s.url}`);
    if (s.kind === "payant") warnings.push(`Article payant, seul son titre et son résumé public seront utilisés : ${s.title ?? s.url}`);
    if (s.kind === "youtube") warnings.push(`Vidéo : son contenu n'est pas lisible, seul son titre sera utilisé : ${s.title ?? s.url}`);
  }
  return { sources: out, categories, warnings };
}

/** Domaines à donner au filtre de recherche web (sources lisibles uniquement, sans doublon). */
export function searchDomains(sources: HelpLink[]): string[] {
  const set = new Set<string>();
  for (const s of sources) {
    const kind = sourceKind(s.url);
    if (kind === "prive" || kind === "youtube") continue;
    const h = hostOf(s.url);
    if (h) set.add(h);
  }
  return [...set];
}

/** Ajoute des sources à une liste existante sans doublon (le titre existant est complété s'il manquait). */
export function mergeLinks(current: HelpLink[], added: HelpLink[]): HelpLink[] {
  const out = current.map((l) => ({ ...l }));
  const keys = new Map(out.map((l, i) => [urlKey(l.url), i]));
  for (const a of added) {
    const i = keys.get(urlKey(a.url));
    const clean: HelpLink = { url: a.url, ...(a.title ? { title: a.title } : {}), ...(a.category ? { category: a.category } : {}), ...(a.note ? { note: a.note } : {}) };
    if (i === undefined) {
      keys.set(urlKey(a.url), out.length);
      out.push(clean);
    } else out[i] = { ...clean, ...out[i], title: out[i].title || a.title };
  }
  return out;
}
