import "server-only";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SOFFICE = process.env.SOFFICE_PATH || "soffice";
const TIMEOUT_MS = 60_000;

export class PdfUnavailableError extends Error {}

// LibreOffice ne supporte pas bien les conversions concurrentes sur un même profil : on les sérialise.
let queue: Promise<unknown> = Promise.resolve();

export async function docxToPdf(docx: Buffer): Promise<Buffer> {
  return (await docxToPdfMany([docx]))[0];
}

/** Convertit plusieurs documents avec un seul lancement de LibreOffice (bien plus rapide qu'un par un). */
export function docxToPdfMany(docs: Buffer[]): Promise<Buffer[]> {
  const run = queue.then(() => convert(docs));
  queue = run.catch(() => undefined);
  return run;
}

async function convert(docs: Buffer[]): Promise<Buffer[]> {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "prosit-pdf-"));
  const profile = path.join(os.tmpdir(), "prosit-lo-profile");
  try {
    const inputs = docs.map((_, i) => path.join(work, `${i}.docx`));
    await Promise.all(docs.map((docx, i) => fs.writeFile(inputs[i], docx)));
    await new Promise<void>((resolve, reject) => {
      execFile(
        SOFFICE,
        [`-env:UserInstallation=${pathToFileURL(profile).href}`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", work, ...inputs],
        { timeout: TIMEOUT_MS + docs.length * 5_000, env: { ...process.env, HOME: process.env.HOME || os.tmpdir() } },
        (err, _stdout, stderr) => {
          if (err) {
            const code = (err as NodeJS.ErrnoException).code;
            if (code === "ENOENT") reject(new PdfUnavailableError("LibreOffice (soffice) est introuvable sur ce serveur."));
            else reject(new Error(`Conversion PDF échouée : ${stderr || err.message}`));
          } else resolve();
        },
      );
    });
    return await Promise.all(docs.map((_, i) => fs.readFile(path.join(work, `${i}.pdf`))));
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}
