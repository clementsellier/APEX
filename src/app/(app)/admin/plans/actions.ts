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
    where: { id: planId, clientId: admin.clientId, cycle: cycleScope(admin) },
    data: { theoreticalGoalCall: parsed.data === "" ? null : parsed.data, updatedById: admin.id },
  });
  if (count) revalidatePath("/admin/plans");
  return { ok: count === 1 };
}

const planSchema = z.object({
  cycleId: z.string().min(1),
  ownerId: z.string().min(1),
  territory: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(100),
  theoreticalGoalCall: z
    .string()
    .trim()
    .regex(/^\d{1,7}$/),
});

export type PlanField = keyof z.infer<typeof planSchema>;
export type PlanError =
  | "required"
  | "invalidNumber"
  | "unknownCycle"
  | "unknownOwner"
  | "unknownTerritory"
  | "nameTaken"
  | "ownerHasPlan"
  | "failed";
export type PlanFormState = {
  ok?: boolean;
  created?: string;
  errors?: Partial<Record<PlanField | "form", PlanError>>;
  values?: Record<PlanField, string>;
};

/**
 * Crée un plan de cycle vide (« en création ») pour un délégué du client. Contrôles : cycle,
 * délégué et territoire du client, nom unique pour le client, un seul plan par délégué et cycle.
 */
export async function createPlan(_prev: PlanFormState, formData: FormData): Promise<PlanFormState> {
  const admin = await requireClientAdmin();
  const values = Object.fromEntries(
    (["cycleId", "ownerId", "territory", "name", "theoreticalGoalCall"] as const).map((k) => [
      k,
      String(formData.get(k) ?? ""),
    ]),
  ) as Record<PlanField, string>;
  const parsed = planSchema.safeParse(values);
  if (!parsed.success) {
    const errors: PlanFormState["errors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as PlanField;
      errors[field] =
        field === "theoreticalGoalCall" && values.theoreticalGoalCall.trim()
          ? "invalidNumber"
          : "required";
    }
    return { errors, values };
  }
  const data = parsed.data;
  const territory = data.territory.toUpperCase();
  const [cycle, owner, brick, sameName, sameOwner] = await Promise.all([
    db.cycle.findFirst({ where: { id: data.cycleId, ...cycleScope(admin) }, select: { id: true } }),
    db.user.findFirst({
      where: { id: data.ownerId, clientId: admin.clientId, role: "FIELD_USER", status: "ACTIVE" },
      select: { id: true },
    }),
    db.brick.findFirst({ where: { clientId: admin.clientId, territory }, select: { code: true } }),
    db.plan.findFirst({
      where: { clientId: admin.clientId, name: { equals: data.name, mode: "insensitive" } },
      select: { id: true },
    }),
    db.plan.findFirst({
      where: { ownerId: data.ownerId, cycleId: data.cycleId },
      select: { id: true },
    }),
  ]);
  const errors: PlanFormState["errors"] = {};
  if (!cycle) errors.cycleId = "unknownCycle";
  if (!owner) errors.ownerId = "unknownOwner";
  else if (sameOwner) errors.ownerId = "ownerHasPlan";
  if (!brick) errors.territory = "unknownTerritory";
  if (sameName) errors.name = "nameTaken";
  if (Object.keys(errors).length) return { errors, values };

  try {
    await db.plan.create({
      data: {
        clientId: admin.clientId,
        name: data.name,
        territory,
        cycleId: data.cycleId,
        ownerId: data.ownerId,
        theoreticalGoalCall: Number(data.theoreticalGoalCall),
        status: "IN_CREATION",
        createdById: admin.id,
        updatedById: admin.id,
        events: {
          create: { actorId: admin.id, action: "CREATED", comment: "Créé par l'administrateur" },
        },
      },
    });
  } catch {
    // Création simultanée du même nom ou du même délégué sur le cycle.
    return { errors: { form: "failed" }, values };
  }
  revalidatePath("/admin/plans");
  return { ok: true, created: data.name };
}
