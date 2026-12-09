import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Role } from "@/generated/prisma/enums";
import {
  IMPERSONATION_MAX_MS,
  actorIdentity,
  endImpersonation,
  redeemTicket,
  type SessionIdentity,
} from "@/lib/impersonation";
import type { JWT } from "@auth/core/jwt";

const credentialsSchema = z.object({
  email: z.email().trim().toLowerCase(),
  password: z.string().min(1),
});

class InvalidCredentials extends CredentialsSignin {
  code = "invalid_credentials";
}

// Hash factice : on compare toujours un mot de passe, même si l'e-mail est inconnu,
// pour ne pas révéler par le temps de réponse quels comptes existent.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-never-matches", 10);

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  session: { strategy: "jwt", maxAge: 60 * 60 * 10 }, // 10 h : une journée terrain
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: { email: {}, password: {} },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidCredentials();
        const { email, password } = parsed.data;

        const user = await db.user.findUnique({
          where: { email },
          include: { client: { select: { status: true } } },
        });
        const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
        // Les utilisateurs d'un client désactivé ne peuvent plus se connecter.
        const clientInactive = user?.client?.status === "INACTIVE";

        if (!user || !user.passwordHash || !ok || user.status !== "ACTIVE" || clientInactive) {
          if (user) {
            await db.user.update({
              where: { id: user.id },
              data: { lastLoginAt: new Date(), lastLoginSuccess: false },
            });
          }
          throw new InvalidCredentials();
        }

        await db.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date(), lastLoginSuccess: true },
        });

        return {
          id: user.id,
          email: user.email,
          name: `${user.firstName} ${user.lastName}`,
          firstName: user.firstName,
          role: user.role,
          locale: user.locale,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger, session }) {
      if (user) {
        token.id = user.id as string;
        token.role = user.role;
        token.firstName = user.firstName;
        token.locale = user.locale;
        return token;
      }

      // Connexion « en tant que » (voir src/lib/impersonation.ts). Les données d'une mise à jour
      // de session peuvent venir du navigateur : on ne s'y fie jamais, tout est revérifié en base.
      if (token.actorId) {
        const expired = (token.impersonationExp ?? 0) < Date.now();
        const stop = trigger === "update" && session?.stopImpersonation === true;
        if (expired || stop) return restoreActor(token);
      } else if (trigger === "update" && session?.impersonate && token.id) {
        const target = await redeemTicket(session.impersonate, token.id);
        if (target) {
          token.actorId = token.id;
          token.impersonationId = session.impersonate as string;
          token.impersonationExp = Date.now() + IMPERSONATION_MAX_MS;
          setIdentity(token, target);
        }
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id as string;
      session.user.role = token.role as Role;
      session.user.firstName = token.firstName as string;
      session.user.locale = token.locale as "fr" | "en";
      session.user.actorId = token.actorId;
      session.user.impersonationExp = token.impersonationExp;
      return session;
    },
  },
});

function setIdentity(token: JWT, identity: SessionIdentity) {
  token.id = identity.id;
  token.role = identity.role;
  token.firstName = identity.firstName;
  token.locale = identity.locale;
}

/** Fin de la connexion « en tant que » : retour au compte de l'administrateur d'origine. */
async function restoreActor(token: JWT): Promise<JWT | null> {
  await endImpersonation(token.impersonationId);
  const actor = token.actorId ? await actorIdentity(token.actorId) : null;
  delete token.actorId;
  delete token.impersonationId;
  delete token.impersonationExp;
  // Administrateur désactivé entre-temps : la session est fermée.
  if (!actor) return null;
  setIdentity(token, actor);
  return token;
}
