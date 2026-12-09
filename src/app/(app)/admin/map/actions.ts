"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientAdmin } from "@/lib/dal";
import { ZONE_CODE } from "@/lib/uga/import";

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
  const admin = await requireClientAdmin();
  const parsed = changesSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  try {
    await db.$transaction(
      parsed.data.map((c) =>
        db.brick.update({
          where: { clientId_code: { clientId: admin.clientId, code: c.code } },
          data: { territory: c.sector },
        }),
      ),
    );
  } catch {
    return { ok: false };
  }
  revalidatePath("/", "layout");
  return { ok: true, saved: parsed.data.length };
}
