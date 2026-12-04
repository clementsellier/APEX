import "server-only";
import { db } from "@/lib/db";
import type { ProgressReporter } from "@/lib/import-progress";
import { IMPORTERS, type ImportKind } from "@/lib/imports";
import { ImportFileError, readTable } from "@/lib/imports/table";
import type { ImportPreview } from "@/lib/imports/types";

export type ImportResult =
  | { ok: true; preview: ImportPreview; applied?: number }
  | { ok: false; error: ImportFileError["code"] | "noFile" | "failed"; detail?: string };

/**
 * Import d'un fichier pour un client. Sans `apply` : analyse seule (aperçu et anomalies, rien
 * n'est écrit). Avec `apply=1` : le fichier est relu, réanalysé, puis les lignes valides sont
 * enregistrées. Les droits sont vérifiés par l'appelant.
 */
export async function runDataImport(
  kind: ImportKind,
  admin: { id: string; clientId: string },
  formData: FormData,
  report: ProgressReporter = () => {},
): Promise<ImportResult> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "noFile" };

  const importer = IMPORTERS[kind];
  const ctx = {
    db,
    adminId: admin.id,
    clientId: admin.clientId,
    progress: (done: number, total: number) => report({ step: "write", done, total }),
  };
  try {
    report({ step: "read" });
    const rows = await readTable(
      { name: file.name, data: await file.arrayBuffer() },
      importer.columns,
    );
    report({ step: "analyze" });
    const { preview, items } = await importer.analyze(ctx, rows);
    if (formData.get("apply") !== "1") return { ok: true, preview };
    const applied = items.length ? await importer.apply(ctx, items) : 0;
    return { ok: true, preview, applied };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.code, detail: e.detail };
    console.error(e);
    return { ok: false, error: "failed" };
  }
}
