import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { STATUS_STYLE } from "@/components/plans-overview/overview";
import { getCostReport, type CostGroup } from "@/lib/plan-costs";

const BRICKS_SHOWN = 30;

const ACCENTS = [
  "from-amber-400 to-orange-500",
  "from-teal-400 to-emerald-500",
  "from-sky-500 to-indigo-500",
  "from-fuchsia-500 to-pink-500",
];

/**
 * Coûts des plans planifiés : budget du cycle et évolution, coût par médecin ciblé,
 * par DR, par délégué et par UGA. `base` = racine de l'espace (« /hq », « /team », « /manager »).
 */
export async function CostsView({ base, cycle }: { base: string; cycle?: string }) {
  const [r, t, format] = await Promise.all([
    getCostReport(cycle),
    getTranslations(),
    getFormatter(),
  ]);
  const eur = (v: number) =>
    format.number(v, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const n = (v: number, d = 0) => format.number(v, { maximumFractionDigits: d });
  const perTarget = (cost: number, targets: number) => (targets > 0 ? eur(cost / targets) : "—");

  function delta(cost: number | null, previous: number | null) {
    if (cost === null || !previous) return <span className="text-foreground/40">—</span>;
    const d = cost / previous - 1;
    const style =
      Math.abs(d) < 0.005
        ? "bg-foreground/5 text-foreground/60"
        : d > 0
          ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
          : "bg-green-500/15 text-green-800 dark:text-green-300";
    return (
      <span className={`rounded-full px-2 py-0.5 text-xs font-medium tabular-nums ${style}`}>
        {d > 0.005 ? "▲ " : d < -0.005 ? "▼ " : ""}
        {format.number(d, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" })}
      </span>
    );
  }

  const { total } = r;
  const maxCost = Math.max(1, ...r.plans.map((p) => p.cost ?? 0));

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href={base} className="text-sm text-foreground/60 hover:text-foreground">
          ← {t("Costs.back")}
        </Link>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{t("Costs.title")}</h1>
        <p className="mt-2 text-foreground/60">{t("Costs.intro")}</p>
      </div>

      {r.cycles.length > 0 && (
        <nav className="flex flex-wrap gap-2" aria-label={t("Costs.cycle")}>
          {r.cycles.map((c) => (
            <Link
              key={c.code}
              href={`${base}/costs?cycle=${encodeURIComponent(c.code)}`}
              aria-current={c.code === r.cycle?.code ? "page" : undefined}
              className="rounded-full border border-black/10 px-4 py-1.5 text-sm text-foreground/70 transition hover:text-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background dark:border-white/15"
            >
              {c.code}
              {c.label ? ` · ${c.label}` : ""}
            </Link>
          ))}
        </nav>
      )}

      {r.missingCosts.length > 0 && (
        <p
          role="status"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          {t("Costs.missing", { teams: r.missingCosts.join(", "), count: r.missingCosts.length })}
        </p>
      )}

      {!r.cycle ? (
        <p className="text-foreground/60">{t("Costs.empty")}</p>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              {
                label: t("Costs.tile.budget", { cycle: r.cycle.code }),
                value: eur(total.cost),
                sub: r.previousCycle ? (
                  <>
                    {delta(total.cost, total.previousCost)}{" "}
                    {t("Costs.vsCycle", { cycle: r.previousCycle })}
                    {total.previousCost ? ` (${eur(total.previousCost)})` : ""}
                  </>
                ) : (
                  t("Costs.noPrevious")
                ),
              },
              {
                label: t("Costs.tile.perTarget"),
                value: perTarget(total.cost, total.targets),
                sub: t("Costs.tile.targets", { count: total.targets }),
              },
              {
                label: t("Costs.tile.days"),
                value: n(total.days),
                sub: t("Costs.tile.plans", { count: total.plans }),
              },
              {
                label: t("Costs.tile.perRep"),
                value: total.plans ? eur(total.cost / total.plans) : "—",
                sub: t("Costs.tile.perRepHint"),
              },
            ].map((tile, i) => (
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

          {r.managers.length > 1 && (
            <GroupTable
              title={t("Costs.byManager")}
              firstCol={t("Costs.col.manager")}
              groups={r.managers}
              base={base}
              t={t}
              eur={eur}
              n={n}
              delta={delta}
            />
          )}

          <section className="flex flex-col gap-3">
            <h2 className="text-lg font-medium">{t("Costs.byRep")}</h2>
            <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-foreground/5 text-foreground/60">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("Costs.col.rep")}</th>
                    <th className="px-4 py-3 font-medium">{t("Costs.col.status")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("Costs.col.targets")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("Costs.col.calls")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("Costs.col.days")}</th>
                    <th className="w-56 px-4 py-3 font-medium">{t("Costs.col.budget")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("Costs.col.perTarget")}</th>
                    <th className="px-4 py-3 text-right font-medium">
                      {t("Costs.col.delta", { cycle: r.previousCycle ?? "—" })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {r.plans.map((p) => (
                    <tr key={p.planId} className="border-t border-black/5 dark:border-white/10">
                      <td className="px-4 py-3">
                        <Link href={`${base}/plans/${p.planId}`} className="hover:underline">
                          {p.owner}
                        </Link>
                        <div className="font-mono text-xs text-foreground/60">
                          {p.name}
                          {p.manager && base !== "/manager" ? ` · ${p.manager.name}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${STATUS_STYLE[p.status]}`}
                        >
                          {t(`Plan.status.${p.status}`)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.targets}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{p.calls}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {p.days === null ? "—" : n(p.days, 1)}
                      </td>
                      <td className="px-4 py-3">
                        {p.cost === null ? (
                          <span className="text-xs text-foreground/50">{t("Costs.notPriced")}</span>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-foreground/5">
                              <div
                                className="h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]"
                                style={{ width: `${(p.cost / maxCost) * 100}%` }}
                              />
                            </div>
                            <span className="w-20 text-right tabular-nums">{eur(p.cost)}</span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {p.cost === null ? "—" : perTarget(p.cost, p.targets)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {delta(p.cost, p.previousCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {r.plans.length === 0 && (
                <p className="px-4 py-10 text-center text-foreground/60">{t("Costs.empty")}</p>
              )}
            </div>
            <p className="text-xs text-foreground/50">{t("Costs.method")}</p>
          </section>

          {r.bricks.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-lg font-medium">{t("Costs.byBrick")}</h2>
              <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-foreground/5 text-foreground/60">
                    <tr>
                      <th className="px-4 py-3 font-medium">{t("Costs.col.brick")}</th>
                      <th className="px-4 py-3 font-medium">{t("Costs.col.territory")}</th>
                      <th className="px-4 py-3 text-right font-medium">{t("Costs.col.targets")}</th>
                      <th className="px-4 py-3 text-right font-medium">{t("Costs.col.budget")}</th>
                      <th className="px-4 py-3 text-right font-medium">{t("Costs.col.perTarget")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.bricks.slice(0, BRICKS_SHOWN).map((b) => (
                      <tr key={b.brick} className="border-t border-black/5 dark:border-white/10">
                        <td className="px-4 py-3 font-mono">{b.brick}</td>
                        <td className="px-4 py-3 text-foreground/70">{b.territory ?? "—"}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{b.targets}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-2 w-28 overflow-hidden rounded-full bg-foreground/5">
                              <div
                                className="h-full rounded-full bg-[#00b894] dark:bg-[#00a888]"
                                style={{ width: `${(b.cost / Math.max(1, r.bricks[0].cost)) * 100}%` }}
                              />
                            </div>
                            <span className="w-20 text-right tabular-nums">{eur(b.cost)}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {perTarget(b.cost, b.targets)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {r.bricks.length > BRICKS_SHOWN && (
                  <p className="px-4 py-2 text-xs text-foreground/50">
                    {t("Costs.moreBricks", { count: r.bricks.length - BRICKS_SHOWN })}
                  </p>
                )}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations>>;

function GroupTable({
  title,
  firstCol,
  groups,
  base,
  t,
  eur,
  n,
  delta,
}: {
  title: string;
  firstCol: string;
  groups: CostGroup[];
  base: string;
  t: T;
  eur: (v: number) => string;
  n: (v: number, d?: number) => string;
  delta: (cost: number | null, previous: number | null) => React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-medium">{title}</h2>
      <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-foreground/5 text-foreground/60">
            <tr>
              <th className="px-4 py-3 font-medium">{firstCol}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.plans")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.targets")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.days")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.budget")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.perTarget")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("Costs.col.deltaShort")}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key || "none"} className="border-t border-black/5 dark:border-white/10">
                <td className="px-4 py-3">
                  {g.key && base !== "/manager" ? (
                    <Link href={`${base}?manager=${g.key}`} className="hover:underline">
                      {g.label}
                    </Link>
                  ) : (
                    g.label
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{g.plans}</td>
                <td className="px-4 py-3 text-right tabular-nums">{g.targets}</td>
                <td className="px-4 py-3 text-right tabular-nums">{n(g.days)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{eur(g.cost)}</td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {g.targets ? eur(g.cost / g.targets) : "—"}
                </td>
                <td className="px-4 py-3 text-right">
                  {delta(g.cost, g.previousCost)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
