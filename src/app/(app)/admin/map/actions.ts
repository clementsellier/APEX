"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientAdmin } from "@/lib/dal";
import {
  applyUgaImport,
  mergeRows,
  parseUgaExcel,
  parseZonesGeoJson,
  planUgaImport,
  UgaImportError,
  ZONE_CODE,
  type UgaImportPlan,
} from "@/lib/uga/import";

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
 * Import du découpage territorial. `apply` absent : analyse seule (aperçu des changements) ;
 * `apply=1` : écriture en base. Les fichiers sont renvoyés à chaque étape (rien n'est stocké entre les deux).
 */
export async function importUga(formData: FormData): Promise<ImportResult> {
  await requireClientAdmin();
  try {
    const read = await readFiles(formData);
    if ("error" in read) return { ok: false, error: read.error! };
    const { empty, skipped, ...input } = read;
    if (empty) return { ok: false, error: "noFile" };
    const plan = await planUgaImport(db, input);
    if (formData.get("apply") !== "1") return { ok: true, plan, skipped };
    const applied = await applyUgaImport(db, input);
    revalidatePath("/", "layout");
    return { ok: true, plan, skipped, applied };
  } catch (e) {
    return { ok: false, error: e instanceof UgaImportError ? e.code : "failed" };
  }
}

const changesSchema = z
  .array(
    z.object({
      code: z.string().regex(ZONE_CODE),
      sector: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z0-9_-]{1,20}$/)
        .nullable(),
    }),
  )
  .min(1)
  .max(1000);

/** Enregistre les rattachements zone → secteur modifiés sur la carte. */
export async function saveSectorisation(
  input: z.input<typeof changesSchema>,
): Promise<{ ok: boolean; saved?: number }> {
  await requireClientAdmin();
  const parsed = changesSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    await db.$transaction(
      parsed.data.map((c) =>
        db.brick.update({ where: { code: c.code }, data: { territory: c.sector } }),
      ),
    );
  } catch {
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true, saved: parsed.data.length };
}
