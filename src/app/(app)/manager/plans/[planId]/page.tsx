import { Suspense } from "react";
import { PlanEditor } from "@/app/(app)/field/plans/[planId]/plan-editor";
import { PlanHistory, PlanNotice } from "@/components/plan-status";
import { PlanDiscussion } from "@/components/plan-discussion/plan-discussion";
import { getCurrentUser } from "@/lib/dal";
import { getTeamPlanForReview, getPlanDisplay, toEditorTargets } from "@/lib/plans";
import { getPlanHistory } from "@/lib/plan-workflow";
import { ReviewPanel } from "./review-panel";

// Revue d'un plan par le manager terrain : lecture du plan, puis validation ou renvoi.
export default function ReviewPage({ params }: PageProps<"/manager/plans/[planId]">) {
  return (
    <Suspense>
      <ReviewContent params={params} />
    </Suspense>
  );
}

async function ReviewContent({
  params,
}: {
  params: PageProps<"/manager/plans/[planId]">["params"];
}) {
  const { planId } = await params;
  const plan = await getTeamPlanForReview(planId);
  const [history, { display, kpisByBrick }, viewer] = await Promise.all([
    getPlanHistory(plan.id),
    getPlanDisplay(plan),
    getCurrentUser(),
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
        // Le manager peut ajuster le plan tant qu'il n'a pas rendu sa décision.
        editable={plan.status === "IN_VALIDATION"}
        mode="manager"
        initialTargets={targets}
        display={display}
        backHref="/manager"
        notice={<PlanNotice status={plan.status} history={history} audience="manager" />}
        panel={
          plan.status === "IN_VALIDATION" ? (
            <ReviewPanel planId={plan.id} ownerFirstName={plan.owner.firstName} />
          ) : undefined
        }
      />
      <PlanDiscussion history={history} viewerId={viewer.id} planId={plan.id} audience="manager" />
      <PlanHistory history={history} />
    </div>
  );
}
