import "server-only";
import { getDocuments, type DocumentRow, type PrositRow } from "./db";
import { effectiveRetourContent } from "./templates";
import { formatProsit } from "./format";
import { buildDocx } from "./docx/builder";
import { loadAssets } from "./assets";
import { collectAssetIds } from "./doc-model";
import { effectiveMeta } from "./meta";
import type { Settings } from "./schema";

/** Le .docx d'un document (aller ou retour), tel qu'il est téléchargé ; base aussi du PDF. */
export async function renderDocument(doc: DocumentRow, prosit: PrositRow, settings: Settings) {
  const meta = effectiveMeta(prosit, doc.type, doc.metaOverrides);
  // le retour est exporté fusionné avec l'aller (tout ce que l'aller contient et que le retour n'a pas)
  const aller = doc.type === "retour" ? getDocuments(doc.prositId).find((d) => d.type === "aller") : undefined;
  // mise en forme déterministe juste avant l'export (même modèle pour le Word et le PDF)
  const content = formatProsit(aller ? effectiveRetourContent(formatProsit(aller.content, "aller"), doc.content) : doc.content, doc.type);
  const assets = loadAssets(collectAssetIds(content));
  const docx = await buildDocx({ meta, type: doc.type, content, settings, assets });
  return { docx, meta };
}
