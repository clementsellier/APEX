-- Équipes propres à chaque client, configuration des équipes (qualifications et KPI affichés),
-- client et traçabilité (création / dernière modification) des plans et des cibles.
-- Une seule transaction : en cas d'erreur, rien n'est appliqué.
BEGIN;

-- ─── Équipes par client ──────────────────────────────────────────────────────
ALTER TABLE "User" DROP CONSTRAINT "User_team_fkey";
ALTER TABLE "Team" DROP CONSTRAINT "Team_pkey";
ALTER TABLE "Team" ADD COLUMN "clientId" TEXT;

-- Chaque équipe existante est recopiée pour chaque client (comme le découpage territorial),
-- puis l'équipe sans client est supprimée.
INSERT INTO "Team" ("clientId", "name", "bu")
SELECT c."id", t."name", t."bu"
FROM "Team" t CROSS JOIN "Client" c
WHERE t."clientId" IS NULL;
DELETE FROM "Team" WHERE "clientId" IS NULL;
-- Équipes portées par un utilisateur mais absentes du référentiel (sécurité avant la clé).
INSERT INTO "Team" ("clientId", "name")
SELECT DISTINCT u."clientId", u."team" FROM "User" u
WHERE u."team" IS NOT NULL AND u."clientId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "Team" t WHERE t."clientId" = u."clientId" AND t."name" = u."team");
-- Un utilisateur sans client (super admin) n'a pas d'équipe.
UPDATE "User" SET "team" = NULL WHERE "clientId" IS NULL AND "team" IS NOT NULL;

ALTER TABLE "Team" ALTER COLUMN "clientId" SET NOT NULL,
  ADD CONSTRAINT "Team_pkey" PRIMARY KEY ("clientId", "name");
ALTER TABLE "Team" ADD CONSTRAINT "Team_clientId_fkey" FOREIGN KEY ("clientId")
  REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Un utilisateur ne peut appartenir qu'à une équipe de son client. RESTRICT : SET NULL
-- viderait aussi clientId, qui fait partie de la clé.
ALTER TABLE "User" ADD CONSTRAINT "User_clientId_team_fkey" FOREIGN KEY ("clientId", "team")
  REFERENCES "Team"("clientId", "name") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Configuration des équipes ───────────────────────────────────────────────
CREATE TABLE "TeamQualif" (
    "clientId" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "displayLabel" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "TeamQualif_pkey" PRIMARY KEY ("clientId","team","label")
);
CREATE TABLE "TeamKpi" (
    "clientId" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "kpiKey" TEXT NOT NULL,
    "label" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "TeamKpi_pkey" PRIMARY KEY ("clientId","team","kpiKey")
);
ALTER TABLE "TeamQualif" ADD CONSTRAINT "TeamQualif_clientId_team_fkey" FOREIGN KEY ("clientId", "team")
  REFERENCES "Team"("clientId", "name") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamKpi" ADD CONSTRAINT "TeamKpi_clientId_team_fkey" FOREIGN KEY ("clientId", "team")
  REFERENCES "Team"("clientId", "name") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamKpi" ADD CONSTRAINT "TeamKpi_kpiKey_fkey" FOREIGN KEY ("kpiKey")
  REFERENCES "KpiDefinition"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Plans : client et traçabilité ───────────────────────────────────────────
ALTER TABLE "Plan" ADD COLUMN "clientId" TEXT,
  ADD COLUMN "createdById" TEXT,
  ADD COLUMN "updatedById" TEXT;
UPDATE "Plan" p SET "clientId" = c."clientId" FROM "Cycle" c WHERE c."id" = p."cycleId";
-- Auteur de la création : celui de l'événement CREATED, sinon le propriétaire du plan.
UPDATE "Plan" p SET "createdById" = COALESCE(
  (SELECT e."actorId" FROM "PlanEvent" e WHERE e."planId" = p."id" AND e."action" = 'CREATED'
   ORDER BY e."createdAt" LIMIT 1),
  p."ownerId");
UPDATE "Plan" SET "updatedById" = "createdById";
ALTER TABLE "Plan" ALTER COLUMN "clientId" SET NOT NULL;

-- Le nom d'un plan est unique pour un client (et non plus pour toute la plateforme).
DROP INDEX "Plan_name_key";
CREATE UNIQUE INDEX "Plan_clientId_name_key" ON "Plan"("clientId", "name");
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_clientId_fkey" FOREIGN KEY ("clientId")
  REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_createdById_fkey" FOREIGN KEY ("createdById")
  REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_updatedById_fkey" FOREIGN KEY ("updatedById")
  REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Cibles : traçabilité ────────────────────────────────────────────────────
ALTER TABLE "Target" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "createdById" TEXT,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updatedById" TEXT;
-- Cibles existantes : dates et auteur repris du plan.
UPDATE "Target" t SET "createdAt" = p."createdAt", "updatedAt" = p."updatedAt",
  "createdById" = p."createdById", "updatedById" = p."updatedById"
FROM "Plan" p WHERE p."id" = t."planId";
ALTER TABLE "Target" ADD CONSTRAINT "Target_createdById_fkey" FOREIGN KEY ("createdById")
  REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Target" ADD CONSTRAINT "Target_updatedById_fkey" FOREIGN KEY ("updatedById")
  REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Lecture cloisonnée (rôle apex_reader) ───────────────────────────────────
ALTER TABLE "TeamQualif" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TeamKpi" ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON "TeamQualif", "TeamKpi" TO apex_reader;
DROP POLICY shared_rows ON "Team";
CREATE POLICY client_rows ON "Team" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "TeamQualif" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "TeamKpi" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
-- Plans : le client est désormais porté par le plan lui-même.
DROP POLICY client_rows ON "Plan";
CREATE POLICY client_rows ON "Plan" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true)
    AND EXISTS (SELECT 1 FROM "User" u WHERE u."id" = "Plan"."ownerId"
            AND u."clientId" = current_setting('apex.client_id', true)));

COMMIT;
