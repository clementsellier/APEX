import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { db } from "@/lib/db";
import { KpisForm } from "./kpis-form";

// KPI de zone du client (table BrickKpi) : nom, unité, et KPI principal croisé avec l'activité.
export default function KpisPage() {
  return (
    <Suspense>
      <KpisContent />
    </Suspense>
  );
}

async function KpisContent() {
  const { clientId } = await requireClientAdmin();
  const [t, definitions, configured, stats] = await Promise.all([
    getTranslations("Admin.kpis"),
    db.kpiDefinition.findMany({ select: { key: true, label: true, unit: true }, orderBy: { key: "asc" } }),
    db.clientKpi.findMany({ where: { clientId } }),
    db.brickKpi.groupBy({
      by: ["kpiKey"],
      where: { clientId },
      _count: { _all: true },
      _min: { value: true },
      _max: { value: true },
    }),
  ]);
  const conf = new Map(configured.map((c) => [c.kpiKey, c]));
  const stat = new Map(stats.map((s) => [s.kpiKey, s]));
  const round = (v: number | null | undefined) =>
    v === null || v === undefined ? null : Math.round(v * 10) / 10;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-foreground/60">{t("intro")}</p>
      </div>
      <KpisForm
        main={configured.find((c) => c.main)?.kpiKey ?? ""}
        rows={definitions.map((d) => ({
          key: d.key,
          reference: d.label,
          label: conf.get(d.key)?.label ?? "",
          unit: (conf.has(d.key) ? conf.get(d.key)!.unit : d.unit) ?? "",
          bricks: stat.get(d.key)?._count._all ?? 0,
          min: round(stat.get(d.key)?._min.value),
          max: round(stat.get(d.key)?._max.value),
        }))}
      />
    </div>
  );
}
