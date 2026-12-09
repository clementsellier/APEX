// Import des cibles d'un plan avec leurs objectifs calculés : une ligne par plan + PDS.
// Une cible déjà présente dans le plan est écrasée ou laissée telle quelle selon le choix de
// l'administrateur ; un doublon dans le fichier n'est pas intégré (la première ligne compte).

import { randomUUID } from "node:crypto";
import type { Column } from "./table";
import { INT, type ImportIssue, type Importer } from "./types";

const columns: Column[] = [
  {
    key: "plan",
    headers: ["NOM_PLAN", "CYCLE_PLAN_NAME", "PLAN_NAME", "PLAN"],
    required: true,
    help: "Nom du plan de cycle (doit exister pour le client).",
    example: "26C2-FRONCO-S105",
  },
  {
    key: "crmId",
    headers: ["ACCOUNT_ID_CRM", "CRM_ID", "ID_CRM", "PDS"],
    required: true,
    help: "Identifiant CRM du PDS ciblé (doit exister pour le client).",
    example: "CRM-A-1003",
  },
  {
    key: "call",
    headers: ["CALCULATED_GOAL_CALL", "GOAL_CALL_CALCULE", "VISITES_CALCULEES"],
    help: "Objectif de visites calculé (entier, facultatif).",
    example: "3",
  },
  {
    key: "evtAtt",
    headers: ["CALCULATED_GOAL_EVTATT", "GOAL_EVTATT_CALCULE", "EVENEMENTS_CALCULES"],
    help: "Objectif de participations à des événements calculé (entier, facultatif).",
    example: "1",
  },
  {
    key: "aemail",
    headers: [
      "CALCULATED_GOAL_EMAIL",
      "CALCULATED_GOAL_AEMAIL",
      "GOAL_EMAIL_CALCULE",
      "EMAILS_CALCULES",
    ],
    help: "Objectif d'e-mails approuvés calculé (entier, facultatif).",
    example: "1",
  },
];

export type TargetItem = {
  /** Cible déjà présente dans le plan : écrasée seulement si l'administrateur le confirme. */
  exists: boolean;
  planId: string;
  accountId: string;
  call: number | null;
  evtAtt: number | null;
  aemail: number | null;
};

/** Cibles écrites par requête. */
const BATCH = 500;
/** Un objectif calculé reste raisonnable : au-delà, c'est une erreur de saisie. */
const MAX_GOAL = 999;

export const targetsImporter: Importer<TargetItem> = {
  columns,
  confirmOverwrite: true,
  async analyze({ db, clientId }, rows) {
    const issues: ImportIssue[] = [];
    const [plans, accounts] = await Promise.all([
      db.plan.findMany({
        where: { clientId },
        select: { id: true, name: true, status: true, territory: true },
      }),
      db.account.findMany({
        where: { clientId, crmId: { in: rows.map((r) => r.values.crmId).filter(Boolean) } },
        select: { id: true, crmId: true, brick: { select: { territory: true } } },
      }),
    ]);
    const planByName = new Map(plans.map((p) => [p.name.toUpperCase(), p]));
    const accountByCrm = new Map(accounts.map((a) => [a.crmId!, a]));

    // Cibles déjà en base pour les plans concernés.
    const planIds = new Set<string>();
    for (const r of rows) {
      const p = planByName.get((r.values.plan ?? "").toUpperCase());
      if (p) planIds.add(p.id);
    }
    const existing = await db.target.findMany({
      where: { planId: { in: [...planIds] } },
      select: { planId: true, accountId: true },
    });
    const known = new Set(existing.map((t) => `${t.planId}|${t.accountId}`));

    const firstLine = new Map<string, number>();
    const items: TargetItem[] = [];

    for (const { line, values: v } of rows) {
      const err = (code: string, value?: string) =>
        issues.push({ line, severity: "error", code, value });
      if (!v.plan || !v.crmId) {
        err("missingField");
        continue;
      }
      const plan = planByName.get(v.plan.toUpperCase());
      if (!plan) {
        err("unknownPlan", v.plan);
        continue;
      }
      if (plan.status !== "IN_CREATION") {
        err("planLocked", plan.name);
        continue;
      }
      const account = accountByCrm.get(v.crmId);
      if (!account) {
        err("unknownAccount", v.crmId);
        continue;
      }
      const goals = [v.call, v.evtAtt, v.aemail].map((g) => g?.trim() ?? "");
      if (goals.some((g) => g && (!INT.test(g) || Number(g) > MAX_GOAL))) {
        err("invalidCalculatedGoal", goals.map((g) => g || "—").join(" / "));
        continue;
      }
      const key = `${plan.id}|${account.id}`;
      const first = firstLine.get(key);
      if (first !== undefined) {
        err("duplicateOf", String(first));
        continue;
      }
      firstLine.set(key, line);
      if (account.brick?.territory !== plan.territory) {
        issues.push({ line, severity: "warning", code: "outsidePlanTerritory", value: v.crmId });
      }
      const [call, evtAtt, aemail] = goals.map((g) => (g ? Number(g) : null));
      items.push({
        exists: known.has(key),
        planId: plan.id,
        accountId: account.id,
        call,
        evtAtt,
        aemail,
      });
    }

    const created = items.filter((t) => !t.exists).length;
    return {
      preview: {
        total: rows.length,
        created,
        updated: items.length - created,
        skipped: rows.length - items.length,
        issues: issues.sort((a, b) => a.line - b.line),
      },
      items,
    };
  },

  // Nouvelle cible : objectifs de départ = objectifs calculés (0 si vides), que le délégué ajuste.
  // Cible existante écrasée : seuls les objectifs calculés changent.
  async apply({ db, adminId, clientId, progress }, items) {
    for (let i = 0; i < items.length; i += BATCH) {
      progress?.(i, items.length);
      const batch = items.slice(i, i + BATCH);
      const col = (key: "call" | "evtAtt" | "aemail") => batch.map((t) => t[key]);
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO "Target"
            ("id", "planId", "accountId", "goalCall", "goalEvtAtt", "goalAemail",
             "calculatedGoalCall", "calculatedGoalEvtAtt", "calculatedGoalAemail",
             "createdById", "updatedById", "createdAt", "updatedAt")
          SELECT v.id, v."planId", v."accountId",
                 COALESCE(v.call, 0), COALESCE(v."evtAtt", 0), COALESCE(v.aemail, 0),
                 v.call, v."evtAtt", v.aemail, ${adminId}, ${adminId}, now(), now()
          FROM unnest(
            ${batch.map(() => randomUUID())}::text[], ${batch.map((t) => t.planId)}::text[],
            ${batch.map((t) => t.accountId)}::text[], ${col("call")}::int[],
            ${col("evtAtt")}::int[], ${col("aemail")}::int[]
          ) AS v(id, "planId", "accountId", call, "evtAtt", aemail)
          -- Garde-fou : le plan est toujours celui du client et toujours en création.
          WHERE EXISTS (SELECT 1 FROM "Plan" p WHERE p."id" = v."planId"
                        AND p."clientId" = ${clientId} AND p."status" = 'IN_CREATION')
          ON CONFLICT ("planId", "accountId") DO UPDATE SET
            "calculatedGoalCall" = EXCLUDED."calculatedGoalCall",
            "calculatedGoalEvtAtt" = EXCLUDED."calculatedGoalEvtAtt",
            "calculatedGoalAemail" = EXCLUDED."calculatedGoalAemail",
            "updatedById" = EXCLUDED."updatedById",
            "updatedAt" = now()`;
        await tx.plan.updateMany({
          where: { id: { in: [...new Set(batch.map((t) => t.planId))] }, clientId },
          data: { updatedById: adminId },
        });
      });
    }
    progress?.(items.length, items.length);
    return items.length;
  },
};
