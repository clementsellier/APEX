import { Suspense } from "react";
import { CostsView } from "@/components/plan-costs/costs-view";
import { requireRole } from "@/lib/dal";

// Coûts des plans du périmètre : budget du cycle, coût par médecin ciblé, par délégué et par UGA.
export default function CostsPage({ searchParams }: PageProps<"/manager/costs">) {
  return (
    <Suspense>
      <CostsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function CostsContent({
  searchParams,
}: {
  searchParams: PageProps<"/manager/costs">["searchParams"];
}) {
  const [, params] = await Promise.all([requireRole("FIELD_MANAGER"), searchParams]);
  const cycle = Array.isArray(params.cycle) ? params.cycle[0] : params.cycle;
  return <CostsView base="/manager" cycle={cycle} />;
}
