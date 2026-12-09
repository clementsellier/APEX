"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientAdmin } from "@/lib/dal";

const schema = z.object({
  kpis: z
    .array(
      z.object({
        key: z.string().min(1).max(20),
        label: z.string().trim().max(60),
        unit: z.string().trim().max(10),
      }),
    )
    .max(50),
  /** Clé du KPI principal, ou vide. */
  main: z.string().max(20),
});

export type KpisInput = z.input<typeof schema>;
export type KpisState = { ok?: boolean; error?: "failed" };

/**
 * Enregistre les KPI de zone du client : libellé et unité propres au client, et KPI principal
 * (un seul), croisé avec l'activité dans l'analyse par UGA du siège.
 */
export async function saveClientKpis(input: KpisInput): Promise<KpisState> {
  const { clientId } = await requireClientAdmin();
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: "failed" };
  const { kpis, main } = parsed.data;
  const known = new Set((await db.kpiDefinition.findMany({ select: { key: true } })).map((k) => k.key));
  if (kpis.some((k) => !known.has(k.key)) || (main && !known.has(main))) return { error: "failed" };
  try {
    await db.$transaction([
      db.clientKpi.deleteMany({ where: { clientId } }),
      db.clientKpi.createMany({
        data: kpis
          .filter((k) => k.label || k.unit || k.key === main)
          .map((k) => ({
            clientId,
            kpiKey: k.key,
            label: k.label || null,
            unit: k.unit || null,
            main: k.key === main,
          })),
      }),
    ]);
  } catch {
    return { error: "failed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
