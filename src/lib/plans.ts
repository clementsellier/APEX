import "server-only";
import { notFound, redirect } from "next/navigation";
import { getClientDb } from "@/lib/client-db";
import { getCurrentUser, requireRole } from "@/lib/dal";
import type { Prisma } from "@/generated/prisma/client";
import type { PlanStatus } from "@/generated/prisma/enums";
import { planScopeFor } from "@/lib/plan-access";
import type { EditorTarget } from "@/app/(app)/field/plans/[planId]/plan-editor";
import { getKpisByBrick, getTeamDisplay } from "@/lib/team-display";

// Statuts dans lesquels le délégué peut modifier son plan directement.
// Le plan en cours (ACTIVE) passera par une demande de modification validée par le manager.
export const EDITABLE_STATUSES: PlanStatus[] = ["IN_CREATION"];

export function isEditable(status: PlanStatus) {
  return EDITABLE_STATUSES.includes(status);
}

// Champs du plan affichés dans l'éditeur (délégué) et l'écran de revue (manager).
const PLAN_VIEW_SELECT = {
  id: true,
  name: true,
  status: true,
  owner: { select: { firstName: true, lastName: true, team: true } },
  cycle: { select: { code: true, startDate: true, endDate: true } },
  targets: {
    select: {
      id: true,
      goalCall: true,
      goalEvtAtt: true,
      goalAemail: true,
      account: {
        select: {
          id: true,
          name: true,
          type: true,
          specialty: true,
          workplace: true,
          brickCode: true,
          qualifs: { select: { team: true, label: true, value: true, color: true } },
        },
      },
    },
  },
} as const;

type PlanView = NonNullable<Awaited<ReturnType<typeof findPlanView>>>;

async function findPlanView(where: Prisma.PlanWhereInput) {
  const rdb = await getClientDb();
  return rdb.plan.findFirst({ where, select: PLAN_VIEW_SELECT });
}

function sortTargets(plan: PlanView) {
  plan.targets.sort(
    (a, b) =>
      (a.account.brickCode ?? "").localeCompare(b.account.brickCode ?? "") ||
      a.account.name.localeCompare(b.account.name),
  );
  return plan;
}

/** Plan du délégué connecté avec ses cibles, triées par brick puis par nom. 404 si ce n'est pas le sien. */
export async function getOwnPlanForEditor(planId: string) {
  const user = await requireRole("FIELD_USER");
  const plan = await findPlanView({ id: planId, ownerId: user.id });
  if (!plan) notFound();
  return sortTargets(plan);
}

/** Plan en lecture seule pour le manager d'équipe (son équipe) ou le siège (tous). 404 sinon. */
export async function getPlanForOverview(planId: string) {
  const user = await requireRole("TEAM_MANAGER", "HQ_USER");
  const scope = planScopeFor(user);
  if (!scope) notFound();
  const plan = await findPlanView({ AND: [{ id: planId }, scope] });
  if (!plan) notFound();
  return sortTargets(plan);
}

/** Plan d'un délégué de l'équipe du manager connecté. 404 si le délégué n'est pas dans son équipe. */
export async function getTeamPlanForReview(planId: string) {
  const user = await requireRole("FIELD_MANAGER");
  const plan = await findPlanView({ id: planId, owner: { managerId: user.id } });
  if (!plan) notFound();
  return sortTargets(plan);
}

/**
 * Cible modifiable par l'utilisateur connecté :
 * - délégué : cible d'un de ses plans en création ;
 * - manager terrain : cible d'un plan de son équipe envoyé en validation.
 * À appeler dans chaque server action : on ne fait jamais confiance aux identifiants reçus du client.
 * `status` est le statut que le plan doit encore avoir au moment de l'écriture.
 */
export async function requireEditableTarget(targetId: string) {
  const user = await getCurrentUser();
  const scope =
    user.role === "FIELD_USER"
      ? { plan: { ownerId: user.id, status: "IN_CREATION" as const } }
      : user.role === "FIELD_MANAGER"
        ? { plan: { owner: { managerId: user.id }, status: "IN_VALIDATION" as const } }
        : null;
  if (!scope) throw new Error("Not allowed to edit plans");

  const rdb = await getClientDb();
  const target = await rdb.target.findFirst({
    where: { id: targetId, plan: scope.plan },
    select: { id: true, planId: true, accountId: true, account: { select: { name: true } } },
  });
  if (!target) throw new Error("Target not found or plan not editable");
  return {
    id: target.id,
    planId: target.planId,
    accountId: target.accountId,
    name: target.account.name,
    user,
    status: scope.plan.status,
  };
}

/** Plan modifiable du délégué connecté. Lève une erreur sinon (à utiliser dans les server actions). */
export async function requireEditablePlan(planId: string) {
  const user = await requireRole("FIELD_USER");
  const rdb = await getClientDb();
  const plan = await rdb.plan.findFirst({
    where: { id: planId, ownerId: user.id, status: { in: EDITABLE_STATUSES } },
    select: { id: true, ownerId: true, territory: true, cycle: { select: { startDate: true } } },
  });
  if (!plan) throw new Error("Plan not found or not editable");
  return {
    id: plan.id,
    ownerId: plan.ownerId,
    territory: plan.territory,
    cycleStart: plan.cycle.startDate,
  };
}

export type Candidate = {
  id: string;
  name: string;
  type: "HCP" | "PHARMACY";
  specialty: string | null;
  workplace: string | null;
  brick: string;
  qualifs: { label: string; value: string; color: string | null }[];
  /** KPI de la zone du PDS affichés à l'équipe (configuration de l'équipe). */
  kpis: Record<string, number>;
  lastCycle: { call: number; evtAtt: number; aemail: number };
  /** Date de la dernière visite (tous cycles confondus), au format ISO. */
  lastCallDate: string | null;
  /** Activité cumulée du PDS pour l'équipe du délégué (table AccountTeam, importée du CRM). */
  team: { call: number; evtAtt: number; aemail: number; lastCallDate: string | null } | null;
};

/**
 * Écran « add target » : PDS du secteur du plan qui n'y sont pas encore,
 * avec leurs qualifications et l'activité réalisée sur le cycle précédent.
 * Un plan qui n'est plus modifiable renvoie vers l'éditeur (lecture seule).
 */
export async function getAddTargetData(planId: string) {
  const user = await requireRole("FIELD_USER");
  const rdb = await getClientDb();

  const plan = await rdb.plan.findFirst({
    where: { id: planId, ownerId: user.id },
    select: {
      id: true,
      name: true,
      status: true,
      territory: true,
      owner: { select: { team: true } },
      cycle: { select: { startDate: true } },
      targets: { select: { accountId: true } },
    },
  });
  if (!plan) notFound();
  if (!isEditable(plan.status)) redirect(`/field/plans/${plan.id}`);

  // Cycle précédent = le dernier cycle terminé avant le début de celui du plan.
  const previousCycle = await rdb.cycle.findFirst({
    where: { clientId: user.clientId!, endDate: { lt: plan.cycle.startDate } },
    orderBy: { endDate: "desc" },
    select: { code: true, startDate: true, endDate: true },
  });

  const accounts = await rdb.account.findMany({
    where: {
      clientId: user.clientId!,
      brick: { territory: plan.territory },
      id: { notIn: plan.targets.map((t) => t.accountId) },
    },
    select: {
      id: true,
      name: true,
      type: true,
      specialty: true,
      workplace: true,
      brickCode: true,
      qualifs: {
        where: plan.owner.team ? { team: plan.owner.team } : undefined,
        select: { label: true, value: true, color: true },
        orderBy: { label: "desc" },
      },
      teamStats: plan.owner.team
        ? {
            where: { team: plan.owner.team },
            select: { nbCall: true, nbEvtAtt: true, nbAprvdEmail: true, lastCallDate: true },
          }
        : false,
    },
    orderBy: [{ brickCode: "asc" }, { lastName: "asc" }, { name: "asc" }],
  });
  const ids = accounts.map((a) => a.id);

  const display = await getTeamDisplay(plan.owner.team);
  const [kpisByBrick, cycleActivity, lastCalls] = await Promise.all([
    getKpisByBrick(
      display,
      accounts.map((a) => a.brickCode),
    ),
    previousCycle
      ? rdb.activity.groupBy({
          by: ["accountId", "type"],
          where: {
            accountId: { in: ids },
            date: { gte: previousCycle.startDate, lte: endOfDay(previousCycle.endDate) },
          },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    rdb.activity.groupBy({
      by: ["accountId"],
      where: { accountId: { in: ids }, type: "CALL" },
      _max: { date: true },
    }),
  ]);

  const counts = new Map<string, Candidate["lastCycle"]>();
  for (const row of cycleActivity) {
    const c = counts.get(row.accountId) ?? { call: 0, evtAtt: 0, aemail: 0 };
    const key = ({ CALL: "call", EVT_ATT: "evtAtt", AEMAIL: "aemail" } as const)[row.type];
    c[key] = row._count._all;
    counts.set(row.accountId, c);
  }
  const lastCallById = new Map(lastCalls.map((r) => [r.accountId, r._max.date]));

  const candidates: Candidate[] = accounts.map((a) => {
    const stats = a.teamStats?.[0];
    const team = stats
      ? {
          call: stats.nbCall,
          evtAtt: stats.nbEvtAtt,
          aemail: stats.nbAprvdEmail,
          lastCallDate: stats.lastCallDate?.toISOString() ?? null,
        }
      : null;
    return {
      id: a.id,
      name: a.name,
      type: a.type,
      specialty: a.specialty,
      workplace: a.workplace,
      brick: a.brickCode ?? "—",
      qualifs: a.qualifs,
      kpis: (a.brickCode && kpisByBrick.get(a.brickCode)) || {},
      lastCycle: counts.get(a.id) ?? { call: 0, evtAtt: 0, aemail: 0 },
      // La dernière visite connue du CRM (AccountTeam) prime sur celle des activités importées.
      lastCallDate: team?.lastCallDate ?? lastCallById.get(a.id)?.toISOString() ?? null,
      team,
    };
  });

  return {
    plan: { id: plan.id, name: plan.name, team: plan.owner.team },
    previousCycle: previousCycle?.code ?? null,
    candidates,
    display,
  };
}

function endOfDay(date: Date) {
  return new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/**
 * Colonnes configurées pour l'équipe du délégué propriétaire du plan, avec les valeurs des KPI
 * affichés pour les zones de ses cibles.
 */
export async function getPlanDisplay(plan: PlanView) {
  const display = await getTeamDisplay(plan.owner.team);
  const kpisByBrick = await getKpisByBrick(
    display,
    plan.targets.map((t) => t.account.brickCode),
  );
  return { display, kpisByBrick };
}

/** Cibles du plan au format attendu par l'éditeur (composant client). */
export function toEditorTargets(
  plan: PlanView,
  kpisByBrick: Map<string, Record<string, number>> = new Map(),
): EditorTarget[] {
  return plan.targets.map((t) => ({
    id: t.id,
    name: t.account.name,
    type: t.account.type,
    specialty: t.account.specialty,
    workplace: t.account.workplace,
    brick: t.account.brickCode ?? "—",
    goalCall: t.goalCall,
    goalEvtAtt: t.goalEvtAtt,
    goalAemail: t.goalAemail,
    // Qualifications de l'équipe du délégué (un PDS peut être qualifié par plusieurs équipes).
    qualifs: t.account.qualifs
      .filter((q) => !plan.owner.team || q.team === plan.owner.team)
      .map(({ label, value, color }) => ({ label, value, color })),
    kpis: (t.account.brickCode && kpisByBrick.get(t.account.brickCode)) || {},
  }));
}
