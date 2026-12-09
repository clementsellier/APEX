import "server-only";
import { notFound } from "next/navigation";
import { getClientDb } from "@/lib/client-db";
import { requireRole } from "@/lib/dal";
import { planScopeFor } from "@/lib/plan-access";
import { potentialScore } from "@/lib/plan-stats";
import type { PlanStatus } from "@/generated/prisma/enums";

// Analyse du siège par UGA, pour un cycle : visites réalisées au cycle précédent (si l'activité
// est en base), visites calculées par l'algorithme, visites planifiées par les délégués
// (en préparation / validées), face au potentiel médical de chaque zone.

const DAY = 24 * 60 * 60 * 1000;
const DRAFT: PlanStatus[] = ["IN_CREATION", "IN_VALIDATION"];

export type UgaRow = {
  brick: string;
  territory: string | null;
  /** L'UGA est dans un secteur qui a un plan sur le cycle : seules celles-ci servent aux indices. */
  inPlan: boolean;
  /** Médecins (PDS de type HCP) rattachés à l'UGA. */
  doctors: number;
  /** Dont médecins de la meilleure valeur de potentiel. */
  highPotential: number;
  targeted: number;
  highPotentialTargeted: number;
  /** Visites réalisées au cycle précédent (null : aucune activité en base). */
  visitsN1: number | null;
  /** Visites proposées par l'algorithme (null : pas de calcul). */
  calculated: number | null;
  plannedDraft: number;
  plannedValidated: number;
  planned: number;
  /** Visites planifiées sur les médecins à fort potentiel. */
  plannedHighPotential: number;
  /** Valeur du KPI principal de l'UGA (null : pas de valeur ou pas de KPI principal). */
  kpi: number | null;
};

export type Totals = Omit<UgaRow, "brick" | "territory" | "inPlan">;
export type TerritoryRow = Totals & { territory: string };

export type PotentialClass = { value: string; doctors: number; targeted: number; planned: number };

export type UgaAnalysis = {
  cycles: { code: string; label: string | null }[];
  cycle: { code: string; label: string | null } | null;
  previousCycle: string | null;
  potential: { label: string | null; best: string | null; classes: PotentialClass[] };
  /** KPI principal choisi par l'administrateur (Admin → KPI), croisé avec les visites. */
  mainKpi: { key: string; label: string; unit: string | null } | null;
  rows: UgaRow[];
  territories: TerritoryRow[];
  total: Totals;
  hasActivity: boolean;
  hasCalculated: boolean;
};

const ZERO = (): Totals => ({
  doctors: 0,
  highPotential: 0,
  targeted: 0,
  highPotentialTargeted: 0,
  visitsN1: null,
  calculated: null,
  plannedDraft: 0,
  plannedValidated: 0,
  planned: 0,
  plannedHighPotential: 0,
  kpi: null,
});

const addNullable = (a: number | null, b: number | null) =>
  a === null && b === null ? null : (a ?? 0) + (b ?? 0);

function accumulate(into: Totals, r: Totals) {
  into.doctors += r.doctors;
  into.highPotential += r.highPotential;
  into.targeted += r.targeted;
  into.highPotentialTargeted += r.highPotentialTargeted;
  into.visitsN1 = addNullable(into.visitsN1, r.visitsN1);
  into.calculated = addNullable(into.calculated, r.calculated);
  into.plannedDraft += r.plannedDraft;
  into.plannedValidated += r.plannedValidated;
  into.planned += r.planned;
  into.plannedHighPotential += r.plannedHighPotential;
  into.kpi = addNullable(into.kpi, r.kpi);
}

/** Analyse par UGA des plans d'un cycle, pour le siège (tout le client). */
export async function getUgaAnalysis(cycleCode?: string): Promise<UgaAnalysis> {
  const user = await requireRole("HQ_USER");
  const scope = planScopeFor(user);
  if (!scope || !user.clientId) notFound();
  const clientId = user.clientId;
  const rdb = await getClientDb();

  const cycles = await rdb.cycle.findMany({
    where: { plans: { some: scope } },
    select: { id: true, code: true, label: true, startDate: true, endDate: true },
    orderBy: { startDate: "desc" },
  });
  const cycle = cycles.find((c) => c.code === cycleCode) ?? cycles[0];
  const empty: UgaAnalysis = {
    cycles: cycles.map((c) => ({ code: c.code, label: c.label })),
    cycle: null,
    previousCycle: null,
    potential: { label: null, best: null, classes: [] },
    mainKpi: null,
    rows: [],
    territories: [],
    total: ZERO(),
    hasActivity: false,
    hasCalculated: false,
  };
  if (!cycle) return empty;
  // Cycle précédent : le dernier qui se termine avant le début de celui-ci.
  const previous = cycles.find((c) => c.endDate < cycle.startDate) ?? null;

  // Qualification de potentiel : la plus répandue chez les PDS du client (ex. « Potentiel »).
  const labels = await rdb.accountQualif.groupBy({
    by: ["label"],
    where: { account: { clientId } },
    _count: { _all: true },
    orderBy: { _count: { label: "desc" } },
    take: 1,
  });
  const potentialLabel = labels[0]?.label ?? null;

  const main = await rdb.clientKpi.findFirst({
    where: { clientId, main: true },
    select: { kpiKey: true, label: true, unit: true, kpi: { select: { label: true, unit: true } } },
  });
  const mainKpi = main
    ? { key: main.kpiKey, label: main.label || main.kpi.label, unit: main.unit }
    : null;

  const [bricks, doctors, qualifs, targets, activities, kpiValues] = await Promise.all([
    rdb.brick.findMany({ where: { clientId }, select: { code: true, territory: true } }),
    rdb.account.groupBy({
      by: ["brickCode"],
      where: { clientId, type: "HCP" },
      _count: { _all: true },
    }),
    potentialLabel
      ? rdb.accountQualif.findMany({
          where: { label: potentialLabel, account: { clientId, type: "HCP" } },
          select: { accountId: true, value: true, account: { select: { brickCode: true } } },
        })
      : Promise.resolve([]),
    rdb.target.findMany({
      where: { plan: { AND: [scope, { cycleId: cycle.id }] } },
      select: {
        accountId: true,
        goalCall: true,
        calculatedGoalCall: true,
        account: { select: { brickCode: true } },
        plan: { select: { status: true, territory: true } },
      },
    }),
    previous
      ? rdb.activity.findMany({
          where: {
            type: "CALL",
            account: { clientId },
            date: { gte: previous.startDate, lt: new Date(previous.endDate.getTime() + DAY) },
          },
          select: { account: { select: { brickCode: true } } },
        })
      : Promise.resolve([]),
    mainKpi
      ? rdb.brickKpi.findMany({
          where: { clientId, kpiKey: mainKpi.key },
          select: { brickCode: true, value: true },
        })
      : Promise.resolve([]),
  ]);

  // Valeur de potentiel par médecin (une qualification par équipe : on garde la meilleure).
  const valueOf = new Map<string, string>();
  for (const q of qualifs) {
    const cur = valueOf.get(q.accountId);
    if (!cur || potentialScore(q.value) > potentialScore(cur)) valueOf.set(q.accountId, q.value);
  }
  const values = [...new Set(valueOf.values())].sort(
    (a, b) => potentialScore(b) - potentialScore(a) || a.localeCompare(b, undefined, { numeric: true }),
  );
  const best = values[0] ?? null;

  const territoryOf = new Map(bricks.map((b) => [b.code, b.territory]));
  const rows = new Map<string, UgaRow>();
  const row = (code: string | null) => {
    const key = code ?? "—";
    let r = rows.get(key);
    if (!r) {
      r = {
        brick: key,
        territory: code ? (territoryOf.get(code) ?? null) : null,
        inPlan: false,
        ...ZERO(),
      };
      rows.set(key, r);
    }
    return r;
  };

  for (const d of doctors) row(d.brickCode).doctors += d._count._all;
  for (const k of kpiValues) row(k.brickCode).kpi = k.value;
  const classes = new Map<string, PotentialClass>(
    values.map((v) => [v, { value: v, doctors: 0, targeted: 0, planned: 0 }]),
  );
  const brickOfQualified = new Map(qualifs.map((q) => [q.accountId, q.account.brickCode]));
  for (const [accountId, value] of valueOf) {
    classes.get(value)!.doctors++;
    if (value === best) row(brickOfQualified.get(accountId) ?? null).highPotential++;
  }

  // Un médecin ciblé par deux plans du cycle ne compte qu'une fois comme cible.
  const seen = new Set<string>();
  let hasCalculated = false;
  for (const t of targets) {
    const r = row(t.account.brickCode);
    const value = valueOf.get(t.accountId);
    if (!seen.has(t.accountId)) {
      seen.add(t.accountId);
      r.targeted++;
      if (value === best && best) r.highPotentialTargeted++;
      if (value) classes.get(value)!.targeted++;
    }
    if (DRAFT.includes(t.plan.status)) r.plannedDraft += t.goalCall;
    else r.plannedValidated += t.goalCall;
    r.planned += t.goalCall;
    if (value === best && best) r.plannedHighPotential += t.goalCall;
    if (value) classes.get(value)!.planned += t.goalCall;
    if (t.calculatedGoalCall !== null) {
      hasCalculated = true;
      r.calculated = (r.calculated ?? 0) + t.calculatedGoalCall;
    }
  }

  const plannedTerritories = new Set(targets.map((t) => t.plan.territory));
  for (const r of rows.values()) r.inPlan = r.territory !== null && plannedTerritories.has(r.territory);

  const hasActivity = activities.length > 0;
  if (hasActivity) {
    for (const r of rows.values()) r.visitsN1 = 0;
    for (const a of activities) {
      const r = row(a.account.brickCode);
      r.visitsN1 = (r.visitsN1 ?? 0) + 1;
    }
  }

  // Seules les UGA avec des médecins ou une activité comptent.
  const list = [...rows.values()]
    .filter((r) => r.doctors > 0 || r.planned > 0 || (r.visitsN1 ?? 0) > 0 || r.kpi !== null)
    .sort((a, b) => b.planned - a.planned || a.brick.localeCompare(b.brick));

  const total = ZERO();
  const byTerritory = new Map<string, TerritoryRow>();
  for (const r of list) {
    accumulate(total, r);
    const key = r.territory ?? "—";
    const tr = byTerritory.get(key) ?? { territory: key, ...ZERO() };
    accumulate(tr, r);
    byTerritory.set(key, tr);
  }

  return {
    ...empty,
    cycle: { code: cycle.code, label: cycle.label },
    previousCycle: previous?.code ?? null,
    potential: { label: potentialLabel, best, classes: [...classes.values()] },
    mainKpi,
    rows: list,
    territories: [...byTerritory.values()]
      // Secteurs sans aucune visite (ni planifiée, ni réalisée, ni calculée) : rien à comparer.
      .filter((t) => t.planned > 0 || (t.visitsN1 ?? 0) > 0 || (t.calculated ?? 0) > 0)
      .sort((a, b) => a.territory.localeCompare(b.territory, undefined, { numeric: true })),
    total,
    hasActivity,
    hasCalculated,
  };
}
