"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientAdmin } from "@/lib/dal";
import { cycleScope } from "@/lib/client-scope";

const goalSchema = z.union([z.literal(""), z.coerce.number().int().min(0).max(1_000_000)]);

/** Enregistre l'objectif théorique de visites d'un plan (vide = non renseigné). */
export async function setTheoreticalGoal(planId: string, value: string): Promise<{ ok: boolean }> {
  const admin = await requireClientAdmin();
  const parsed = goalSchema.safeParse(value.trim());
  if (!parsed.success) return { ok: false };
  const { count } = await db.plan.updateMany({
    where: { id: planId, cycle: cycleScope(admin) },
    data: { theoreticalGoalCall: parsed.data === "" ? null : parsed.data },
  });
  if (count) revalidatePath("/admin/plans");
  return { ok: count === 1 };
}
