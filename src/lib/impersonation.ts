import "server-only";
import { db } from "@/lib/db";
import type { ClientStatus, Locale, Role, UserStatus } from "@/generated/prisma/enums";

// Connexion « en tant que » : un super admin (n'importe quel utilisateur) ou un admin client
// (les utilisateurs de son client) prend la session d'un utilisateur, pour l'assister ou vérifier
// ce qu'il voit. Règles de sécurité :
// - un motif est obligatoire et chaque connexion est journalisée (table Impersonation) ;
// - la bascule passe par un ticket à usage unique, valable 1 minute, créé par une server action
//   après contrôle des droits ; le callback jwt (src/auth.ts) le revérifie en base avant de
//   changer la session : une demande forgée depuis le navigateur ne suffit pas ;
// - jamais vers un super admin, ni vers un compte ou un client inactif, ni en cascade ;
// - durée limitée (1 h), puis retour automatique au compte d'origine ;
// - à chaque requête, la DAL revérifie que l'administrateur d'origine a toujours ce droit.

/** Durée maximale d'une connexion « en tant que ». */
export const IMPERSONATION_MAX_MS = 60 * 60 * 1000;
/** Délai pour utiliser un ticket après sa création. */
const TICKET_MS = 60 * 1000;

export { MAX_REASON, MIN_REASON } from "@/lib/impersonation-limits";

export type ImpersonationParty = {
  id: string;
  role: Role;
  status: UserStatus;
  clientId: string | null;
  client: { status: ClientStatus } | null;
};

export const PARTY_SELECT = {
  id: true,
  role: true,
  status: true,
  clientId: true,
  firstName: true,
  lastName: true,
  locale: true,
  client: { select: { status: true } },
} as const;

/** Règle unique, utilisée avant de créer le ticket, à sa consommation et à chaque requête. */
export function canImpersonate(actor: ImpersonationParty, target: ImpersonationParty) {
  if (actor.status !== "ACTIVE" || target.status !== "ACTIVE") return false;
  if (actor.id === target.id || target.role === "SUPER_ADMIN") return false;
  if (!target.clientId || target.client?.status !== "ACTIVE") return false;
  if (actor.role === "SUPER_ADMIN") return true;
  return (
    actor.role === "CLIENT_ADMIN" &&
    actor.client?.status === "ACTIVE" &&
    actor.clientId === target.clientId
  );
}

export type SessionIdentity = {
  id: string;
  role: Role;
  firstName: string;
  locale: Locale;
};

/**
 * Consomme un ticket pour l'utilisateur réellement connecté. Renvoie l'identité à prendre,
 * ou null si le ticket est inconnu, déjà utilisé, expiré, d'un autre utilisateur ou plus autorisé.
 */
export async function redeemTicket(
  ticketId: unknown,
  realUserId: string,
): Promise<SessionIdentity | null> {
  if (typeof ticketId !== "string" || ticketId.length > 40) return null;
  const ticket = await db.impersonation.findUnique({
    where: { id: ticketId },
    select: {
      createdAt: true,
      startedAt: true,
      actor: { select: PARTY_SELECT },
      target: { select: PARTY_SELECT },
    },
  });
  if (!ticket || ticket.startedAt || ticket.actor.id !== realUserId) return null;
  if (Date.now() - ticket.createdAt.getTime() > TICKET_MS) return null;
  if (!canImpersonate(ticket.actor, ticket.target)) return null;
  // Usage unique, même si deux requêtes arrivent en même temps.
  const { count } = await db.impersonation.updateMany({
    where: { id: ticketId, startedAt: null },
    data: { startedAt: new Date() },
  });
  if (count !== 1) return null;
  const { id, role, firstName, locale } = ticket.target;
  return { id, role, firstName, locale };
}

/** Clôt l'entrée du journal (fin demandée, expiration ou déconnexion). */
export async function endImpersonation(impersonationId: string | undefined) {
  if (!impersonationId) return;
  await db.impersonation.updateMany({
    where: { id: impersonationId, endedAt: null },
    data: { endedAt: new Date() },
  });
}

/** Identité de l'administrateur d'origine, pour revenir à son compte (null s'il n'est plus actif). */
export async function actorIdentity(actorId: string): Promise<SessionIdentity | null> {
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { id: true, role: true, firstName: true, locale: true, status: true },
  });
  if (!actor || actor.status !== "ACTIVE") return null;
  return { id: actor.id, role: actor.role, firstName: actor.firstName, locale: actor.locale };
}
