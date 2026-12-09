// Import des plans de cycle : une ligne par plan (territoire, nom, délégué, cycle, objectif
// théorique de visites). Les cibles s'importent à part (voir targets.ts).
// Un plan déjà présent (même nom, ou même délégué sur le même cycle) n'est écrasé qu'après
// confirmation de l'administrateur, et seulement s'il est encore « en création ».

import type { Column } from "./table";
import { INT, type ImportIssue, type Importer } from "./types";

const columns: Column[] = [
  {
    key: "territory",
    headers: ["TERRITOIRE", "TERRITORY", "SECTEUR"],
    required: true,
    help: "Secteur du plan (doit exister dans le découpage territorial du client).",
    example: "S105",
  },
  {
    key: "name",
    headers: ["NOM_PLAN", "CYCLE_PLAN_NAME", "CYCLE_NAME", "PLAN_NAME"],
    required: true,
    help: "Nom du plan, unique pour le client.",
    example: "26C2-FRONCO-S105",
  },
  {
    key: "owner",
    headers: ["OWNER_ID", "OWNER", "DELEGUE", "EMAIL_DELEGUE"],
    required: true,
    help: "Délégué propriétaire du plan : son e-mail ou son identifiant CRM.",
    example: "arnaud@apex.local",
  },
  {
    key: "cycle",
    headers: ["CYCLE", "CYCLE_PLAN", "CODE_CYCLE"],
    required: true,
    help: "Code du cycle (doit exister pour le client).",
    example: "26C2",
  },
  {
    key: "theoreticalCall",
    headers: [
      "NB_CALL_THEORIQUE",
      "CALL_OBJECTIF_THEORIQUE",
      "CALLOBJECTIFTHEORIQUE",
      "OBJECTIF_THEORIQUE",
    ],
    required: true,
    help: "Nombre théorique de visites du plan (entier).",
    example: "450",
  },
];

export type PlanItem = {
  /** Plan existant à écraser (après confirmation), sinon plan à créer. */
  exists: boolean;
  planId: string | null;
  name: string;
  territory: string;
  ownerId: string;
  cycleId: string;
  theoreticalGoalCall: number;
};

export const plansImporter: Importer<PlanItem> = {
  columns,
  confirmOverwrite: true,
  async analyze({ db, clientId }, rows) {
    const issues: ImportIssue[] = [];
    const owners = [...new Set(rows.map((r) => r.values.owner).filter(Boolean))];
    // Cycles, secteurs, délégués et plans : uniquement ceux du client de l'administrateur.
    const [cycles, territories, users, plans] = await Promise.all([
      db.cycle.findMany({ where: { clientId }, select: { id: true, code: true } }),
      db.brick.findMany({
        where: { clientId, territory: { not: null } },
        select: { territory: true },
        distinct: ["territory"],
      }),
      db.user.findMany({
        where: {
          clientId,
          OR: [{ email: { in: owners.map((o) => o.toLowerCase()) } }, { crmId: { in: owners } }],
        },
        select: { id: true, email: true, crmId: true, role: true, primaryTerritory: true },
      }),
      db.plan.findMany({
        where: { clientId },
        select: { id: true, name: true, ownerId: true, cycleId: true, status: true },
      }),
    ]);
    const cycleByCode = new Map(cycles.map((c) => [c.code.toUpperCase(), c.id]));
    const knownTerritories = new Set(territories.map((b) => b.territory!.toUpperCase()));
    const userByKey = new Map<string, (typeof users)[number]>();
    for (const u of users) {
      userByKey.set(u.email.toLowerCase(), u);
      if (u.crmId) userByKey.set(u.crmId, u);
    }
    const planByName = new Map(plans.map((p) => [p.name.toUpperCase(), p]));
    const planByOwner = new Map(plans.map((p) => [`${p.ownerId}|${p.cycleId}`, p]));

    // Première ligne de chaque nom et de chaque couple délégué + cycle, pour signaler les doublons.
    const lineOfName = new Map<string, number>();
    const lineOfOwner = new Map<string, number>();
    const items: PlanItem[] = [];

    for (const { line, values: v } of rows) {
      const err = (code: string, value?: string) =>
        issues.push({ line, severity: "error", code, value });
      const name = v.name ?? "";
      const territory = (v.territory ?? "").toUpperCase();
      if (!name || !territory || !v.owner || !v.cycle || !v.theoreticalCall) {
        err("missingField");
        continue;
      }
      const cycleId = cycleByCode.get(v.cycle.toUpperCase());
      if (!cycleId) {
        err("unknownCycle", v.cycle);
        continue;
      }
      if (!knownTerritories.has(territory)) {
        err("unknownTerritory", v.territory);
        continue;
      }
      const owner = userByKey.get(v.owner.toLowerCase()) ?? userByKey.get(v.owner);
      if (!owner || owner.role !== "FIELD_USER") {
        err("unknownOwner", v.owner);
        continue;
      }
      if (!INT.test(v.theoreticalCall)) {
        err("invalidNumber", v.theoreticalCall);
        continue;
      }

      const nameKey = name.toUpperCase();
      const ownerKey = `${owner.id}|${cycleId}`;
      const firstName = lineOfName.get(nameKey);
      const firstOwner = lineOfOwner.get(ownerKey);
      if (firstName !== undefined || firstOwner !== undefined) {
        err("duplicateOf", String(firstName ?? firstOwner));
        continue;
      }
      lineOfName.set(nameKey, line);
      lineOfOwner.set(ownerKey, line);

      // Plan déjà présent : par son nom, ou par son délégué sur ce cycle. Si les deux désignent
      // des plans différents, écraser l'un ferait un doublon avec l'autre : ligne refusée.
      const byName = planByName.get(nameKey);
      const byOwner = planByOwner.get(ownerKey);
      if (byName && byOwner && byName.id !== byOwner.id) {
        err("planConflict", `${name} · ${byOwner.name}`);
        continue;
      }
      const existing = byName ?? byOwner;
      if (existing && existing.status !== "IN_CREATION") {
        err("planLocked", existing.name);
        continue;
      }
      if (owner.primaryTerritory && owner.primaryTerritory.toUpperCase() !== territory) {
        issues.push({
          line,
          severity: "warning",
          code: "ownerOtherTerritory",
          value: `${v.owner} · ${owner.primaryTerritory}`,
        });
      }
      items.push({
        exists: !!existing,
        planId: existing?.id ?? null,
        name,
        territory,
        ownerId: owner.id,
        cycleId,
        theoreticalGoalCall: Number(v.theoreticalCall),
      });
    }

    const created = items.filter((p) => !p.exists).length;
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

  async apply({ db, adminId, clientId, progress }, items) {
    for (const [i, plan] of items.entries()) {
      progress?.(i, items.length);
      const data = {
        name: plan.name,
        territory: plan.territory,
        ownerId: plan.ownerId,
        cycleId: plan.cycleId,
        theoreticalGoalCall: plan.theoreticalGoalCall,
        updatedById: adminId,
      };
      if (plan.planId) {
        // Écrasement : seulement si le plan est toujours en création au moment d'écrire.
        await db.plan.updateMany({
          where: { id: plan.planId, clientId, status: "IN_CREATION" },
          data,
        });
      } else {
        await db.plan.create({
          data: {
            ...data,
            clientId,
            status: "IN_CREATION",
            createdById: adminId,
            events: {
              create: {
                actorId: adminId,
                action: "CREATED",
                comment: "Importé par l'administrateur",
              },
            },
          },
        });
      }
    }
    progress?.(items.length, items.length);
    return items.length;
  },
};
