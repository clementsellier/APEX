"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/dal";
import { MAX_COMMENT } from "@/lib/plan-workflow";

const schema = z.object({
  planId: z.string().min(1),
  comment: z.string().trim().min(1).max(MAX_COMMENT),
});

/**
 * Message dans la discussion d'un plan, entre le délégué et son manager terrain.
 * Possible à tout moment : le statut du plan ne change pas.
 */
export async function postPlanComment(
  input: z.input<typeof schema>,
): Promise<{ ok: boolean }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { planId, comment } = parsed.data;

  try {
    const user = await requireRole("FIELD_USER", "FIELD_MANAGER");
    // Le délégué sur ses propres plans, le manager sur ceux de son équipe.
    const plan = await db.plan.findFirst({
      where:
        user.role === "FIELD_USER"
          ? { id: planId, ownerId: user.id }
          : { id: planId, owner: { managerId: user.id } },
      select: { id: true },
    });
    if (!plan) return { ok: false };
    await db.planEvent.create({
      data: { planId, actorId: user.id, action: "COMMENTED", comment },
    });
  } catch {
    return { ok: false };
  }

  revalidatePath("/field", "layout");
  revalidatePath("/manager", "layout");
  return { ok: true };
}
