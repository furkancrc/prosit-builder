import JSZip from "jszip";
import { handle, jsonError } from "@/lib/api";
import { getDocuments, getSettings, listDossiers, listProsits } from "@/lib/db";
import { renderDocument } from "@/lib/export";
import { attachment, buildFilename, sanitizeFilename, uniquePath } from "@/lib/filename";
import { compareProsits } from "@/lib/meta";
import { docxToPdfMany, PdfUnavailableError } from "@/lib/pdf";

export const dynamic = "force-dynamic";

/** Tous les prosits (aller et retour) en PDF, dans un zip rangé par année et matière. */
export function GET() {
  return handle(async () => {
    const prosits = listProsits().sort(compareProsits);
    if (!prosits.length) return jsonError(404, "Aucun prosit à télécharger");

    const folders = new Map(
      listDossiers().flatMap((a) => a.matieres.map((m) => [m.id, `${sanitizeFilename(a.nom)}/${sanitizeFilename(m.nom)}`])),
    );
    const settings = getSettings();
    const taken = new Set<string>();
    const paths: string[] = [];
    const docxs: Buffer[] = [];
    for (const prosit of prosits) {
      const folder = folders.get(prosit.matiereId ?? "") ?? "Non_classes";
      for (const doc of getDocuments(prosit.id)) {
        const { docx, meta } = await renderDocument(doc, prosit, settings);
        paths.push(uniquePath(`${folder}/${buildFilename(settings.filenameTemplate, meta, doc.type)}`, "pdf", taken));
        docxs.push(docx);
      }
    }

    try {
      const pdfs = await docxToPdfMany(docxs);
      const zip = new JSZip();
      pdfs.forEach((pdf, i) => zip.file(paths[i], pdf));
      const body = await zip.generateAsync({ type: "uint8array" });
      return new Response(new Uint8Array(body), { headers: attachment("Prosits.zip", "application/zip") });
    } catch (e) {
      if (e instanceof PdfUnavailableError) return jsonError(503, e.message);
      throw e;
    }
  });
}
