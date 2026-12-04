import type { DefaultSession } from "next-auth";
import type { Role } from "@/generated/prisma/enums";

declare module "next-auth" {
  interface User {
    role: Role;
    firstName: string;
    locale: "fr" | "en";
  }

  interface Session {
    user: {
      id: string;
      role: Role;
      firstName: string;
      locale: "fr" | "en";
      /** Connexion « en tant que » : administrateur réellement connecté. */
      actorId?: string;
      /** Fin automatique de la connexion « en tant que » (ms depuis 1970). */
      impersonationExp?: number;
    } & DefaultSession["user"];
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    id?: string;
    role?: Role;
    firstName?: string;
    locale?: "fr" | "en";
    actorId?: string;
    impersonationId?: string;
    impersonationExp?: number;
  }
}
