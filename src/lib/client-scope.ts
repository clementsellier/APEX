import "server-only";

/** Cycles d'un administrateur client : ceux de son client, et seulement eux. */
export function cycleScope(user: { clientId: string }) {
  return { clientId: user.clientId };
}
