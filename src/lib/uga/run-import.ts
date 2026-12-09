import "server-only";
import { db } from "@/lib/db";
import type { ProgressReporter } from "@/lib/import-progress";
import {
  applyUgaImport,
  mergeRows,
  parseUgaExcel,
  parseZonesGeoJson,
  planUgaImport,
  UgaImportError,
  type UgaImportPlan,
} from "@/lib/uga/import";

// Lecture du formulaire d'import de carte (GeoJSON + liste Excel) et import pour un client.
// Pas de "use server" ici : le client cible n'est jamais choisi par le navigateur, mais par
// l'action appelante après contrôle des droits (admin client : son client ; super admin : tout client).

export type ImportResult =
  | { ok: true; plan: UgaImportPlan; skipped: number; applied?: number }
  | { ok: false; error: UgaImportError["code"] | "noFile" | "noCodeProperty" | "failed" };

/** Nom de propriété choisi dans le formulaire (vide = non utilisé). */
const field = (formData: FormData, name: string) => {
  const v = formData.get(name);
  return typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null;
};

async function readFiles(formData: FormData) {
  const geo = formData.get("geo");
  const list = formData.get("list");
  const hasGeo = geo instanceof File && geo.size > 0;
  const hasList = list instanceof File && list.size > 0;
  const codeKey = field(formData, "codeKey");
  if (hasGeo && !codeKey) return { error: "noCodeProperty" as const };

  const zones = hasGeo
    ? parseZonesGeoJson(await geo.text(), {
        code: codeKey!,
        sector: field(formData, "sectorKey"),
        department: field(formData, "departmentKey"),
      })
    : undefined;
  const listRows = hasList ? await parseUgaExcel(await list.arrayBuffer()) : undefined;
  return {
    shapes: zones?.shapes,
    // La liste Excel, si elle est fournie, l'emporte sur les propriétés du GeoJSON.
    rows: mergeRows(zones?.rows, listRows),
    skipped: zones?.skipped ?? 0,
    replace: hasGeo && formData.get("mode") === "replace",
    empty: !hasGeo && !hasList,
  };
}

/**
 * Analyse ou import du découpage d'un client. Les droits sont vérifiés par l'appelant
 * (admin du client, ou super admin pour n'importe quel client).
 */
export async function runUgaImport(
  clientId: string,
  formData: FormData,
  report: ProgressReporter = () => {},
): Promise<ImportResult> {
  try {
    report({ step: "read" });
    const read = await readFiles(formData);
    if ("error" in read) return { ok: false, error: read.error! };
    const { empty, skipped, ...input } = read;
    if (empty) return { ok: false, error: "noFile" };
    report({ step: "analyze" });
    const plan = await planUgaImport(db, clientId, input);
    if (formData.get("apply") !== "1") return { ok: true, plan, skipped };
    const applied = await applyUgaImport(db, clientId, input, (done, total) =>
      report({ step: "write", done, total }),
    );
    return { ok: true, plan, skipped, applied };
  } catch (e) {
    return { ok: false, error: e instanceof UgaImportError ? e.code : "failed" };
  }
}
