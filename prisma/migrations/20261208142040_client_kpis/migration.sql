-- CreateTable
CREATE TABLE "ClientKpi" (
    "clientId" TEXT NOT NULL,
    "kpiKey" TEXT NOT NULL,
    "label" TEXT,
    "unit" TEXT,
    "main" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ClientKpi_pkey" PRIMARY KEY ("clientId","kpiKey")
);

-- AddForeignKey
ALTER TABLE "ClientKpi" ADD CONSTRAINT "ClientKpi_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientKpi" ADD CONSTRAINT "ClientKpi_kpiKey_fkey" FOREIGN KEY ("kpiKey") REFERENCES "KpiDefinition"("key") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Cloisonnement par client (voir 20261204090100_clients_and_rls).
ALTER TABLE "ClientKpi" ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON "ClientKpi" TO apex_reader;
CREATE POLICY client_rows ON "ClientKpi" FOR SELECT TO apex_reader
  USING ("clientId" = current_setting('apex.client_id', true));

-- Huit emplacements de KPI de zone (kpi1 … kpi8), nommés ensuite par chaque client.
INSERT INTO "KpiDefinition" ("key", "label", "unit")
SELECT 'kpi' || n, 'KPI ' || n, NULL FROM generate_series(1, 8) AS n
ON CONFLICT ("key") DO NOTHING;
