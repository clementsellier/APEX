-- AlterTable
ALTER TABLE "Cycle" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "theoreticalGoalCall" INTEGER;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "clientId" TEXT;

-- CreateTable
CREATE TABLE "Team" (
    "name" TEXT NOT NULL,
    "bu" TEXT,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("name")
);

-- Équipes déjà renseignées sur les utilisateurs : reprises dans le référentiel (BU à compléter).
INSERT INTO "Team" ("name")
SELECT DISTINCT "team" FROM "User" WHERE "team" IS NOT NULL
ON CONFLICT DO NOTHING;

-- Comme les autres tables : API REST de Supabase fermée (Prisma, propriétaire, n'est pas concerné).
ALTER TABLE "Team" ENABLE ROW LEVEL SECURITY;

-- CreateIndex
CREATE INDEX "Cycle_clientId_idx" ON "Cycle"("clientId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_team_fkey" FOREIGN KEY ("team") REFERENCES "Team"("name") ON DELETE SET NULL ON UPDATE CASCADE;
