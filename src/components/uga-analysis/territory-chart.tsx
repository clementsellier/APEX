"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export type TerritoryBars = {
  territory: string;
  visitsN1: number | null;
  calculated: number | null;
  planned: number;
};

// Palette catégorielle validée (slots 1 à 3), clair / sombre. Ordre fixe : la couleur suit la série.
const SERIES = [
  { key: "visitsN1", color: "bg-[#2a78d6] dark:bg-[#3987e5]" },
  { key: "calculated", color: "bg-[#eb6834] dark:bg-[#d95926]" },
  { key: "planned", color: "bg-[#00b894] dark:bg-[#00a888]" },
] as const;

/**
 * Visites par secteur : réalisées au cycle précédent, calculées par l'algorithme, planifiées.
 * Barres horizontales groupées sur une seule échelle ; les séries sans donnée sont masquées.
 */
export function TerritoryChart({
  rows,
  previousCycle,
}: {
  rows: TerritoryBars[];
  previousCycle: string | null;
}) {
  const t = useTranslations("Analysis.territories");
  const [hover, setHover] = useState<string | null>(null);
  const series = SERIES.filter((s) => rows.some((r) => r[s.key] !== null && r[s.key] !== 0));
  const max = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] ?? 0)));
  const label = (key: (typeof SERIES)[number]["key"]) => t(key, { cycle: previousCycle ?? "N-1" });

  if (rows.length === 0) return <p className="text-sm text-foreground/60">{t("empty")}</p>;

  return (
    <div className="flex flex-col gap-4">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-4 text-sm text-foreground/70" aria-label={t("legend")}>
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 rounded-sm ${s.color}`} />
              {label(s.key)}
            </li>
          ))}
        </ul>
      )}
      <ol className="flex flex-col gap-3">
        {rows.map((r) => (
          <li
            key={r.territory}
            tabIndex={0}
            onMouseEnter={() => setHover(r.territory)}
            onMouseLeave={() => setHover(null)}
            onFocus={() => setHover(r.territory)}
            onBlur={() => setHover(null)}
            className="relative grid grid-cols-[4.5rem_1fr] items-center gap-3 rounded-md outline-none"
          >
            <span className="font-mono text-sm">{r.territory}</span>
            <div className="flex flex-col gap-[2px]">
              {series.map((s) => (
                <div key={s.key} className="flex items-center gap-2">
                  <div
                    className={`h-3 rounded-r-[4px] ${s.color} ${hover && hover !== r.territory ? "opacity-40" : ""}`}
                    style={{ width: `${((r[s.key] ?? 0) / max) * 85}%`, minWidth: r[s.key] ? 2 : 0 }}
                  />
                  <span className="text-xs tabular-nums text-foreground/70">{r[s.key] ?? "—"}</span>
                </div>
              ))}
            </div>
            {hover === r.territory && (
              <div
                role="tooltip"
                className="pointer-events-none absolute top-0 right-0 z-10 w-56 rounded-lg border border-black/10 bg-surface p-3 text-xs shadow-lg dark:border-white/15"
              >
                <p className="font-medium">{t("tip", { territory: r.territory })}</p>
                <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                  {SERIES.map((s) => (
                    <div key={s.key} className="contents">
                      <dt className="flex items-center gap-1.5 text-foreground/60">
                        <span className={`h-2 w-2 rounded-sm ${s.color}`} />
                        {label(s.key)}
                      </dt>
                      <dd className="text-right tabular-nums">{r[s.key] ?? "—"}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
