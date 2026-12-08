// Données de test des KPI de zone (table BrickKpi) pour toutes les UGA d'un client :
//   kpi1 = Potentiel           : entier entre 2 000 et 5 000
//   kpi2 = Part de marché (%)  : entre 5 et 35
//   kpi3 = Évolution produit (%) : entre -15 et +10
// Nomme aussi ces KPI pour le client (Admin → KPI) et fait du Potentiel le KPI principal.
//
//   $env:DATABASE_URL="postgresql://apex:apex@localhost:5432/apex?schema=public"; $env:DATABASE_CA_CERT=" "; npm run db:demo-kpis
//   (client CL01 par défaut ; un autre : npm run db:demo-kpis -- CL02)
//
// Base locale uniquement. Relançable : les valeurs de ces trois KPI sont remplacées.

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { pgOptions, TRANSACTION_OPTIONS } from "../src/lib/pg-options";

const clientId = process.argv[2] ?? "CL01";

const KPIS = [
  { key: "kpi1", label: "Potentiel", unit: null, main: true, min: 2000, max: 5000, decimals: 0 },
  { key: "kpi2", label: "Part de marché", unit: "%", main: false, min: 5, max: 35, decimals: 1 },
  { key: "kpi3", label: "Évolution produit", unit: "%", main: false, min: -15, max: 10, decimals: 1 },
];

const db = new PrismaClient({
  adapter: new PrismaPg(pgOptions()),
  transactionOptions: TRANSACTION_OPTIONS,
});

// Pseudo-aléatoire déterministe : mêmes valeurs à chaque lancement.
let seed = 2026;
const rand = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? "postgresql://localhost").hostname;
  if (!["localhost", "127.0.0.1", "::1", "db"].includes(host)) {
    throw new Error(`Refusé : « ${host} » n'est pas la base locale. Mettre DATABASE_URL vers localhost.`);
  }

  const bricks = await db.brick.findMany({ where: { clientId }, select: { code: true }, orderBy: { code: "asc" } });
  if (bricks.length === 0) throw new Error(`Aucune UGA pour le client ${clientId}.`);

  const data = bricks.flatMap((b) =>
    KPIS.map((k) => {
      const f = 10 ** k.decimals;
      return {
        clientId,
        brickCode: b.code,
        kpiKey: k.key,
        value: Math.round((k.min + rand() * (k.max - k.min)) * f) / f,
      };
    }),
  );

  await db.$transaction([
    db.brickKpi.deleteMany({ where: { clientId, kpiKey: { in: KPIS.map((k) => k.key) } } }),
    db.brickKpi.createMany({ data }),
    db.clientKpi.deleteMany({ where: { clientId } }),
    db.clientKpi.createMany({
      data: KPIS.map((k) => ({ clientId, kpiKey: k.key, label: k.label, unit: k.unit, main: k.main })),
    }),
  ]);

  console.log(`${bricks.length} UGA du client ${clientId} : ${data.length} valeurs de KPI écrites.`);
  for (const k of KPIS) console.log(`  ${k.key} = ${k.label}${k.unit ? ` (${k.unit})` : ""}${k.main ? " — KPI principal" : ""}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
