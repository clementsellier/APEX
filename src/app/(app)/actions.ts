"use server";

import { auth, signOut } from "@/auth";
import { db } from "@/lib/db";
import { endImpersonation } from "@/lib/impersonation";

export async function logout() {
  // Déconnexion pendant une connexion « en tant que » : l'entrée du journal est close aussi.
  const session = await auth();
  if (session?.user?.actorId) {
    const open = await db.impersonation.findFirst({
      where: { actorId: session.user.actorId, targetId: session.user.id, endedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    await endImpersonation(open?.id);
  }
  await signOut({ redirectTo: "/login" });
}
