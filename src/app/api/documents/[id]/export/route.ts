import { handle, jsonError } from "@/lib/api";
import { getDocument, getProsit, getSettings } from "@/lib/db";
import { renderDocument } from "@/lib/export";
import { attachment, buildFilename, withExtension } from "@/lib/filename";
import { docxToPdf, PdfUnavailableError } from "@/lib/pdf";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

const MIME = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
} as const;

export function GET(req: Request, { params }: Ctx) {
  return handle(async () => {
    const url = new URL(req.url);
    const format = url.searchParams.get("format") === "pdf" ? "pdf" : "docx";
    const doc = getDocument((await params).id);
    const prosit = doc && getProsit(doc.prositId);
    if (!doc || !prosit) return jsonError(404, "Document introuvable");

    const settings = getSettings();
    const { docx, meta } = await renderDocument(doc, prosit, settings);

    let body: Buffer = docx;
    if (format === "pdf") {
      try {
        body = await docxToPdf(docx);
      } catch (e) {
        if (e instanceof PdfUnavailableError) return jsonError(503, e.message);
        throw e;
      }
    }
    const requested = url.searchParams.get("filename")?.trim();
    const filename = withExtension(requested || buildFilename(settings.filenameTemplate, meta, doc.type), format);
    return new Response(new Uint8Array(body), {
      headers: attachment(filename, MIME[format]),
    });
  });
}
