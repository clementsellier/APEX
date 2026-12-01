-- Row Level Security sur toutes les tables, sans politique.
-- Sur Supabase, le schéma public est exposé par l'API automatique (PostgREST, clés anon/authenticated) :
-- sans politique, cette API ne peut ni lire ni écrire. L'application passe par Prisma avec le rôle
-- propriétaire des tables, qui n'est pas soumis au RLS : rien ne change pour elle (ni en local).

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Cycle" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Plan" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlanEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Target" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TargetProduct" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Address" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AccountQualif" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Brick" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "KpiDefinition" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BrickKpi" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Activity" ENABLE ROW LEVEL SECURITY;

-- Table de suivi des migrations : absente de la base temporaire utilisée par « migrate dev ».
DO $$
BEGIN
  IF to_regclass('public._prisma_migrations') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY';
  END IF;
END $$;
