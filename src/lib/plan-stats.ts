import "server-only";
import { notFound } from "next/navigation";
import { getClientDb } from "@/lib/client-db";
import { getCurrentUser } from "@/lib/dal";
import { planScopeFor } from "@/lib/plan-access";
import type { ActivityType, PlanStatus } from "@/generated/prisma/enums";

// Analyse d'un plan (maquette slide 16) : par brick, activité prévue par le plan,
// performance du marché, et activité réellement réalisée sur une période de référence.

/** KPI de brick utilisés pour la performance (libellés dans KpiDefinition). */
const MARKET_KPI = "kpi1"; // ventes : sert à calculer le poids de chaque brick dans le secteur
const EVOLUTION_KPI = "kpi3"; // évolution des ventes vs N-1, en % → indice base 100

/** Poids de chaque canal dans le nombre d'interactions (à ajuster si besoin). */
const INTERACTION_WEIGHTS = { call: 1, evtAtt: 1, aemail: 1 };

export type Activity = { call: number; evtAtt: number; aemail: number };

export type BrickStats = {
  brick: string;
  plan: Activity & {
    interactions: number;
    targets: number;
    perTarget: number | null;
    share: number;
  };
  /** Poids de la brick dans les ventes du secteur (%), et indice d'évolution (base 100). */
  market: { share: number | null; evolution: number | null };
  actual: Activity & { interactions: number; accounts: number; perAccount: number | null };
};

/** Une valeur de la qualification principale du secteur (ex. Potentiel = P1). */
export type SegmentValue = {
  value: string;
  color: string | null;
  /** PDS du secteur ayant cette valeur. */
  total: number;
  /** Dont ciblés par le plan. */
  targeted: number;
  /** Visites prévues sur ces cibles. */
  calls: number;
};

/** PDS à fort potentiel du secteur qui ne sont pas dans le plan. */
export type Opportunity = {
  id: string;
  name: string;
  specialty: string | null;
  brick: string | null;
  value: string;
  color: string | null;
  /** Visites réalisées sur la période de référence. */
  lastCalls: number;
  lng: number | null;
  lat: number | null;
};

export type PlanStats = {
  plan: { id: string; name: string; status: PlanStatus; owner: string; territory: string };
  /** Période à laquelle le plan est comparé. */
  reference: { kind: "previous" | "current"; cycle: string } | null;
  bricks: BrickStats[];
  total: Omit<BrickStats, "brick" | "market"> & { market: { share: number | null } };
  /** 100 = répartition de l'activité du plan identique au poids marché des bricks. */
  alignment: number | null;
  /** Couverture du secteur selon la qualification la plus répandue (ex. « Potentiel »). */
  segments: { label: string | null; values: SegmentValue[] };
  /** Médecins de la meilleure valeur de potentiel non ciblés, les plus actifs d'abord. */
  opportunities: Opportunity[];
};

function interactions(a: Activity) {
  return (
    a.call * INTERACTION_WEIGHTS.call +
    a.evtAtt * INTERACTION_WEIGHTS.evtAtt +
    a.aemail * INTERACTION_WEIGHTS.aemail
  );
}

const ACTIVITY_KEY: Record<ActivityType, keyof Activity> = {
  CALL: "call",
  EVT_ATT: "evtAtt",
  AEMAIL: "aemail",
};

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);

/**
 * Statistiques d'un plan, accessibles selon la hiérarchie (voir planScopeFor).
 * Référence : le cycle précédent pour un plan en préparation ; le cycle du plan lui-même
 * (réalisé à date) pour un plan en cours ou terminé.
 */
export async function getPlanStats(planId: string): Promise<PlanStats> {
  const user = await getCurrentUser();
  const scope = planScopeFor(user);
  if (!scope) notFound();
  const rdb = await getClientDb();

  const plan = await rdb.plan.findFirst({
    where: { AND: [{ id: planId }, scope] },
    select: {
      id: true,
      name: true,
      status: true,
      territory: true,
      owner: { select: { firstName: true, lastName: true, team: true } },
      cycle: { select: { code: true, startDate: true, endDate: true } },
      targets: {
        select: {
          goalCall: true,
          goalEvtAtt: true,
          goalAemail: true,
          account: { select: { id: true, brickCode: true } },
        },
      },
    },
  });
  if (!plan) notFound();

  const inProgress = plan.status === "ACTIVE" || plan.status === "COMPLETED";
  const referenceCycle = inProgress
    ? plan.cycle
    : await rdb.cycle.findFirst({
        where: { clientId: user.clientId!, endDate: { lt: plan.cycle.startDate } },
        orderBy: { endDate: "desc" },
        select: { code: true, startDate: true, endDate: true },
      });

  const [bricks, activities, accountsInTerritory] = await Promise.all([
    rdb.brick.findMany({
      where: { clientId: user.clientId!, territory: plan.territory },
      select: {
        code: true,
        kpis: {
          where: { kpiKey: { in: [MARKET_KPI, EVOLUTION_KPI] } },
          select: { kpiKey: true, value: true },
        },
      },
    }),
    referenceCycle
      ? rdb.activity.findMany({
          where: {
            account: { clientId: user.clientId!, brick: { territory: plan.territory } },
            date: {
              gte: referenceCycle.startDate,
              lt: new Date(referenceCycle.endDate.getTime() + 86_400_000),
            },
          },
          select: { type: true, accountId: true, account: { select: { brickCode: true } } },
        })
      : Promise.resolve([]),
    rdb.account.findMany({
      where: { clientId: user.clientId!, brick: { territory: plan.territory } },
      select: {
        id: true,
        name: true,
        specialty: true,
        brickCode: true,
        qualifs: {
          where: plan.owner.team ? { team: plan.owner.team } : undefined,
          select: { label: true, value: true, color: true },
        },
        addresses: {
          where: { isPrimary: true },
          select: { latitude: true, longitude: true },
          take: 1,
        },
      },
    }),
  ]);

  // ─── Agrégation par brick ───
  type Acc = { plan: Activity & { targets: number }; actual: Activity; accounts: Set<string> };
  const byBrick = new Map<string, Acc>();
  const get = (code: string | null) => {
    const key = code ?? "—";
    let acc = byBrick.get(key);
    if (!acc) {
      acc = {
        plan: { call: 0, evtAtt: 0, aemail: 0, targets: 0 },
        actual: { call: 0, evtAtt: 0, aemail: 0 },
        accounts: new Set(),
      };
      byBrick.set(key, acc);
    }
    return acc;
  };
  for (const b of bricks) get(b.code);
  for (const t of plan.targets) {
    const acc = get(t.account.brickCode);
    acc.plan.call += t.goalCall;
    acc.plan.evtAtt += t.goalEvtAtt;
    acc.plan.aemail += t.goalAemail;
    acc.plan.targets += 1;
  }
  for (const a of activities) {
    const acc = get(a.account.brickCode);
    acc.actual[ACTIVITY_KEY[a.type]] += 1;
    acc.accounts.add(a.accountId);
  }

  const kpi = new Map(bricks.map((b) => [b.code, new Map(b.kpis.map((k) => [k.kpiKey, k.value]))]));
  const marketTotal = bricks.reduce((sum, b) => sum + (kpi.get(b.code)?.get(MARKET_KPI) ?? 0), 0);
  const planTotal = [...byBrick.values()].reduce((sum, acc) => sum + interactions(acc.plan), 0);

  const allRows: BrickStats[] = [...byBrick.entries()].map(([brick, acc]) => {
    const planInteractions = interactions(acc.plan);
    const actualInteractions = interactions(acc.actual);
    const sales = kpi.get(brick)?.get(MARKET_KPI);
    const evolution = kpi.get(brick)?.get(EVOLUTION_KPI);
    return {
      brick,
      plan: {
        ...pick(acc.plan),
        interactions: planInteractions,
        targets: acc.plan.targets,
        perTarget: ratio(planInteractions, acc.plan.targets),
        share: planTotal > 0 ? (planInteractions / planTotal) * 100 : 0,
      },
      market: {
        share: sales !== undefined && marketTotal > 0 ? (sales / marketTotal) * 100 : null,
        evolution: evolution !== undefined ? 100 + evolution : null,
      },
      actual: {
        ...acc.actual,
        interactions: actualInteractions,
        accounts: acc.accounts.size,
        perAccount: ratio(actualInteractions, acc.accounts.size),
      },
    };
  });
  // Seulement les UGA qui ont quelque chose à montrer (activité prévue ou réalisée, données
  // marché) : un secteur peut compter des dizaines d'UGA sans aucune donnée.
  const rows = allRows.filter(
    (r) =>
      r.plan.interactions > 0 ||
      r.plan.targets > 0 ||
      r.market.share !== null ||
      r.actual.interactions > 0,
  );
  // Bricks les plus lourdes du marché d'abord, comme sur la maquette.
  rows.sort(
    (a, b) =>
      (b.market.share ?? -1) - (a.market.share ?? -1) || b.plan.interactions - a.plan.interactions,
  );

  const sum = (f: (r: BrickStats) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totalPlan = {
    call: sum((r) => r.plan.call),
    evtAtt: sum((r) => r.plan.evtAtt),
    aemail: sum((r) => r.plan.aemail),
  };
  const totalActual = {
    call: sum((r) => r.actual.call),
    evtAtt: sum((r) => r.actual.evtAtt),
    aemail: sum((r) => r.actual.aemail),
  };
  const targets = sum((r) => r.plan.targets);
  const accounts = new Set(activities.map((a) => a.accountId)).size;

  const withMarket = rows.filter((r) => r.market.share !== null);
  const alignment =
    planTotal > 0 && withMarket.length > 0
      ? Math.max(
          0,
          100 - withMarket.reduce((s, r) => s + Math.abs(r.plan.share - r.market.share!), 0) / 2,
        )
      : null;

  // ─── Couverture par potentiel et opportunités ───
  const labelCount = new Map<string, number>();
  for (const a of accountsInTerritory)
    for (const q of a.qualifs) labelCount.set(q.label, (labelCount.get(q.label) ?? 0) + 1);
  const segmentLabel = [...labelCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const callsByAccount = new Map<string, number>();
  for (const t of plan.targets) callsByAccount.set(t.account.id, t.goalCall);
  const lastCalls = new Map<string, number>();
  for (const a of activities) {
    if (a.type === "CALL") lastCalls.set(a.accountId, (lastCalls.get(a.accountId) ?? 0) + 1);
  }

  const segmentMap = new Map<string, SegmentValue>();
  const tagged: {
    account: (typeof accountsInTerritory)[number];
    value: string;
    color: string | null;
  }[] = [];
  if (segmentLabel) {
    for (const a of accountsInTerritory) {
      const q = a.qualifs.find((x) => x.label === segmentLabel);
      if (!q) continue;
      tagged.push({ account: a, value: q.value, color: q.color });
      const seg = segmentMap.get(q.value) ?? {
        value: q.value,
        color: q.color,
        total: 0,
        targeted: 0,
        calls: 0,
      };
      seg.total += 1;
      if (callsByAccount.has(a.id)) {
        seg.targeted += 1;
        seg.calls += callsByAccount.get(a.id)!;
      }
      segmentMap.set(q.value, seg);
    }
  }
  // Le meilleur potentiel en premier : « HTA++ » > « HTA+ » > « HTA- », puis « P1 » avant « P2 ».
  const segmentValues = [...segmentMap.values()].sort(
    (a, b) =>
      potentialScore(b.value) - potentialScore(a.value) ||
      a.value.localeCompare(b.value, undefined, { numeric: true }),
  );
  const top = segmentValues[0]?.value;
  const opportunities: Opportunity[] = tagged
    .filter((t) => t.value === top && !callsByAccount.has(t.account.id))
    .map((t) => ({
      id: t.account.id,
      name: t.account.name,
      specialty: t.account.specialty,
      brick: t.account.brickCode,
      value: t.value,
      color: t.color,
      lastCalls: lastCalls.get(t.account.id) ?? 0,
      lng: t.account.addresses[0]?.longitude ?? null,
      lat: t.account.addresses[0]?.latitude ?? null,
    }))
    .sort((a, b) => b.lastCalls - a.lastCalls || a.name.localeCompare(b.name));

  return {
    segments: { label: segmentLabel, values: segmentValues },
    opportunities,
    plan: {
      id: plan.id,
      name: plan.name,
      status: plan.status,
      owner: `${plan.owner.firstName} ${plan.owner.lastName}`,
      territory: plan.territory,
    },
    reference: referenceCycle
      ? { kind: inProgress ? "current" : "previous", cycle: referenceCycle.code }
      : null,
    bricks: rows,
    total: {
      plan: {
        ...totalPlan,
        interactions: planTotal,
        targets,
        perTarget: ratio(planTotal, targets),
        share: 100,
      },
      market: { share: marketTotal > 0 ? 100 : null },
      actual: {
        ...totalActual,
        interactions: interactions(totalActual),
        accounts,
        perAccount: ratio(interactions(totalActual), accounts),
      },
    },
    alignment,
  };
}

function pick({ call, evtAtt, aemail }: Activity): Activity {
  return { call, evtAtt, aemail };
}

/** Rang d'une valeur de qualification : chaque « + » ajoute un cran, chaque « - » en retire un. */
/** Score d'une valeur de potentiel : « HTA++ » > « HTA+ » > « HTA- ». */
export function potentialScore(value: string) {
  return (value.match(/\+/g)?.length ?? 0) - (value.match(/-/g)?.length ?? 0);
}
