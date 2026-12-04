import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/dal";

/**
 * Plans visibles par un utilisateur, toujours limités à son client, puis selon son rôle :
 * - délégué : ses propres plans ;
 * - manager terrain : les plans de ses délégués ;
 * - manager d'équipe : les plans des délégués de ses managers terrain ;
 * - siège : tous les plans du client.
 * `null` = aucun accès aux plans (administrateurs, utilisateur sans client).
 * La base applique le même cloisonnement par client (RLS, voir src/lib/client-db.ts).
 */
export function planScopeFor(
  user: Pick<CurrentUser, "id" | "role" | "clientId">,
): Prisma.PlanWhereInput | null {
  if (!user.clientId) return null;
  const client: Prisma.PlanWhereInput = { cycle: { clientId: user.clientId } };
  switch (user.role) {
    case "FIELD_USER":
      return { AND: [client, { ownerId: user.id }] };
    case "FIELD_MANAGER":
      return { AND: [client, { owner: { managerId: user.id } }] };
    case "TEAM_MANAGER":
      return { AND: [client, { owner: { manager: { managerId: user.id } } }] };
    case "HQ_USER":
      return client;
    default:
      return null;
  }
}
