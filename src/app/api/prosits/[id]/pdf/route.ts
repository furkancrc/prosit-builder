import { handle, jsonError } from "@/lib/api";
import { getDocuments, getProsit, getSettings } from "@/lib/db";
import { renderDocument } from "@/lib/export";
import { attachment, buildFilename, withExtension } from "@/lib/filename";
import { docxToPdf, PdfUnavailableError } from "@/lib/pdf";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

/** PDF de l'aller ou du retour d'un prosit, depuis la liste. */
export function GET(req: Request, { params }: Ctx) {
  return handle(async () => {
    const type = new URL(req.url).searchParams.get("type") === "aller" ? "aller" : "retour";
    const prosit = getProsit((await params).id);
    const doc = prosit && getDocuments(prosit.id).find((d) => d.type === type);
    if (!prosit || !doc) return jsonError(404, "Prosit introuvable");

    const settings = getSettings();
    const { docx, meta } = await renderDocument(doc, prosit, settings);
    try {
      const pdf = await docxToPdf(docx);
      const filename = withExtension(buildFilename(settings.filenameTemplate, meta, type), "pdf");
      return new Response(new Uint8Array(pdf), { headers: attachment(filename, "application/pdf") });
    } catch (e) {
      if (e instanceof PdfUnavailableError) return jsonError(503, e.message);
      throw e;
    }
  });
}
