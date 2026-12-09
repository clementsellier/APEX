import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { ROLE_HOME } from "@/lib/roles";
import type { Role } from "@/generated/prisma/enums";
import { PARTY_SELECT, canImpersonate } from "@/lib/impersonation";

// Couche d'accès aux données (DAL) : toute lecture de session passe par ici.
// Le proxy ne fait qu'une redirection rapide ; la vraie vérification est faite ici,
// au plus près des données, dans chaque layout / page / server action.

export type CurrentUser = {
  id: string;
  name: string;
  firstName: string;
  role: Role;
  /** Client (laboratoire) du compte ; null uniquement pour un super admin. */
  clientId: string | null;
  /** Connexion « en tant que » : administrateur réellement connecté et fin prévue. */
  impersonator: { id: string; name: string; role: Role; endsAt: Date } | null;
};

/** Route qui détruit la session puis renvoie vers /login. */
export const SESSION_ENDED_PATH = "/api/session/ended";

/**
 * Utilisateur connecté, relu en base à chaque requête (une seule fois grâce à `cache`).
 * - pas de session → /login
 * - compte supprimé ou désactivé depuis la connexion → session détruite, puis /login
 * Le rôle et le nom viennent de la base, pas du jeton : un changement de rôle s'applique tout de suite.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser> => {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const user = await db.user.findUnique({ where: { id: session.user.id }, select: PARTY_SELECT });
  if (!user || user.status !== "ACTIVE") redirect(SESSION_ENDED_PATH);
  // Client désactivé : ses utilisateurs n'ont plus accès à l'application.
  if (user.client?.status === "INACTIVE") redirect(SESSION_ENDED_PATH);

  // Connexion « en tant que » : l'administrateur d'origine doit toujours en avoir le droit
  // (compte actif, même client pour un admin client…), sinon la session est fermée.
  let impersonator: CurrentUser["impersonator"] = null;
  if (session.user.actorId) {
    const actor = await db.user.findUnique({
      where: { id: session.user.actorId },
      select: PARTY_SELECT,
    });
    if (!actor || !canImpersonate(actor, user)) redirect(SESSION_ENDED_PATH);
    impersonator = {
      id: actor.id,
      name: `${actor.firstName} ${actor.lastName}`,
      role: actor.role,
      endsAt: new Date(session.user.impersonationExp ?? 0),
    };
  }

  return {
    id: user.id,
    name: `${user.firstName} ${user.lastName}`,
    firstName: user.firstName,
    role: user.role,
    clientId: user.clientId,
    impersonator,
  };
});

/** Administrateur d'un client : tout le back-office est limité à ce client. */
export async function requireClientAdmin(): Promise<CurrentUser & { clientId: string }> {
  const user = await requireRole("CLIENT_ADMIN");
  // Un admin client a toujours un client (règle de gestion) : sinon, on ne montre rien.
  if (!user.clientId) redirect(SESSION_ENDED_PATH);
  return { ...user, clientId: user.clientId };
}

/** Utilisateur connecté ayant l'un des rôles demandés ; sinon renvoi vers son propre espace. */
export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!roles.includes(user.role)) redirect(ROLE_HOME[user.role]);
  return user;
}
