import "server-only";
import { getCurrentUser, type CurrentUser } from "@/lib/dal";
import type { Role } from "@/generated/prisma/enums";

/**
 * Utilisateur connecté pour une route API, avec les mêmes contrôles que la DAL (compte actif,
 * client actif, connexion « en tant que » toujours autorisée) mais sans redirection :
 * null si la session n'est pas valable ou si le rôle ne convient pas.
 */
export async function routeUser(...roles: Role[]): Promise<CurrentUser | null> {
  try {
    const user = await getCurrentUser();
    return roles.includes(user.role) ? user : null;
  } catch (e) {
    // redirect() / notFound() de la DAL : session absente ou invalide.
    const digest = (e as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_")) return null;
    throw e;
  }
}
