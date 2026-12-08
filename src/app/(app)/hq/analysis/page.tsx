import { Suspense } from "react";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { ButterflyChart } from "@/components/uga-analysis/butterfly-chart";
import { PotentialMix } from "@/components/uga-analysis/potential-mix";
import { TerritoryChart } from "@/components/uga-analysis/territory-chart";
import { UgaTable } from "@/components/uga-analysis/uga-table";
import { requireRole } from "@/lib/dal";
import { getUgaAnalysis } from "@/lib/uga-analysis";

// Analyse du siège par UGA : visites N-1, calculées et planifiées face au potentiel des zones.
export default function HqAnalysisPage({ searchParams }: PageProps<"/hq/analysis">) {
  return (
    <Suspense>
      <AnalysisContent searchParams={searchParams} />
    </Suspense>
  );
}

const ACCENTS = [
  "from-teal-400 to-emerald-500",
  "from-sky-500 to-indigo-500",
  "from-orange-400 to-rose-500",
  "from-indigo-500 to-violet-500",
  "from-fuchsia-500 to-pink-500",
  "from-amber-400 to-orange-500",
];

async function AnalysisContent({
  searchParams,
}: {
  searchParams: PageProps<"/hq/analysis">["searchParams"];
}) {
  const [, params] = await Promise.all([requireRole("HQ_USER"), searchParams]);
  const cycle = Array.isArray(params.cycle) ? params.cycle[0] : params.cycle;
  const [a, t, format] = await Promise.all([getUgaAnalysis(cycle), getTranslations(), getFormatter()]);
  const pct = (v: number | null) =>
    v === null ? "—" : format.number(v, { style: "percent", maximumFractionDigits: 0 });
  const ratio = (x: number, y: number) => (y > 0 ? x / y : null);
  const { total } = a;

  const tiles = [
    {
      label: t("Analysis.tile.planned"),
      value: format.number(total.planned),
      sub: t("Analysis.tile.plannedSplit", { draft: total.plannedDraft, validated: total.plannedValidated }),
    },
    {
      label: t("Analysis.tile.vsN1", { cycle: a.previousCycle ?? "N-1" }),
      value:
        a.hasActivity && total.visitsN1
          ? format.number(total.planned / total.visitsN1 - 1, {
              style: "percent",
              maximumFractionDigits: 0,
              signDisplay: "exceptZero",
            })
          : "—",
      sub: a.hasActivity
        ? t("Analysis.tile.n1Visits", { count: total.visitsN1 ?? 0 })
        : t("Analysis.tile.noActivity"),
    },
    {
      label: t("Analysis.tile.vsCalculated"),
      value: a.hasCalculated && total.calculated ? pct(total.planned / total.calculated) : "—",
      sub: a.hasCalculated
        ? t("Analysis.tile.calculated", { count: total.calculated ?? 0 })
        : t("Analysis.tile.noCalculated"),
    },
    {
      label: t("Analysis.tile.hpCoverage", { best: a.potential.best ?? "—" }),
      value: pct(ratio(total.highPotentialTargeted, total.highPotential)),
      sub: t("Analysis.tile.hpCoverageSub", {
        targeted: total.highPotentialTargeted,
        total: total.highPotential,
      }),
    },
    {
      label: t("Analysis.tile.hpShare"),
      value: pct(ratio(total.plannedHighPotential, total.planned)),
      sub: t("Analysis.tile.perHp", {
        value: format.number(ratio(total.planned, total.highPotential) ?? 0, { maximumFractionDigits: 1 }),
      }),
    },
    {
      label: t("Analysis.tile.coverage"),
      value: pct(ratio(total.targeted, total.doctors)),
      sub: t("Analysis.tile.coverageSub", { targeted: total.targeted, total: total.doctors }),
    },
  ];

  const card = "rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10";

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/hq" className="text-sm text-foreground/60 hover:text-foreground">
          ← {t("Costs.back")}
        </Link>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{t("Analysis.title")}</h1>
        <p className="mt-2 text-foreground/60">{t("Analysis.intro")}</p>
      </div>

      {a.cycles.length > 0 && (
        <nav className="flex flex-wrap gap-2" aria-label={t("Costs.cycle")}>
          {a.cycles.map((c) => (
            <Link
              key={c.code}
              href={`/hq/analysis?cycle=${encodeURIComponent(c.code)}`}
              aria-current={c.code === a.cycle?.code ? "page" : undefined}
              className="rounded-full border border-black/10 px-4 py-1.5 text-sm text-foreground/70 transition hover:text-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background dark:border-white/15"
            >
              {c.code}
              {c.label ? ` · ${c.label}` : ""}
            </Link>
          ))}
        </nav>
      )}

      {!a.cycle ? (
        <p className="text-foreground/60">{t("Costs.empty")}</p>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {tiles.map((tile, i) => (
              <div
                key={tile.label}
                className="relative overflow-hidden rounded-xl border bg-surface border-black/10 p-4 dark:border-white/10"
              >
                <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${ACCENTS[i]}`} />
                <div className="text-sm text-foreground/60">{tile.label}</div>
                <div className="mt-1 text-3xl font-semibold tabular-nums">{tile.value}</div>
                <div className="mt-1 text-xs text-foreground/60">{tile.sub}</div>
              </div>
            ))}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className={card}>
              <h2 className="text-lg font-medium">{t("Analysis.territories.title")}</h2>
              <p className="mt-1 mb-4 text-sm text-foreground/60">{t("Analysis.territories.intro")}</p>
              <TerritoryChart rows={a.territories} previousCycle={a.previousCycle} />
            </section>
            <section className={card}>
              <h2 className="text-lg font-medium">
                {t("Analysis.mix.title", { label: a.potential.label ?? "—" })}
              </h2>
              <p className="mt-1 mb-4 text-sm text-foreground/60">{t("Analysis.mix.intro")}</p>
              <PotentialMix
                classes={a.potential.classes}
                doctors={total.doctors}
                planned={total.planned}
                label={a.potential.label}
              />
            </section>
          </div>

          <section className={card}>
            <h2 className="text-lg font-medium">{t("Analysis.butterfly.title")}</h2>
            <p className="mt-1 mb-4 text-sm text-foreground/60">
              {a.mainKpi
                ? t("Analysis.butterfly.introKpi", { kpi: a.mainKpi.label })
                : t("Analysis.butterfly.intro", { best: a.potential.best ?? "—" })}
            </p>
            <ButterflyChart
              rows={a.rows.map((r) => ({
                ...r,
                left: a.mainKpi ? r.kpi : r.highPotential,
              }))}
              leftLabel={
                a.mainKpi
                  ? a.mainKpi.label
                  : t("Analysis.butterfly.left", { best: a.potential.best ?? "—" })
              }
              unit={a.mainKpi?.unit ?? null}
              best={a.potential.best}
            />
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-medium">{t("Analysis.table.title")}</h2>
            <UgaTable
              rows={a.rows}
              hasActivity={a.hasActivity}
              hasCalculated={a.hasCalculated}
              kpiLabel={a.mainKpi?.label ?? null}
            />
          </section>
        </>
      )}
    </div>
  );
}
