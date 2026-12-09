import "server-only";
import { notFound } from "next/navigation";
import { getClientDb } from "@/lib/client-db";
import { requireRole } from "@/lib/dal";
import { planScopeFor } from "@/lib/plan-access";
import type { PlanStatus } from "@/generated/prisma/enums";

// Chiffrage des plans à partir de ce qui est PLANIFIÉ (objectifs des cibles) et des coûts de
// l'équipe du délégué : visites → journées de travail → coût, plus un coût par événement et e-mail.

type TeamCosts = {
  dayCost: number | null;
  callsPerDay: number | null;
  evtAttCost: number | null;
  aemailCost: number | null;
};
type Goals = { goalCall: number; goalEvtAtt: number; goalAemail: number };

/** Coût d'un ensemble d'objectifs, ou null si les coûts de l'équipe ne sont pas renseignés. */
function costOf(g: Goals, c: TeamCosts | undefined) {
  if (!c || c.dayCost === null || !c.callsPerDay) return null;
  const days = g.goalCall / c.callsPerDay;
  return {
    days,
    cost: days * c.dayCost + g.goalEvtAtt * (c.evtAttCost ?? 0) + g.goalAemail * (c.aemailCost ?? 0),
  };
}

export type PlanCost = {
  planId: string;
  name: string;
  status: PlanStatus;
  owner: string;
  team: string | null;
  manager: { id: string; name: string } | null;
  targets: number;
  calls: number;
  days: number | null;
  cost: number | null;
  /** Coût du plan du même délégué (sinon du même secteur) au cycle précédent. */
  previousCost: number | null;
};

export type CostGroup = {
  key: string;
  label: string;
  plans: number;
  targets: number;
  days: number;
  cost: number;
  previousCost: number | null;
};

export type BrickCost = { brick: string; territory: string | null; targets: number; cost: number };

export type CostReport = {
  cycles: { code: string; label: string | null }[];
  cycle: { code: string; label: string | null } | null;
  previousCycle: string | null;
  total: CostGroup;
  plans: PlanCost[];
  managers: CostGroup[];
  bricks: BrickCost[];
  /** Équipes dont les coûts ne sont pas renseignés : leurs plans ne sont pas chiffrés. */
  missingCosts: string[];
};

const sum = <T>(items: T[], f: (x: T) => number) => items.reduce((s, x) => s + f(x), 0);

/** Vue coûts du périmètre de l'utilisateur (DR, directeur des ventes, siège) pour un cycle. */
export async function getCostReport(cycleCode?: string): Promise<CostReport> {
  const user = await requireRole("FIELD_MANAGER", "TEAM_MANAGER", "HQ_USER");
  const scope = planScopeFor(user);
  if (!scope) notFound();
  const rdb = await getClientDb();

  const [cycles, teams] = await Promise.all([
    rdb.cycle.findMany({
      where: { plans: { some: scope } },
      select: { id: true, code: true, label: true, startDate: true },
      orderBy: { startDate: "desc" },
    }),
    rdb.team.findMany({
      where: { clientId: user.clientId! },
      select: { name: true, dayCost: true, callsPerDay: true, evtAttCost: true, aemailCost: true },
    }),
  ]);
  const empty = { key: "", label: "", plans: 0, targets: 0, days: 0, cost: 0, previousCost: null };
  // Par défaut : le cycle le plus récent qui a des plans (celui en préparation ou en cours).
  const cycle = cycles.find((c) => c.code === cycleCode) ?? cycles[0];
  if (!cycle) {
    return {
      cycles: [],
      cycle: null,
      previousCycle: null,
      total: empty,
      plans: [],
      managers: [],
      bricks: [],
      missingCosts: [],
    };
  }
  const previous = cycles.find((c) => c.startDate < cycle.startDate) ?? null;
  const costsByTeam = new Map(teams.map((t) => [t.name, t]));

  const planSelect = {
    id: true,
    name: true,
    status: true,
    territory: true,
    ownerId: true,
    owner: {
      select: {
        firstName: true,
        lastName: true,
        team: true,
        manager: { select: { id: true, firstName: true, lastName: true } },
      },
    },
    targets: {
      select: {
        goalCall: true,
        goalEvtAtt: true,
        goalAemail: true,
        account: { select: { brickCode: true, brick: { select: { territory: true } } } },
      },
    },
  } as const;
  const [plans, previousPlans] = await Promise.all([
    rdb.plan.findMany({
      where: { AND: [scope, { cycleId: cycle.id }] },
      select: planSelect,
      orderBy: { name: "asc" },
    }),
    previous
      ? rdb.plan.findMany({ where: { AND: [scope, { cycleId: previous.id }] }, select: planSelect })
      : Promise.resolve([]),
  ]);

  const planCost = (p: (typeof plans)[number]) => {
    const team = costsByTeam.get(p.owner.team ?? "");
    const goals = {
      goalCall: sum(p.targets, (t) => t.goalCall),
      goalEvtAtt: sum(p.targets, (t) => t.goalEvtAtt),
      goalAemail: sum(p.targets, (t) => t.goalAemail),
    };
    return { goals, team, c: costOf(goals, team) };
  };

  const prevByOwner = new Map<string, number>();
  const prevByTerritory = new Map<string, number>();
  for (const p of previousPlans) {
    const { c } = planCost(p);
    if (!c) continue;
    prevByOwner.set(p.ownerId, c.cost);
    prevByTerritory.set(p.territory, c.cost);
  }

  const bricks = new Map<string, BrickCost>();
  const rows: PlanCost[] = plans.map((p) => {
    const { goals, team, c } = planCost(p);
    // Répartition par UGA : chaque cible porte le coût de ses propres objectifs.
    for (const t of p.targets) {
      const tc = costOf(t, team);
      const code = t.account.brickCode ?? "—";
      const b = bricks.get(code) ?? {
        brick: code,
        territory: t.account.brick?.territory ?? null,
        targets: 0,
        cost: 0,
      };
      b.targets++;
      b.cost += tc?.cost ?? 0;
      bricks.set(code, b);
    }
    const m = p.owner.manager;
    return {
      planId: p.id,
      name: p.name,
      status: p.status,
      owner: `${p.owner.firstName} ${p.owner.lastName}`,
      team: p.owner.team,
      manager: m ? { id: m.id, name: `${m.firstName} ${m.lastName}` } : null,
      targets: p.targets.length,
      calls: goals.goalCall,
      days: c?.days ?? null,
      cost: c?.cost ?? null,
      previousCost: prevByOwner.get(p.ownerId) ?? prevByTerritory.get(p.territory) ?? null,
    };
  });

  const group = (key: string, label: string, items: PlanCost[]): CostGroup => {
    const priced = items.filter((p) => p.cost !== null);
    const withPrev = priced.filter((p) => p.previousCost !== null);
    return {
      key,
      label,
      plans: items.length,
      targets: sum(items, (p) => p.targets),
      days: sum(priced, (p) => p.days ?? 0),
      cost: sum(priced, (p) => p.cost ?? 0),
      previousCost: withPrev.length ? sum(withPrev, (p) => p.previousCost ?? 0) : null,
    };
  };

  const byManager = new Map<string, { label: string; items: PlanCost[] }>();
  for (const p of rows) {
    const key = p.manager?.id ?? "";
    const g = byManager.get(key) ?? { label: p.manager?.name ?? "—", items: [] };
    g.items.push(p);
    byManager.set(key, g);
  }

  const previousTotal = previousPlans.length
    ? sum(previousPlans, (p) => planCost(p).c?.cost ?? 0)
    : null;
  const missing = new Set(
    rows.filter((p) => p.cost === null && p.targets > 0).map((p) => p.team ?? "—"),
  );

  return {
    cycles: cycles.map((c) => ({ code: c.code, label: c.label })),
    cycle: { code: cycle.code, label: cycle.label },
    previousCycle: previous?.code ?? null,
    total: { ...group("all", "", rows), previousCost: previousTotal || null },
    plans: rows.sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1)),
    managers: [...byManager.entries()]
      .map(([key, g]) => group(key, g.label, g.items))
      .sort((a, b) => b.cost - a.cost),
    bricks: [...bricks.values()].sort((a, b) => b.cost - a.cost),
    missingCosts: [...missing].sort(),
  };
}
