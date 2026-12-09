import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/dal";

/**
 * Accès en lecture cloisonné par la base : chaque requête s'exécute dans une transaction où la
 * connexion prend le rôle restreint `apex_reader` et indique le client (voir la migration
 * clients_and_rls). Les politiques RLS ne montrent alors que les lignes de ce client, et toute
 * écriture est refusée : c'est un second contrôle, indépendant des filtres écrits dans le code.
 * Coût : une transaction par requête (deux allers-retours de plus vers la base).
 */
export function clientDb(clientId: string) {
  return db.$extends({
    name: "client-rls",
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const [, result] = await db.$transaction([
            db.$executeRaw`SELECT set_config('role', 'apex_reader', true), set_config('apex.client_id', ${clientId}, true)`,
            query(args),
          ]);
          return result;
        },
      },
    },
  });
}

export type ClientDb = ReturnType<typeof clientDb>;

/** Lecture cloisonnée pour le client de l'utilisateur connecté (404 s'il n'a pas de client). */
export const getClientDb = cache(async (): Promise<ClientDb> => {
  const user = await getCurrentUser();
  if (!user.clientId) notFound();
  return clientDb(user.clientId);
});
