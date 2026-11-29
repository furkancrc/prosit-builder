"use client";

import { useEffect, useRef, useState } from "react";
import { api, saveHelpLinks } from "@/lib/client-api";
import { mergeLinks, parseBulkSources, sourceKind, type HelpLink, type ParsedSource, type SourceKind } from "@/lib/sources";
import { parsePrositPage } from "@/lib/prosit-page";
import type { Content, GenerationInfo, ListItem } from "@/lib/schema";
import { GEN_SECTIONS, SECTION_LABELS, type GenSection } from "@/lib/ai/gen/sections";
import { IconSparkle, IconStop, IconTrash } from "./icons";

export interface GenRequest {
  /** Ne régénérer qu'un élément du plan (bouton sur l'élément). */
  only?: { field: "etude" | "realisation"; itemId: string; label: string; force?: boolean };
  sections?: GenSection[];
}

interface Props {
  open: boolean;
  request: GenRequest | null;
  onClose: () => void;
  prositId: string;
  links: HelpLink[];
  onLinksChange: (links: HelpLink[]) => void;
  /** AAV actuels du retour (recopiés tels quels, jamais envoyés à l'IA). */
  aav: ListItem[];
  onAav: (lines: string[]) => void;
  /** Enregistre les modifications en attente avant que le serveur relise le prosit. */
  beforeRun: () => Promise<void>;
  /** Début / fin d'une génération (regroupe les changements en une seule annulation). */
  onRunState: (running: boolean) => void;
  onField: (key: string, value: Content[string]) => void;
  onDone: (generation: GenerationInfo) => void;
}

type StepState = "pending" | "running" | "done" | "error" | "skipped";
interface Step {
  id: string;
  label: string;
  state: StepState;
  note?: string;
}

const INTERRUPTED =
  "La connexion s’est interrompue avant la fin (délai d’un proxy, réseau coupé, serveur redémarré). Ce qui était déjà généré est conservé (Ctrl+Z pour l’annuler) ; relance « Générer le retour » pour compléter le reste.";

const KIND_LABEL: Record<SourceKind, string> = { web: "page", youtube: "vidéo", pdf: "PDF", payant: "payant", prive: "privé" };

export function GenerateDialog(p: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<{ enabled: boolean; model: string } | null>(null);
  const [enonce, setEnonce] = useState("");
  const [paste, setPaste] = useState("");
  /** Page du prosit collée en entier (Ctrl+A) : découpée en énoncé, AAV et sources. */
  const [page, setPage] = useState("");
  const [pageSummary, setPageSummary] = useState<string | null>(null);
  const [pageSources, setPageSources] = useState<ParsedSource[]>([]);
  const [showDetail, setShowDetail] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [aavText, setAavText] = useState("");
  const [sections, setSections] = useState<Set<GenSection>>(new Set(GEN_SECTIONS));
  const [force, setForce] = useState(false);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GenerationInfo | null>(null);
  const abort = useRef<AbortController | null>(null);
  const single = p.request?.only;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (p.open && !d.open) {
      setSteps(null);
      setError(null);
      setResult(null);
      setWarnings([]);
      setPage("");
      setPageSummary(null);
      setPageSources([]);
      setAavText(p.aav.map((i) => i.text).join("\n"));
      setSections(new Set(p.request?.sections ?? GEN_SECTIONS));
      d.showModal();
      api<{ enabled: boolean; model: string; enonce: string }>(`/api/prosits/${p.prositId}/generer`)
        .then((r) => {
          setInfo({ enabled: r.enabled, model: r.model });
          setEnonce(r.enonce);
          if (p.request?.only && r.enabled) void run(r.enonce, true);
        })
        .catch((e) => setError((e as Error).message));
    } else if (!p.open && d.open) d.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.open]);

  /** Collage de toute la page : énoncé, AAV et sources remplis d'un coup (modifiables dans le détail). */
  function onPage(text: string) {
    setPage(text);
    if (!text.trim()) {
      setPageSummary(null);
      setPageSources([]);
      return;
    }
    const r = parsePrositPage(text);
    if (r.enonce) setEnonce(r.enonce);
    if (r.aav.length) setAavText(r.aav.join("\n"));
    setPageSources(r.sources);
    setWarnings(r.warnings);
    const fresh = mergeLinks(p.links, r.sources).length - p.links.length;
    setPageSummary(
      [
        r.enonce ? `énoncé de ${r.enonce.length.toLocaleString("fr-FR")} caractères` : "énoncé non trouvé",
        `${r.aav.length} AAV`,
        `${r.sources.length} source(s)${fresh < r.sources.length ? ` dont ${fresh} nouvelle(s)` : ""}`,
      ].join(" · "),
    );
  }

  async function addSources() {
    const parsed = parseBulkSources(paste);
    setWarnings(parsed.warnings);
    if (!parsed.sources.length) {
      setWarnings(["Aucun lien http(s) trouvé dans le texte collé."]);
      return;
    }
    try {
      p.onLinksChange(await saveHelpLinks(p.prositId, mergeLinks(p.links, parsed.sources)));
      setPaste("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function removeLink(url: string) {
    try {
      p.onLinksChange(await saveHelpLinks(p.prositId, p.links.filter((l) => l.url !== url)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function run(enonceText = enonce, onlyMode = false) {
    setError(null);
    setResult(null);
    setRunning(true);
    p.onRunState(true);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      // Sources trouvées dans la page collée : enregistrées avec le prosit avant la génération.
      if (!onlyMode && pageSources.length) {
        p.onLinksChange(await saveHelpLinks(p.prositId, mergeLinks(p.links, pageSources)));
        setPageSources([]);
      }
      // AAV : recopiés tels quels dans le retour, avant la génération (jamais envoyés à l'IA).
      if (!onlyMode) {
        const lines = aavText.split(/\r?\n/).map((l) => l.replace(/^\s*[-*•]\s*/, "").trim()).filter(Boolean);
        if (lines.join("\n") !== p.aav.map((i) => i.text).join("\n")) p.onAav(lines);
      }
      await p.beforeRun();
      const res = await fetch(`/api/prosits/${p.prositId}/generer`, {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          onlyMode && single
            ? { sections: ["etudes"], force: !!single.force, only: { field: single.field, itemId: single.itemId } }
            : { sections: GEN_SECTIONS.filter((s) => sections.has(s)), force, enonce: enonceText },
        ),
      });
      if (res.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).error ?? `Erreur ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      let finished = false; // « done » ou « error » reçu : la génération est allée au bout
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.t === "plan") setSteps((ev.steps as { id: string; label: string }[]).map((s) => ({ ...s, state: "pending" })));
          else if (ev.t === "step") setSteps((ss) => (ss ?? []).map((s) => (s.id === ev.id ? { ...s, state: ev.state, note: ev.note } : s)));
          else if (ev.t === "field") p.onField(ev.key, ev.value);
          else if (ev.t === "done") {
            finished = true;
            setResult(ev.generation);
            p.onDone(ev.generation);
          } else if (ev.t === "error") {
            finished = true;
            setError(ev.error);
          } // « ping » : simple maintien de connexion
        }
      }
      if (!finished) setError(INTERRUPTED);
    } catch (e) {
      const name = (e as Error).name;
      if (name === "AbortError") setError("Génération arrêtée : ce qui était déjà généré est conservé (Ctrl+Z pour l’annuler).");
      // flux coupé en route (proxy, réseau, serveur redémarré) : « network error », « terminated », « Failed to fetch »
      else if (name === "TypeError") setError(INTERRUPTED);
      else setError((e as Error).message);
    } finally {
      setRunning(false);
      p.onRunState(false);
      abort.current = null;
    }
  }

  const toggle = (s: GenSection) =>
    setSections((cur) => {
      const n = new Set(cur);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });

  const close = () => {
    if (running) return;
    p.onClose();
  };

  const doneCount = steps?.filter((s) => s.state !== "pending" && s.state !== "running").length ?? 0;

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[92dvh] w-[min(96vw,46rem)] overflow-y-auto rounded-sm border border-line bg-surface p-0 text-ink backdrop:bg-black/50"
    >
      <div className="p-5">
        <h2 className="title-cesi mb-1 text-lg">
          <span className="underline-accent">{single ? `Régénérer « ${single.label} »` : "Générer le retour"}</span>
        </h2>
        <p className="mb-4 text-xs text-muted">
          Perplexity rédige le contenu section par section à partir de l’énoncé, du prosit aller et des sources ; la mise en page est faite sans IA. Les textes du groupe ne
          sont corrigés que pour l’orthographe, les AAV ne sont jamais envoyés. Tout reste annulable avec Ctrl+Z.
          {info?.model && <> Modèle : <code>{info.model}</code>.</>}
        </p>

        {info && !info.enabled && (
          <p className="mb-4 rounded-sm border border-danger/40 bg-danger/10 px-3 py-2 text-sm">
            Génération désactivée : ajoute <code>PERPLEXITY_API_KEY</code> dans le fichier <code>.env</code> (ou dans Coolify), puis redémarre le serveur.
          </p>
        )}

        {!steps && !single && (
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">Page du prosit</span>
              <textarea
                className="field min-h-32 resize-y text-xs"
                value={page}
                onChange={(e) => onPage(e.target.value)}
                placeholder={"Sur la page Scenari du prosit : Ctrl+A, Ctrl+C, puis Ctrl+V ici.\nL’énoncé, les objectifs d’apprentissage (AAV) et les ressources sont repérés automatiquement ; le menu et les exercices sont ignorés."}
                autoFocus
              />
              {pageSummary && <span className="mt-1 block text-xs">Détecté : {pageSummary}.</span>}
              <span className="mt-1 block text-xs text-muted">
                Perplexity part de ton prosit aller (mots clés, hypothèses, plan d’action) et le complète avec l’énoncé et ces sources.
              </span>
            </label>
            {warnings.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-amber-700 dark:text-amber-300">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}

            <button type="button" className="flex w-full items-center gap-2 text-left text-sm font-semibold" onClick={() => setShowDetail((o) => !o)} aria-expanded={showDetail}>
              Détail : énoncé, sources ({p.links.length + pageSources.filter((s) => !p.links.some((l) => l.url === s.url)).length}), AAV, sections
              <span className="ml-auto text-xs font-normal text-muted">{showDetail ? "masquer" : "vérifier / modifier"}</span>
            </button>
            {showDetail && (
            <div className="space-y-4 border-l-2 border-line pl-3">
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">Énoncé du prosit</span>
              <textarea
                className="field min-h-28 resize-y text-sm"
                value={enonce}
                onChange={(e) => setEnonce(e.target.value)}
                placeholder="Colle ici le texte de l’énoncé (situation, entreprise, services, demandes)…"
              />
              <span className="mt-1 block text-xs text-muted">Enregistré avec le prosit. Sans énoncé, la génération s’appuie sur le contexte de l’aller.</span>
            </label>

            <div>
              <span className="mb-1 block text-sm font-semibold">Sources ({mergeLinks(p.links, pageSources).length})</span>
              {p.links.length + pageSources.length > 0 && (
                <ul className="mb-2 max-h-48 space-y-1 overflow-y-auto rounded-sm border border-line p-2 text-xs">
                  {mergeLinks(p.links, pageSources).map((l) => {
                    const kind = sourceKind(l.url);
                    return (
                      <li key={l.url} className="flex items-center gap-2">
                        <span className={`shrink-0 rounded-sm px-1.5 py-0.5 text-[0.7rem] ${kind === "web" ? "bg-surface-2 text-muted" : "bg-amber-500/15 text-amber-700 dark:text-amber-300"}`}>
                          {KIND_LABEL[kind]}
                        </span>
                        {l.category && <span className="shrink-0 text-muted">{l.category} ·</span>}
                        <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate hover:underline" title={l.url}>
                          {l.title || l.url}
                          {l.note && <span className="text-muted"> ({l.note})</span>}
                        </a>
                        <button type="button" className="shrink-0 text-muted hover:text-danger" onClick={() => (p.links.some((x) => x.url === l.url) ? removeLink(l.url) : setPageSources((ps) => ps.filter((x) => x.url !== l.url)))} aria-label={`Retirer ${l.url}`}>
                          <IconTrash width={13} height={13} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              <textarea
                className="field min-h-20 resize-y font-mono text-xs"
                value={paste}
                onChange={(e) => setPaste(e.target.value)}
                placeholder={"Colle tes liens en vrac : [Titre](https://…), URL nues avec leur titre au-dessus, catégories Scenari…"}
              />
              <div className="mt-1 flex items-center gap-2">
                <button type="button" className="btn text-xs" onClick={addSources} disabled={!paste.trim()}>
                  Découper et ajouter
                </button>
                <span className="text-xs text-muted">Les doublons, paramètres utm et liens de catégorie sont retirés automatiquement.</span>
              </div>
            </div>

            <label className="block">
              <span className="mb-1 block text-sm font-semibold">AAV (acquis d’apprentissage visés)</span>
              <textarea className="field min-h-20 resize-y text-sm" value={aavText} onChange={(e) => setAavText(e.target.value)} placeholder="Un acquis par ligne, recopié tel quel." />
              <span className="mt-1 block text-xs text-muted">Recopiés tels quels dans la rubrique AAV, jamais envoyés à l’IA ni modifiés.</span>
            </label>

            <fieldset>
              <legend className="mb-1 text-sm font-semibold">Sections à générer</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {GEN_SECTIONS.map((s) => (
                  <label key={s} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={sections.has(s)} onChange={() => toggle(s)} />
                    {SECTION_LABELS[s]}
                  </label>
                ))}
              </div>
              <label className="mt-2 flex items-start gap-1.5 text-sm">
                <input type="checkbox" className="mt-1" checked={force} onChange={(e) => setForce(e.target.checked)} />
                <span>
                  Forcer : écraser aussi les éléments modifiés à la main
                  <span className="block text-xs text-muted">Sans cette case, un élément que tu as retouché après la génération n’est jamais remplacé.</span>
                </span>
              </label>
            </fieldset>
            </div>
            )}
          </div>
        )}

        {steps && (
          <div>
            <p className="mb-2 text-sm">
              {running ? "Génération en cours…" : "Génération terminée."} {doneCount} / {steps.length}
            </p>
            <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-accent transition-all" style={{ width: `${steps.length ? (doneCount / steps.length) * 100 : 0}%` }} />
            </div>
            <ol className="max-h-[40dvh] space-y-1 overflow-y-auto text-sm">
              {steps.map((s) => (
                <li key={s.id} className="flex items-start gap-2">
                  <span className="w-4 shrink-0 text-center" aria-label={s.state}>
                    {s.state === "done" ? "✓" : s.state === "error" ? "✕" : s.state === "skipped" ? "–" : s.state === "running" ? <span className="inline-block animate-pulse">●</span> : "○"}
                  </span>
                  <span className={`min-w-0 flex-1 ${s.state === "pending" ? "text-muted" : ""} ${s.state === "error" ? "text-danger" : ""}`}>
                    {s.label}
                    {s.note && <span className="block text-xs text-muted">{s.note}</span>}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {result && (
          <p className="mt-3 rounded-sm border border-line bg-surface-2 px-3 py-2 text-sm">
            {result.aVerifier.length
              ? `${result.aVerifier.length} point(s) à vérifier : ils sont listés au-dessus du formulaire du retour.`
              : "Aucun point signalé. Relis quand même le retour avant de le rendre."}{" "}
            {result.citations.length > 0 && `${new Set(result.citations.map((c) => c.url)).size} page(s) consultée(s).`}
          </p>
        )}
        {error && <p className="mt-3 rounded-sm border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

        <div className="mt-5 flex justify-end gap-2">
          {running ? (
            <button type="button" className="btn" onClick={() => abort.current?.abort()}>
              <IconStop /> Arrêter
            </button>
          ) : (
            <button type="button" className="btn" onClick={close}>
              Fermer
            </button>
          )}
          {!steps && !single && (
            <button type="button" className="btn btn-primary" onClick={() => run()} disabled={running || !info?.enabled || sections.size === 0}>
              <IconSparkle /> Générer le retour
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
