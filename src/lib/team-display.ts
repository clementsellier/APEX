import "server-only";
import { cache } from "react";
import { getClientDb } from "@/lib/client-db";
import { getCurrentUser } from "@/lib/dal";
import type { TeamDisplay } from "@/components/qualif";

/**
 * Colonnes affichées à une équipe dans les tableaux de PDS (plan, ajout de cibles), selon la
 * configuration de l'équipe (Admin → Équipes) :
 * - `qualifs` : qualifications visibles, dans l'ordre et sous le libellé choisis ; null quand
 *   l'équipe n'est pas configurée (toutes les qualifications présentes sont alors affichées) ;
 * - `kpis` : KPI de la zone du PDS à afficher (aucun par défaut).
 */
export type { TeamDisplay };

export const DEFAULT_DISPLAY: TeamDisplay = { qualifs: null, kpis: [] };

export const getTeamDisplay = cache(async (team: string | null): Promise<TeamDisplay> => {
  if (!team) return DEFAULT_DISPLAY;
  const user = await getCurrentUser();
  if (!user.clientId) return DEFAULT_DISPLAY;
  const rdb = await getClientDb();
  const [qualifs, kpis] = await Promise.all([
    rdb.teamQualif.findMany({
      where: { clientId: user.clientId, team },
      select: { label: true, displayLabel: true, visible: true },
      orderBy: [{ position: "asc" }, { label: "asc" }],
    }),
    rdb.teamKpi.findMany({
      where: { clientId: user.clientId, team, visible: true },
      select: {
        kpiKey: true,
        label: true,
        kpi: {
          select: {
            label: true,
            unit: true,
            // Libellé et unité définis par l'administrateur du client (Admin → KPI).
            clients: { where: { clientId: user.clientId }, select: { label: true, unit: true } },
          },
        },
      },
      orderBy: [{ position: "asc" }, { kpiKey: "asc" }],
    }),
  ]);
  return {
    qualifs: qualifs.length
      ? qualifs
          .filter((q) => q.visible)
          .map((q) => ({ label: q.label, title: q.displayLabel || q.label }))
      : null,
    kpis: kpis.map((k) => {
      const own = k.kpi.clients[0];
      return {
        key: k.kpiKey,
        title: k.label || own?.label || k.kpi.label,
        unit: own ? own.unit : k.kpi.unit,
      };
    }),
  };
});

/**
 * Valeurs des KPI affichés, par zone (code de la zone → clé du KPI → valeur). Requête séparée
 * (et seulement pour les KPI affichés) plutôt qu'une relation imbriquée dans la lecture du plan.
 */
export async function getKpisByBrick(
  display: TeamDisplay,
  brickCodes: (string | null)[],
): Promise<Map<string, Record<string, number>>> {
  const byBrick = new Map<string, Record<string, number>>();
  const codes = [...new Set(brickCodes.filter((c): c is string => !!c))];
  if (!display.kpis.length || !codes.length) return byBrick;
  const user = await getCurrentUser();
  if (!user.clientId) return byBrick;
  const rdb = await getClientDb();
  const rows = await rdb.brickKpi.findMany({
    where: {
      clientId: user.clientId,
      brickCode: { in: codes },
      kpiKey: { in: display.kpis.map((k) => k.key) },
    },
    select: { brickCode: true, kpiKey: true, value: true },
  });
  for (const r of rows) {
    const values = byBrick.get(r.brickCode) ?? {};
    values[r.kpiKey] = r.value;
    byBrick.set(r.brickCode, values);
  }
  return byBrick;
}
