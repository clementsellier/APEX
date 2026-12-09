-- Clients (laboratoires), PDS par client, activité des PDS par équipe, journal des connexions
-- « en tant que », et cloisonnement par client vérifié par la base (RLS) pour la lecture des plans.

-- ─── Clients ────────────────────────────────────────────────────────────────
CREATE TYPE "ClientStatus" AS ENUM ('ACTIVE', 'INACTIVE');

CREATE TABLE "Client" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "addressLine1" TEXT,
    "addressLine2" TEXT,
    "postalCode" TEXT,
    "city" TEXT,
    "status" "ClientStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Client_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Account" ADD COLUMN "clientId" TEXT;

-- Reprise de l'existant :
-- - les clients déjà saisis sur les utilisateurs et les cycles deviennent des fiches client ;
-- - un administrateur sans client devient super admin ;
-- - ce qui n'a pas de client (autres utilisateurs, cycles, tous les PDS) va au client par défaut :
--   le seul client déjà utilisé s'il n'y en a qu'un, sinon « CL01 » (créé si besoin).
DO $$
DECLARE
  default_client TEXT;
BEGIN
  INSERT INTO "Client" ("id", "name", "updatedAt")
  SELECT DISTINCT c, c, CURRENT_TIMESTAMP FROM (
    SELECT "clientId" AS c FROM "User" WHERE "clientId" IS NOT NULL
    UNION SELECT "clientId" FROM "Cycle" WHERE "clientId" IS NOT NULL
  ) used;

  UPDATE "User" SET "role" = 'SUPER_ADMIN' WHERE "role" = 'CLIENT_ADMIN' AND "clientId" IS NULL;

  SELECT CASE WHEN count(*) = 1 THEN min("id") ELSE 'CL01' END INTO default_client FROM "Client";

  IF EXISTS (SELECT 1 FROM "Account")
     OR EXISTS (SELECT 1 FROM "Cycle" WHERE "clientId" IS NULL)
     OR EXISTS (SELECT 1 FROM "User" WHERE "clientId" IS NULL AND "role" <> 'SUPER_ADMIN') THEN
    INSERT INTO "Client" ("id", "name", "updatedAt")
    VALUES (default_client, 'Client par défaut', CURRENT_TIMESTAMP)
    ON CONFLICT ("id") DO NOTHING;
    UPDATE "User" SET "clientId" = default_client WHERE "clientId" IS NULL AND "role" <> 'SUPER_ADMIN';
    UPDATE "Cycle" SET "clientId" = default_client WHERE "clientId" IS NULL;
    UPDATE "Account" SET "clientId" = default_client;
  END IF;
END $$;

ALTER TABLE "Cycle" ALTER COLUMN "clientId" SET NOT NULL;
ALTER TABLE "Account" ALTER COLUMN "clientId" SET NOT NULL;

-- L'identifiant CRM d'un PDS est unique par client (un même médecin peut exister chez deux clients).
DROP INDEX "Account_crmId_key";
CREATE UNIQUE INDEX "Account_clientId_crmId_key" ON "Account"("clientId", "crmId");
CREATE INDEX "Account_clientId_brickCode_idx" ON "Account"("clientId", "brickCode");
CREATE INDEX "User_clientId_idx" ON "User"("clientId");

ALTER TABLE "User" ADD CONSTRAINT "User_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Cycle" ADD CONSTRAINT "Cycle_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Activité des PDS par équipe ────────────────────────────────────────────
CREATE TABLE "AccountTeam" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "nbCall" INTEGER NOT NULL DEFAULT 0,
    "lastCallDate" DATE,
    "nbAprvdEmail" INTEGER NOT NULL DEFAULT 0,
    "nbEvtAtt" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountTeam_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccountTeam_accountId_team_key" ON "AccountTeam"("accountId", "team");
ALTER TABLE "AccountTeam" ADD CONSTRAINT "AccountTeam_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ─── Journal des connexions « en tant que » ─────────────────────────────────
CREATE TABLE "Impersonation" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Impersonation_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Impersonation_actorId_createdAt_idx" ON "Impersonation"("actorId", "createdAt");
CREATE INDEX "Impersonation_targetId_createdAt_idx" ON "Impersonation"("targetId", "createdAt");
ALTER TABLE "Impersonation" ADD CONSTRAINT "Impersonation_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Impersonation" ADD CONSTRAINT "Impersonation_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- API REST de Supabase fermée sur les nouvelles tables, comme sur les autres.
ALTER TABLE "Client" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountTeam" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Impersonation" ENABLE ROW LEVEL SECURITY;

-- ─── Lecture des plans sous un rôle restreint (RLS) ─────────────────────────
-- L'application lit les plans dans une transaction où elle prend le rôle « apex_reader » et
-- indique son client (apex.client_id) : voir src/lib/client-db.ts. Ce rôle n'a que la lecture,
-- et les politiques ci-dessous ne lui montrent que les lignes de ce client. Une requête dont le
-- filtre client serait oublié ou faux ne renvoie donc rien d'un autre client.
-- Sans client indiqué, current_setting renvoie NULL : aucune ligne n'est visible.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'apex_reader') THEN
    CREATE ROLE apex_reader NOLOGIN;
  END IF;
END $$;
-- Le compte de connexion de l'application peut prendre ce rôle (SET ROLE dans une transaction).
GRANT apex_reader TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO apex_reader;
GRANT SELECT ON "Client", "User", "Team", "Cycle", "Plan", "PlanEvent", "Target", "TargetProduct",
  "Product", "Account", "Address", "AccountQualif", "AccountTeam", "Activity", "Brick",
  "KpiDefinition", "BrickKpi" TO apex_reader;

CREATE POLICY client_rows ON "Client" FOR SELECT TO apex_reader
  USING ("id" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "User" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "Cycle" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "Account" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));

-- Plans : ceux d'un cycle du client, dont le propriétaire est aussi du client.
CREATE POLICY client_rows ON "Plan" FOR SELECT TO apex_reader
  USING (
    EXISTS (SELECT 1 FROM "Cycle" c WHERE c."id" = "Plan"."cycleId"
            AND c."clientId" = current_setting('apex.client_id', true))
    AND EXISTS (SELECT 1 FROM "User" u WHERE u."id" = "Plan"."ownerId"
            AND u."clientId" = current_setting('apex.client_id', true))
  );
-- Lignes rattachées à un plan visible (les sous-requêtes passent elles-mêmes par le RLS).
CREATE POLICY client_rows ON "PlanEvent" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Plan" p WHERE p."id" = "PlanEvent"."planId"));
-- Une cible doit appartenir à un plan visible ET viser un PDS du client.
CREATE POLICY client_rows ON "Target" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Plan" p WHERE p."id" = "Target"."planId")
     AND EXISTS (SELECT 1 FROM "Account" a WHERE a."id" = "Target"."accountId"));
CREATE POLICY client_rows ON "TargetProduct" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Target" t WHERE t."id" = "TargetProduct"."targetId"));
-- Données d'un PDS visible.
CREATE POLICY client_rows ON "Address" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Account" a WHERE a."id" = "Address"."accountId"));
CREATE POLICY client_rows ON "AccountQualif" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Account" a WHERE a."id" = "AccountQualif"."accountId"));
CREATE POLICY client_rows ON "AccountTeam" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Account" a WHERE a."id" = "AccountTeam"."accountId"));
CREATE POLICY client_rows ON "Activity" FOR SELECT TO apex_reader
  USING (EXISTS (SELECT 1 FROM "Account" a WHERE a."id" = "Activity"."accountId"));
-- Référentiels partagés entre clients.
CREATE POLICY shared_rows ON "Team" FOR SELECT TO apex_reader USING (true);
CREATE POLICY shared_rows ON "Product" FOR SELECT TO apex_reader USING (true);
CREATE POLICY shared_rows ON "Brick" FOR SELECT TO apex_reader USING (true);
CREATE POLICY shared_rows ON "KpiDefinition" FOR SELECT TO apex_reader USING (true);
CREATE POLICY shared_rows ON "BrickKpi" FOR SELECT TO apex_reader USING (true);
