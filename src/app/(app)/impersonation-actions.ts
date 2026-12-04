"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { auth, unstable_update } from "@/auth";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/dal";
import {
  MAX_REASON,
  MIN_REASON,
  PARTY_SELECT,
  canImpersonate,
  endImpersonation,
} from "@/lib/impersonation";
import { ROLE_HOME } from "@/lib/roles";

export type ImpersonationState = {
  error?: "reason" | "notAllowed" | "nested" | "failed";
};

const reasonSchema = z.string().trim().min(MIN_REASON).max(MAX_REASON);

/**
 * Se connecter en tant qu'un utilisateur. Contrôle les droits, journalise la demande (ticket),
 * puis demande la bascule de session : le callback jwt revérifie le ticket en base (src/auth.ts).
 */
export async function startImpersonation(
  targetId: string,
  _prev: ImpersonationState,
  formData: FormData,
): Promise<ImpersonationState> {
  const me = await getCurrentUser();
  if (me.impersonator) return { error: "nested" };
  if (me.role !== "SUPER_ADMIN" && me.role !== "CLIENT_ADMIN") return { error: "notAllowed" };

  const reason = reasonSchema.safeParse(formData.get("reason") ?? "");
  if (!reason.success) return { error: "reason" };

  const [actor, target] = await Promise.all([
    db.user.findUnique({ where: { id: me.id }, select: PARTY_SELECT }),
    db.user.findUnique({ where: { id: targetId }, select: PARTY_SELECT }),
  ]);
  if (!actor || !target || !canImpersonate(actor, target)) return { error: "notAllowed" };

  const ticket = await db.impersonation.create({
    data: { actorId: actor.id, targetId: target.id, reason: reason.data },
    select: { id: true },
  });
  const session = await unstable_update({ impersonate: ticket.id } as never);
  if (session?.user?.id !== target.id) {
    await endImpersonation(ticket.id);
    return { error: "failed" };
  }
  redirect(ROLE_HOME[target.role]);
}

/** Revenir à son propre compte. */
export async function stopImpersonation() {
  const session = await auth();
  if (session?.user?.actorId) {
    const back = await unstable_update({ stopImpersonation: true } as never);
    if (back?.user?.role) redirect(ROLE_HOME[back.user.role]);
  }
  redirect("/");
}
