import "server-only";
import { randomInt } from "node:crypto";
import { db } from "@/lib/db";

// Règles de gestion des utilisateurs (back-office).
export { MANAGER_ROLE } from "@/lib/roles";

// Sans caractères ambigus (0/O, 1/l/I) : le mot de passe est dicté ou recopié à la main.
const ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Mot de passe provisoire lisible, ex. « Kp7m-x4Rt-9qWz ». */
export function generateTempPassword() {
  const block = () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${block()}-${block()}-${block()}`;
}

/** Managers possibles (utilisateurs actifs du client ayant un rôle de manager). */
export async function getManagerOptions(clientId: string) {
  const managers = await db.user.findMany({
    where: { clientId, role: { in: ["FIELD_MANAGER", "TEAM_MANAGER"] }, status: "ACTIVE" },
    select: { id: true, firstName: true, lastName: true, role: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  return managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}`, role: m.role }));
}

/** Équipes du client, pour les listes de choix. */
export async function getTeamOptions(clientId: string) {
  return db.team.findMany({
    where: { clientId },
    select: { name: true, bu: true },
    orderBy: { name: "asc" },
  });
}
