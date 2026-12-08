"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

export type ButterflyRow = {
  brick: string;
  territory: string | null;
  /** Mesure de gauche : KPI principal de l'UGA, ou médecins à fort potentiel à défaut. */
  left: number | null;
  planned: number;
  doctors: number;
  highPotential: number;
  highPotentialTargeted: number;
  /** Dans un secteur planifié sur le cycle : seules ces UGA servent de base à l'indice. */
  inPlan: boolean;
};

// Palette catégorielle validée (slots 1 et 2), clair / sombre.
const POTENTIAL = "bg-[#2a78d6] dark:bg-[#3987e5]";
const VISITS = "bg-[#eb6834] dark:bg-[#d95926]";
const SHOWN = 25;

type SortKey = "potential" | "visits" | "index";

/** Part des visites ÷ part du KPI × 100 (null si le KPI de l'UGA est nul ou absent). */
function indexOf(r: ButterflyRow, totalLeft: number, totalPlanned: number) {
  return r.inPlan && r.left && r.left > 0 && totalLeft > 0 && totalPlanned > 0
    ? (r.planned / totalPlanned / (r.left / totalLeft)) * 100
    : null;
}

/**
 * Diagramme en papillon par UGA : à gauche le KPI principal (ou les médecins à fort potentiel),
 * à droite les visites planifiées, de part et d'autre de l'axe central qui porte le nom de l'UGA.
 * Chaque côté a sa propre échelle (deux mesures différentes) : on compare des formes, pas des longueurs.
 * Indice = part des visites ÷ part du KPI × 100 : 100 = visites proportionnelles au KPI.
 */
export function ButterflyChart({
  rows,
  leftLabel,
  unit,
  best,
}: {
  rows: ButterflyRow[];
  leftLabel: string;
  unit: string | null;
  best: string | null;
}) {
  const t = useTranslations("Analysis.butterfly");
  const format = useFormatter();
  const [sort, setSort] = useState<SortKey>("potential");
  const [desc, setDesc] = useState(true);
  const [all, setAll] = useState(false);
  const [hover, setHover] = useState<string | null>(null);

  const kept = rows.filter((r) => (r.left ?? 0) > 0 || r.planned > 0);
  const base = kept.filter((r) => r.inPlan);
  const totalLeft = base.reduce((s, r) => s + Math.max(0, r.left ?? 0), 0);
  const totalPlanned = base.reduce((s, r) => s + r.planned, 0);
  const index = (r: ButterflyRow) => indexOf(r, totalLeft, totalPlanned);
  // Sans valeur, une UGA passe après toutes les autres (et non NaN, qui casserait le tri).
  const sortValue = (r: ButterflyRow) =>
    sort === "potential" ? (r.left ?? -1e18) : sort === "visits" ? r.planned : (index(r) ?? -1);
  const sorted = [...kept].sort(
    (a, b) =>
      (desc ? sortValue(b) - sortValue(a) : sortValue(a) - sortValue(b)) ||
      a.brick.localeCompare(b.brick),
  );
  const shown = all ? sorted : sorted.slice(0, SHOWN);
  const maxLeft = Math.max(1, ...sorted.map((r) => Math.max(0, r.left ?? 0)));
  const value = (v: number | null) =>
    v === null ? "—" : `${format.number(v, { maximumFractionDigits: 1 })}${unit ? ` ${unit}` : ""}`;
  const maxRight = Math.max(1, ...sorted.map((r) => r.planned));
  const n = (v: number, d = 0) => format.number(v, { maximumFractionDigits: d });

  const sortButton = (key: SortKey) => (
    <button
      key={key}
      type="button"
      onClick={() => (key === sort ? setDesc(!desc) : (setSort(key), setDesc(true)))}
      aria-pressed={key === sort}
      className="rounded-full border border-black/10 px-3 py-1 text-xs text-foreground/70 transition hover:text-foreground aria-pressed:bg-foreground aria-pressed:text-background dark:border-white/15"
    >
      {t(`sort.${key}`)} {key === sort ? (desc ? "↓" : "↑") : ""}
    </button>
  );

  if (sorted.length === 0) return <p className="text-sm text-foreground/60">{t("empty")}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-wrap gap-4 text-sm text-foreground/70" aria-label={t("legend")}>
          <li className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-sm ${POTENTIAL}`} />
            {leftLabel}
          </li>
          <li className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-sm ${VISITS}`} />
            {t("right")}
          </li>
        </ul>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-foreground/60">{t("sortBy")}</span>
          {(["potential", "visits", "index"] as const).map(sortButton)}
        </div>
      </div>

      <div className="grid grid-cols-[1fr_5.5rem_1fr] text-xs text-foreground/60">
        <span className="pr-2 text-right">← {leftLabel}</span>
        <span className="text-center">{t("brick")}</span>
        <span className="pl-2">{t("rightShort")} →</span>
      </div>

      <ol className="flex flex-col gap-[2px]">
        {shown.map((r) => {
          const ix = index(r);
          return (
            <li
              key={r.brick}
              tabIndex={0}
              onMouseEnter={() => setHover(r.brick)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(r.brick)}
              onBlur={() => setHover(null)}
              aria-label={t("aria", { brick: r.brick, left: leftLabel, value: value(r.left), visits: r.planned })}
              className="relative grid grid-cols-[1fr_5.5rem_1fr] items-center rounded-md py-0.5 outline-none hover:bg-foreground/[0.04] focus-visible:bg-foreground/[0.06]"
            >
              <div className="flex items-center justify-end gap-2 pr-1">
                <span className="text-xs tabular-nums text-foreground/70">{value(r.left)}</span>
                <div
                  className={`h-3.5 rounded-l-[4px] ${POTENTIAL}`}
                  style={{ width: `${(Math.max(0, r.left ?? 0) / maxLeft) * 75}%` }}
                />
              </div>
              <div className="border-x-2 border-foreground/70 px-1 text-center font-mono text-xs">
                {r.brick}
              </div>
              <div className="flex items-center gap-2 pl-1">
                <div
                  className={`h-3.5 rounded-r-[4px] ${VISITS}`}
                  style={{ width: `${(r.planned / maxRight) * 80}%` }}
                />
                <span className="text-xs tabular-nums text-foreground/70">{r.planned}</span>
              </div>

              {hover === r.brick && (
                <div
                  role="tooltip"
                  className="pointer-events-none absolute top-full left-1/2 z-10 mt-1 w-64 -translate-x-1/2 rounded-lg border border-black/10 bg-surface p-3 text-xs shadow-lg dark:border-white/15"
                >
                  <p className="font-medium">
                    {r.brick}
                    {r.territory ? ` · ${r.territory}` : ""}
                  </p>
                  <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                    <dt className="text-foreground/60">{t("tip.doctors")}</dt>
                    <dd className="text-right tabular-nums">{r.doctors}</dd>
                    <dt className="text-foreground/60">{leftLabel}</dt>
                    <dd className="text-right tabular-nums">{value(r.left)}</dd>
                    <dt className="text-foreground/60">{t("left", { best: best ?? "—" })}</dt>
                    <dd className="text-right tabular-nums">{r.highPotential}</dd>
                    <dt className="text-foreground/60">{t("tip.targeted")}</dt>
                    <dd className="text-right tabular-nums">
                      {r.highPotentialTargeted}
                      {r.highPotential > 0 &&
                        ` (${format.number(r.highPotentialTargeted / r.highPotential, { style: "percent", maximumFractionDigits: 0 })})`}
                    </dd>
                    <dt className="text-foreground/60">{t("right")}</dt>
                    <dd className="text-right tabular-nums">{r.planned}</dd>
                    <dt className="text-foreground/60">{t("tip.index")}</dt>
                    <dd className="text-right tabular-nums">{ix === null ? "—" : n(ix)}</dd>
                  </dl>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {sorted.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="self-center rounded-full border border-black/10 px-4 py-1.5 text-sm transition hover:bg-foreground/5 dark:border-white/15"
        >
          {all ? t("less") : t("more", { count: sorted.length })}
        </button>
      )}
      <p className="text-xs text-foreground/50">{t("note")}</p>
    </div>
  );
}
