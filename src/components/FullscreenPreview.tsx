"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Content, DocType, Meta, Settings } from "@/lib/schema";
import { Preview } from "./Preview";

type Mode = "apercu" | "pdf";

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 3;
const DEFAULT_ZOOM = 1.25;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, +z.toFixed(3)));

/**
 * Aperçu en plein écran : l'aperçu en direct (agrandi), ou le vrai PDF tel qu'il sera téléchargé.
 * Échap ferme ; le mode plein écran du navigateur est demandé quand il est disponible.
 */
export function FullscreenPreview({
  meta,
  type,
  content,
  settings,
  documentId,
  filename,
  beforePdf,
  onClose,
}: {
  meta: Meta;
  type: DocType;
  content: Content;
  settings: Settings;
  documentId: string;
  filename: string;
  /** Enregistre les modifications en attente avant de générer le PDF. */
  beforePdf: () => Promise<void>;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fullscreenWas = useRef(false);
  const [mode, setMode] = useState<Mode>("apercu");
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  /** Zoom demandé en dernier (à jour tout de suite, même si React n'a pas encore redessiné) et zoom affiché. */
  const zoomRef = useRef(zoom);
  const shownZoom = useRef(zoom);
  shownZoom.current = zoom;
  /** Point de la feuille qui doit rester sous le curseur pendant le zoom (en px non zoomés). */
  const anchor = useRef<{ relX: number; relY: number; x: number; y: number } | null>(null);

  /** Zoom autour d'un point de l'écran (le curseur, ou le centre quand on clique sur − / +). */
  const zoomTo = (next: number, x?: number, y?: number) => {
    const s = scroller.current;
    const el = sheet.current;
    // plusieurs crans de molette dans le même rendu : on garde le point visé au premier
    if (s && el && !anchor.current) {
      const box = s.getBoundingClientRect();
      const cx = x ?? box.left + box.width / 2;
      const cy = y ?? box.top + box.height / 2;
      const r = el.getBoundingClientRect();
      anchor.current = { relX: (cx - r.left) / shownZoom.current, relY: (cy - r.top) / shownZoom.current, x: cx, y: cy };
    }
    zoomRef.current = clampZoom(next);
    setZoom(zoomRef.current);
  };

  // après le rendu à la nouvelle échelle : on recale le défilement pour que le point visé reste sous le curseur
  useLayoutEffect(() => {
    const a = anchor.current;
    const s = scroller.current;
    const el = sheet.current;
    anchor.current = null;
    if (!a || !s || !el) return;
    const r = el.getBoundingClientRect();
    s.scrollLeft += r.left + a.relX * zoom - a.x;
    s.scrollTop += r.top + a.relY * zoom - a.y;
  }, [zoom]);

  // Ctrl + molette (ou pincement du pavé tactile) : zoomer / dézoomer. Écouteur non passif pour bloquer le zoom du navigateur.
  useEffect(() => {
    const s = scroller.current;
    if (mode !== "apercu" || !s) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(zoomRef.current * Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002)), e.clientX, e.clientY);
    };
    s.addEventListener("wheel", onWheel, { passive: false });
    return () => s.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  const [pdf, setPdf] = useState<{ url?: string; error?: string; loading?: boolean }>({});

  // vrai plein écran (sinon la fenêtre recouvre simplement la page)
  useEffect(() => {
    const el = box.current;
    el?.requestFullscreen?.().catch(() => {});
    const onChange = () => {
      if (!document.fullscreenElement && fullscreenWas.current) onClose();
      fullscreenWas.current = !!document.fullscreenElement;
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) onClose();
      // Ctrl + / Ctrl − / Ctrl 0 : même zoom que la molette (au lieu de celui du navigateur)
      if ((e.ctrlKey || e.metaKey) && mode === "apercu") {
        if (e.key === "+" || e.key === "=") (e.preventDefault(), zoomTo(zoomRef.current * 1.15));
        else if (e.key === "-") (e.preventDefault(), zoomTo(zoomRef.current / 1.15));
        else if (e.key === "0") (e.preventDefault(), zoomTo(DEFAULT_ZOOM));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, mode]);

  // PDF généré à la demande, à partir du document enregistré
  const loadPdf = async () => {
    setPdf((p) => ({ ...p, loading: true, error: undefined }));
    try {
      await beforePdf();
      const res = await fetch(`/api/documents/${documentId}/export?format=pdf`, { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Erreur ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      setPdf((p) => {
        if (p.url) URL.revokeObjectURL(p.url);
        return { url };
      });
    } catch (e) {
      setPdf((p) => ({ url: p.url, error: (e as Error).message }));
    }
  };
  useEffect(() => {
    if (mode === "pdf" && !pdf.url && !pdf.loading && !pdf.error) loadPdf();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);
  useEffect(() => () => void (pdf.url && URL.revokeObjectURL(pdf.url)), [pdf.url]);

  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label="Aperçu en plein écran" className="fixed inset-0 z-50 flex flex-col bg-[#3a3a3a]">
      <div className="flex flex-wrap items-center gap-2 border-b border-black/40 bg-surface px-3 py-2 text-sm">
        <div className="flex rounded-sm border border-line p-0.5" role="tablist">
          {(["apercu", "pdf"] as Mode[]).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              className={`rounded-sm px-3 py-1 text-xs font-semibold ${mode === m ? "bg-ink text-surface" : "text-muted hover:text-ink"}`}
              onClick={() => setMode(m)}
            >
              {m === "apercu" ? "Aperçu en direct" : "PDF final"}
            </button>
          ))}
        </div>
        {mode === "apercu" ? (
          <div className="flex items-center gap-1">
            <button className="btn btn-ghost btn-icon" onClick={() => zoomTo(zoomRef.current / 1.15)} aria-label="Dézoomer" title="Dézoomer (Ctrl + molette)">
              −
            </button>
            <button className="min-w-12 text-xs tabular-nums text-muted" onClick={() => zoomTo(DEFAULT_ZOOM)} title="Zoom par défaut (Ctrl 0)">
              {Math.round(zoom * 100)} %
            </button>
            <button className="btn btn-ghost btn-icon" onClick={() => zoomTo(zoomRef.current * 1.15)} aria-label="Zoomer" title="Zoomer (Ctrl + molette)">
              +
            </button>
          </div>
        ) : (
          <button className="btn btn-ghost px-2 py-1 text-xs" onClick={loadPdf} disabled={pdf.loading}>
            {pdf.loading ? "Génération…" : "Régénérer"}
          </button>
        )}
        <code className="hidden min-w-0 flex-1 truncate text-xs text-muted sm:block">
          {filename}.{mode === "pdf" ? "pdf" : "docx"}
        </code>
        <button className="btn ml-auto px-3 py-1 text-xs" onClick={onClose} title="Fermer (Échap)">
          Fermer ✕
        </button>
      </div>

      {mode === "apercu" ? (
        <div ref={scroller} className="flex-1 overflow-auto py-6">
          {/* zoom : la feuille garde sa mise en page, seule l'échelle change */}
          <div ref={sheet} className="mx-auto shadow-2xl" style={{ width: `calc(210mm * ${zoom})`, maxWidth: "none" }}>
            <div style={{ zoom }}>
              <Preview meta={meta} type={type} content={content} settings={settings} />
            </div>
          </div>
        </div>
      ) : pdf.url ? (
        <iframe src={pdf.url} title="PDF final" className="w-full flex-1 border-0 bg-white" />
      ) : (
        <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-white/80">
          {pdf.error ? (
            <p>
              PDF indisponible : {pdf.error}
              <br />
              <button className="mt-3 underline" onClick={() => setMode("apercu")}>
                Revenir à l’aperçu
              </button>
            </p>
          ) : (
            <p className="animate-pulse">Génération du PDF avec LibreOffice…</p>
          )}
        </div>
      )}
    </div>
  );
}
