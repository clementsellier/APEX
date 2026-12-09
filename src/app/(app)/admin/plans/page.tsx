import { Suspense } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { db } from "@/lib/db";
import { cycleScope } from "@/lib/client-scope";
import { STATUS_STYLE } from "@/components/plans-overview/overview";
import { PlanFilters } from "./plan-filters";
import { PlanForm } from "./plan-form";
import { TheoreticalGoal } from "./theoretical-goal";

// Plans de cycle : pour une équipe et un cycle, les plans de chaque délégué avec leurs objectifs
// (théorique saisi par l'administrateur, calculés et saisis au niveau des cibles).
export default function AdminPlansPage({ searchParams }: PageProps<"/admin/plans">) {
  return (
    <Suspense>
      <AdminPlansContent searchParams={searchParams} />
    </Suspense>
  );
}

/** Objectifs des cibles : valeur calculée (proposée) puis valeur saisie dans le plan. */
const CHANNELS = [
  { key: "call", calculated: "calculatedGoalCall", goal: "goalCall" },
  { key: "evtAtt", calculated: "calculatedGoalEvtAtt", goal: "goalEvtAtt" },
  { key: "aemail", calculated: "calculatedGoalAemail", goal: "goalAemail" },
] as const;
type SumKey = (typeof CHANNELS)[number]["calculated" | "goal"];
type Sums = Record<SumKey, number>;
const EMPTY_SUMS: Sums = {
  calculatedGoalCall: 0,
  goalCall: 0,
  calculatedGoalEvtAtt: 0,
  goalEvtAtt: 0,
  calculatedGoalAemail: 0,
  goalAemail: 0,
};

async function AdminPlansContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/plans">["searchParams"];
}) {
  const admin = await requireClientAdmin();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

  const [teams, cycles, fieldUsers, territories, t, tStatus, format] = await Promise.all([
    db.team.findMany({
      where: { clientId: admin.clientId },
      select: { name: true, bu: true },
      orderBy: { name: "asc" },
    }),
    db.cycle.findMany({
      where: cycleScope(admin),
      select: { id: true, code: true, label: true, startDate: true, endDate: true },
      orderBy: { startDate: "desc" },
    }),
    // Pour la création d'un plan : délégués actifs et secteurs du découpage du client.
    db.user.findMany({
      where: { clientId: admin.clientId, role: "FIELD_USER", status: "ACTIVE" },
      select: { id: true, firstName: true, lastName: true, team: true, primaryTerritory: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    }),
    db.brick.findMany({
      where: { clientId: admin.clientId, territory: { not: null } },
      select: { territory: true },
      distinct: ["territory"],
      orderBy: { territory: "asc" },
    }),
    getTranslations("Admin.plans"),
    getTranslations("Plan.status"),
    getFormatter(),
  ]);

  // Par défaut : le cycle en cours (sinon le plus récent) et l'équipe si elle est seule.
  const now = new Date();
  const defaultCycle = cycles.find((c) => c.startDate <= now && now <= c.endDate) ?? cycles[0];
  const cycleCode = one(params.cycle) || defaultCycle?.code || "";
  const team = one(params.team) || (teams.length === 1 ? teams[0].name : "");
  const cycle = cycles.find((c) => c.code === cycleCode);

  const plans =
    cycle && team
      ? await db.plan.findMany({
          where: { cycleId: cycle.id, owner: { team, clientId: admin.clientId } },
          select: {
            id: true,
            name: true,
            status: true,
            territory: true,
            theoreticalGoalCall: true,
            owner: { select: { firstName: true, lastName: true } },
            _count: { select: { targets: true } },
          },
          orderBy: [{ owner: { lastName: "asc" } }, { owner: { firstName: "asc" } }],
        })
      : [];
  const sumsByPlan = new Map<string, Sums>();
  if (plans.length) {
    const grouped = await db.target.groupBy({
      by: ["planId"],
      where: { planId: { in: plans.map((p) => p.id) } },
      _sum: {
        calculatedGoalCall: true,
        goalCall: true,
        calculatedGoalEvtAtt: true,
        goalEvtAtt: true,
        calculatedGoalAemail: true,
        goalAemail: true,
      },
    });
    for (const g of grouped) {
      const sums = { ...EMPTY_SUMS };
      for (const k of Object.keys(sums) as SumKey[]) sums[k] = g._sum[k] ?? 0;
      sumsByPlan.set(g.planId, sums);
    }
  }

  const totals = { ...EMPTY_SUMS };
  let theoreticalTotal = 0;
  let targetsTotal = 0;
  for (const p of plans) {
    const sums = sumsByPlan.get(p.id) ?? EMPTY_SUMS;
    for (const k of Object.keys(totals) as SumKey[]) totals[k] += sums[k];
    theoreticalTotal += p.theoreticalGoalCall ?? 0;
    targetsTotal += p._count.targets;
  }
  const n = (v: number) => format.number(v);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-foreground/60">{t("intro")}</p>
      </div>

      <PlanFilters
        team={team}
        cycle={cycleCode}
        teams={teams}
        cycles={cycles.map(({ id, code, label }) => ({ id, code, label }))}
      />

      {cycles.length > 0 && (
        <PlanForm
          key={cycle?.id}
          cycles={cycles.map(({ id, code }) => ({ id, code }))}
          defaultCycleId={cycle?.id ?? cycles[0].id}
          territories={territories.map((b) => b.territory!)}
          owners={fieldUsers
            .filter((u) => !team || u.team === team)
            .map((u) => ({
              id: u.id,
              name: `${u.firstName} ${u.lastName}`,
              team: u.team,
              territory: u.primaryTerritory,
            }))}
        />
      )}

      {!team || !cycle ? (
        <p className="rounded-xl bg-foreground/5 px-4 py-6 text-center text-sm text-foreground/60">
          {teams.length === 0 ? t("noTeams") : cycles.length === 0 ? t("noCycles") : t("choose")}
        </p>
      ) : plans.length === 0 ? (
        <p className="rounded-xl bg-foreground/5 px-4 py-6 text-center text-sm text-foreground/60">
          {t("empty", { team, cycle: cycle.code })}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-foreground/5 text-foreground/60">
              <tr>
                <th rowSpan={2} className="px-4 py-2 font-medium">
                  {t("col.status")}
                </th>
                <th rowSpan={2} className="px-4 py-2 font-medium">
                  {t("col.user")}
                </th>
                <th rowSpan={2} className="px-4 py-2 text-right font-medium">
                  {t("col.targets")}
                </th>
                <th rowSpan={2} className="px-4 py-2 text-right font-medium">
                  {t("col.theoretical")}
                </th>
                {CHANNELS.map((c) => (
                  <th
                    key={c.key}
                    colSpan={2}
                    className="border-l border-black/5 px-4 pt-2 text-center font-medium dark:border-white/10"
                  >
                    {t(`channel.${c.key}`)}
                  </th>
                ))}
              </tr>
              <tr className="text-xs">
                {CHANNELS.map((c) => [
                  <th
                    key={`${c.key}-calc`}
                    className="border-l border-black/5 px-4 pb-2 text-right font-normal dark:border-white/10"
                  >
                    {t("col.calculated")}
                  </th>,
                  <th key={`${c.key}-goal`} className="px-4 pb-2 text-right font-normal">
                    {t("col.goal")}
                  </th>,
                ])}
              </tr>
            </thead>
            <tbody>
              {plans.map((p) => {
                const sums = sumsByPlan.get(p.id) ?? EMPTY_SUMS;
                return (
                  <tr key={p.id} className="border-t border-black/5 dark:border-white/10">
                    <td className="px-4 py-2.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${STATUS_STYLE[p.status]}`}
                      >
                        {tStatus(p.status)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium">
                        {p.owner.firstName} {p.owner.lastName}
                      </span>
                      <span className="block font-mono text-xs text-foreground/50">{p.name}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{n(p._count.targets)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <TheoreticalGoal planId={p.id} value={p.theoreticalGoalCall} />
                    </td>
                    {CHANNELS.map((c) => [
                      <td
                        key={`${c.key}-calc`}
                        className="border-l border-black/5 px-4 py-2.5 text-right text-foreground/60 tabular-nums dark:border-white/10"
                      >
                        {n(sums[c.calculated])}
                      </td>,
                      <td
                        key={`${c.key}-goal`}
                        className="px-4 py-2.5 text-right font-medium tabular-nums"
                      >
                        {n(sums[c.goal])}
                      </td>,
                    ])}
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-black/10 font-medium dark:border-white/15">
              <tr>
                <td className="px-4 py-3" colSpan={2}>
                  {t("total", { count: plans.length })}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{n(targetsTotal)}</td>
                <td className="px-4 py-3 pr-11 text-right tabular-nums">{n(theoreticalTotal)}</td>
                {CHANNELS.map((c) => [
                  <td
                    key={`${c.key}-calc`}
                    className="border-l border-black/5 px-4 py-3 text-right text-foreground/60 tabular-nums dark:border-white/10"
                  >
                    {n(totals[c.calculated])}
                  </td>,
                  <td key={`${c.key}-goal`} className="px-4 py-3 text-right tabular-nums">
                    {n(totals[c.goal])}
                  </td>,
                ])}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
