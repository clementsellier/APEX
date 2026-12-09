// Options de connexion du driver PostgreSQL (application et seed).
// Module sans "server-only" : le seed l'utilise hors Next.js.

import { readFileSync } from "node:fs";
import type { PoolConfig } from "pg";

/**
 * Délai des transactions Prisma. La valeur par défaut (5 s) suffit en local, mais pas avec une base
 * hébergée : chaque aller-retour vers Supabase (≈ 20-30 ms) s'additionne dans les imports en lot.
 */
export const TRANSACTION_OPTIONS = { timeout: 60_000, maxWait: 10_000 };

/**
 * Supabase chiffre les connexions avec sa propre autorité de certification, inconnue de Node.
 * Si DATABASE_CA_CERT pointe vers le certificat téléchargé depuis le tableau de bord Supabase
 * (Database → SSL Configuration), la connexion est chiffrée ET le serveur vérifié.
 * DATABASE_CA_CERT accepte aussi le contenu PEM lui-même (« -----BEGIN CERTIFICATE----- … ») :
 * pratique en conteneur (Scaleway…), où l'on passe un secret plutôt qu'un fichier.
 * En local (docker compose), rien à configurer.
 */
export function pgOptions(connectionString = process.env.DATABASE_URL): PoolConfig {
  const caCert = process.env.DATABASE_CA_CERT?.trim();
  if (!caCert) return { connectionString };
  const ca = caCert.startsWith("-----BEGIN") ? caCert : readFileSync(caCert, "utf8");
  // Le certificat remplace le paramètre sslmode de l'URL, qui écraserait sinon ces options.
  const url = new URL(connectionString ?? "");
  url.searchParams.delete("sslmode");
  return {
    connectionString: url.toString(),
    ssl: { ca, rejectUnauthorized: true },
  };
}
