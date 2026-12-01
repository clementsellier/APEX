import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Les commandes Prisma (migrations, studio) passent par une connexion directe : avec Supabase,
  // DIRECT_URL (port 5432) ; l'application utilise DATABASE_URL (pooler, port 6543), cf. src/lib/db.ts.
  datasource: {
    url: process.env["DIRECT_URL"] ?? process.env["DATABASE_URL"],
  },
});
