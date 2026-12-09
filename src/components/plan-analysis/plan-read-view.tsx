import { PlanEditor } from "@/app/(app)/field/plans/[planId]/plan-editor";
import { PlanHistory } from "@/components/plan-status";
import { PlanDiscussion } from "@/components/plan-discussion/plan-discussion";
import { getPlanForOverview, getPlanDisplay, toEditorTargets } from "@/lib/plans";
import { getPlanHistory } from "@/lib/plan-workflow";
import { PlanTabs } from "./plan-tabs";

/** Plan en lecture seule (manager d'équipe, siège) : cibles, objectifs, historique. */
export async function PlanReadView({
  planId,
  base,
  backHref,
}: {
  planId: string;
  base: string;
  backHref: string;
}) {
  const plan = await getPlanForOverview(planId);
  const [history, { display, kpisByBrick }] = await Promise.all([
    getPlanHistory(plan.id),
    getPlanDisplay(plan),
  ]);
  const targets = toEditorTargets(plan, kpisByBrick);

  return (
    <div className="flex flex-col gap-10">
      <PlanEditor
        key={targets.map((t) => t.id).join()}
        planId={plan.id}
        planName={plan.name}
        ownerName={`${plan.owner.firstName} ${plan.owner.lastName}`}
        status={plan.status}
        editable={false}
        mode="manager"
        initialTargets={targets}
        display={display}
        backHref={backHref}
        // Pas de bandeau « lecture seule » : ces espaces sont en consultation par nature.
        readOnlyNotice={false}
        panel={<PlanTabs base={base} active="plan" withPlanTab />}
      />
      <PlanDiscussion history={history} viewerId="" audience="readOnly" />
      <PlanHistory history={history} />
    </div>
  );
}
