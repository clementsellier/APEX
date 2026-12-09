// Supprime un client et TOUTES ses données (utilisateurs, équipes, carte, PDS, cycles, plans…),
// par exemple après une démo. Les autres clients ne sont pas touchés.
//
//   npm run db:delete-client -- DEMO              → montre ce qui serait supprimé (rien n'est écrit)
//   npm run db:delete-client -- DEMO --confirm    → supprime, en une seule transaction
//
// Agit sur la base de .env (DATABASE_URL / DIRECT_URL) : vérifier laquelle avant de confirmer.

import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { pgOptions } from "../src/lib/pg-options";

const [clientId, flag] = process.argv.slice(2);
if (!clientId) {
  console.error("Usage : npm run db:delete-client -- <ID_CLIENT> [--confirm]");
  process.exit(1);
}
const confirm = flag === "--confirm";

const db = new PrismaClient({ adapter: new PrismaPg(pgOptions()) });

async function main() {
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true, name: true } });
  if (!client) {
    console.error(`Client ${clientId} introuvable.`);
    process.exit(1);
  }
  const host = (process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "").replace(/^.*@/, "").replace(/[/?].*$/, "");
  const C = { clientId };
  const ofAccount = { account: C };
  const ofPlan = { plan: C };
  const users = { OR: [{ actor: C }, { target: C }] };

  const counts = {
    utilisateurs: await db.user.count({ where: C }),
    équipes: await db.team.count({ where: C }),
    zones: await db.brick.count({ where: C }),
    pds: await db.account.count({ where: C }),
    qualifications: await db.accountQualif.count({ where: ofAccount }),
    "activité équipes": await db.accountTeam.count({ where: ofAccount }),
    "activité réalisée": await db.activity.count({ where: ofAccount }),
    cycles: await db.cycle.count({ where: C }),
    plans: await db.plan.count({ where: C }),
    cibles: await db.target.count({ where: ofPlan }),
    "connexions « en tant que »": await db.impersonation.count({ where: users }),
  };
  console.log(`Base : ${host}`);
  console.log(`Client ${client.id} — ${client.name}`);
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(28)} ${v}`);

  if (!confirm) {
    console.log("\nRien n'a été supprimé. Relancer avec --confirm pour supprimer.");
    return;
  }

  await db.$transaction(
    async (tx) => {
      // Plans et tout ce qui en dépend.
      await tx.targetProduct.deleteMany({ where: { target: ofPlan } });
      await tx.target.deleteMany({ where: ofPlan });
      await tx.planEvent.deleteMany({ where: ofPlan });
      await tx.plan.deleteMany({ where: C });
      await tx.cycle.deleteMany({ where: C });
      // PDS et leurs données.
      await tx.activity.deleteMany({ where: ofAccount });
      await tx.activity.updateMany({ where: { user: C }, data: { userId: null } });
      await tx.accountTeam.deleteMany({ where: ofAccount });
      await tx.accountQualif.deleteMany({ where: ofAccount });
      await tx.address.deleteMany({ where: ofAccount });
      await tx.account.deleteMany({ where: C });
      // Utilisateurs (et le journal des connexions « en tant que » qui les concerne).
      await tx.impersonation.deleteMany({ where: users });
      await tx.user.updateMany({ where: C, data: { managerId: null } });
      await tx.user.deleteMany({ where: C });
      // Équipes (avec leur configuration), carte (avec ses KPI), puis le client.
      await tx.team.deleteMany({ where: C });
      await tx.brick.deleteMany({ where: C });
      await tx.client.delete({ where: { id: clientId } });
    },
    { timeout: 120_000 },
  );
  console.log(`\nClient ${clientId} supprimé avec toutes ses données.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
