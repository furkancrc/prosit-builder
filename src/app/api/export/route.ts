import JSZip from "jszip";
import { handle, jsonError } from "@/lib/api";
import { getDocuments, getSettings, listDossiers, listProsits } from "@/lib/db";
import { renderDocument } from "@/lib/export";
import { attachment, buildFilename, sanitizeFilename, uniquePath } from "@/lib/filename";
import { compareProsits } from "@/lib/meta";
import { docxToPdfMany, PdfUnavailableError } from "@/lib/pdf";

export const dynamic = "force-dynamic";

/**
 * Les prosits (aller et retour) d'un seul bloc, en PDF dans un zip.
 * `?matiere=<id>` ; sans matière : les prosits non classés.
 */
export function GET(req: Request) {
  return handle(async () => {
    const id = new URL(req.url).searchParams.get("matiere");
    const matieres = listDossiers().flatMap((a) => a.matieres);
    const matiere = matieres.find((m) => m.id === id);
    if (id && !matiere) return jsonError(404, "Matière introuvable");

    const known = new Set(matieres.map((m) => m.id));
    const prosits = listProsits()
      .filter((p) => (matiere ? p.matiereId === matiere.id : !p.matiereId || !known.has(p.matiereId)))
      .sort(compareProsits);
    if (!prosits.length) return jsonError(404, "Aucun prosit à télécharger");

    const settings = getSettings();
    const taken = new Set<string>();
    const paths: string[] = [];
    const docxs: Buffer[] = [];
    for (const prosit of prosits) {
      for (const doc of getDocuments(prosit.id)) {
        const { docx, meta } = await renderDocument(doc, prosit, settings);
        paths.push(uniquePath(buildFilename(settings.filenameTemplate, meta, doc.type), "pdf", taken));
        docxs.push(docx);
      }
    }

    try {
      const pdfs = await docxToPdfMany(docxs);
      const zip = new JSZip();
      pdfs.forEach((pdf, i) => zip.file(paths[i], pdf));
      const body = await zip.generateAsync({ type: "uint8array" });
      return new Response(new Uint8Array(body), { headers: attachment(`${sanitizeFilename(matiere?.nom ?? "Non classés")}.zip`, "application/zip") });
    } catch (e) {
      if (e instanceof PdfUnavailableError) return jsonError(503, e.message);
      throw e;
    }
  });
}
