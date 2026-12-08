import { Suspense } from "react";
import { CostsView } from "@/components/plan-costs/costs-view";
import { requireRole } from "@/lib/dal";

// Coûts des plans du périmètre : budget du cycle, coût par médecin ciblé, par délégué et par UGA.
export default function CostsPage({ searchParams }: PageProps<"/team/costs">) {
  return (
    <Suspense>
      <CostsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CostsContent({
  searchParams,
}: {
  searchParams: PageProps<"/team/costs">["searchParams"];
}) {
  const [, params] = await Promise.all([requireRole("TEAM_MANAGER"), searchParams]);
  const cycle = Array.isArray(params.cycle) ? params.cycle[0] : params.cycle;
  return <CostsView base="/team" cycle={cycle} />;
}
