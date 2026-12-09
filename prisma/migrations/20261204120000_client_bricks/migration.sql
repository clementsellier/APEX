-- Découpage territorial (UGA / zones) et sectorisation propres à chaque client.
-- Les zones existantes, jusqu'ici communes, sont copiées pour chaque client (avec leurs KPI) ;
-- chaque client peut ensuite importer sa propre carte sans toucher à celle des autres.

ALTER TABLE "Account" DROP CONSTRAINT "Account_brickCode_fkey";
ALTER TABLE "BrickKpi" DROP CONSTRAINT "BrickKpi_brickCode_fkey";
DROP INDEX "Brick_territory_idx";

ALTER TABLE "Brick" DROP CONSTRAINT "Brick_pkey", ADD COLUMN "clientId" TEXT;
ALTER TABLE "BrickKpi" DROP CONSTRAINT "BrickKpi_pkey", ADD COLUMN "clientId" TEXT;

-- Une copie par client.
INSERT INTO "Brick" ("clientId", "code", "territory", "department", "shape", "updatedAt")
SELECT c."id", b."code", b."territory", b."department", b."shape", b."updatedAt"
FROM "Brick" b CROSS JOIN "Client" c
WHERE b."clientId" IS NULL;

INSERT INTO "BrickKpi" ("clientId", "brickCode", "kpiKey", "value")
SELECT c."id", k."brickCode", k."kpiKey", k."value"
FROM "BrickKpi" k CROSS JOIN "Client" c
WHERE k."clientId" IS NULL;

DELETE FROM "BrickKpi" WHERE "clientId" IS NULL;
DELETE FROM "Brick" WHERE "clientId" IS NULL;

ALTER TABLE "Brick" ALTER COLUMN "clientId" SET NOT NULL,
  ADD CONSTRAINT "Brick_pkey" PRIMARY KEY ("clientId", "code");
ALTER TABLE "BrickKpi" ALTER COLUMN "clientId" SET NOT NULL,
  ADD CONSTRAINT "BrickKpi_pkey" PRIMARY KEY ("clientId", "brickCode", "kpiKey");

CREATE INDEX "Brick_clientId_territory_idx" ON "Brick"("clientId", "territory");

ALTER TABLE "Brick" ADD CONSTRAINT "Brick_clientId_fkey" FOREIGN KEY ("clientId")
  REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Un PDS ne peut pointer que vers une zone de son propre client.
ALTER TABLE "Account" ADD CONSTRAINT "Account_clientId_brickCode_fkey" FOREIGN KEY ("clientId", "brickCode")
  REFERENCES "Brick"("clientId", "code") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "BrickKpi" ADD CONSTRAINT "BrickKpi_clientId_brickCode_fkey" FOREIGN KEY ("clientId", "brickCode")
  REFERENCES "Brick"("clientId", "code") ON DELETE CASCADE ON UPDATE CASCADE;

-- Lecture cloisonnée (rôle apex_reader) : les zones ne sont plus partagées.
DROP POLICY shared_rows ON "Brick";
DROP POLICY shared_rows ON "BrickKpi";
CREATE POLICY client_rows ON "Brick" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
CREATE POLICY client_rows ON "BrickKpi" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));
