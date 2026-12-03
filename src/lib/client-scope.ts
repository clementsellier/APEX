import "server-only";
import type { CurrentUser } from "@/lib/dal";

/**
 * Cycles visibles par un administrateur : ceux de son client. Un administrateur sans client
 * (compte technique, base mono-client) voit tous les cycles.
 */
export function cycleScope(user: Pick<CurrentUser, "clientId">) {
  return user.clientId ? { clientId: user.clientId } : {};
}
