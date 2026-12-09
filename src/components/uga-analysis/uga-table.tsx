"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { UgaRow } from "@/lib/uga-analysis";

const PAGE = 50;

type Col = {
  key: string;
  value: (r: UgaRow) => number | string | null;
  /** Rendu : nombre brut, pourcentage, ratio décimal ou évolution signée. */
  kind?: "int" | "pct" | "ratio" | "delta" | "text";
  hideIf?: "noActivity" | "noCalculated" | "noKpi";
};

const share = (a: number, b: number) => (b > 0 ? a / b : null);

const COLS: Col[] = [
  { key: "brick", value: (r) => r.brick, kind: "text" },
  { key: "territory", value: (r) => r.territory ?? "—", kind: "text" },
  { key: "kpi", value: (r) => r.kpi, kind: "ratio", hideIf: "noKpi" },
  { key: "doctors", value: (r) => r.doctors },
  { key: "highPotential", value: (r) => r.highPotential },
  { key: "targeted", value: (r) => r.targeted },
  { key: "coverage", value: (r) => share(r.targeted, r.doctors), kind: "pct" },
  { key: "hpCoverage", value: (r) => share(r.highPotentialTargeted, r.highPotential), kind: "pct" },
  { key: "visitsN1", value: (r) => r.visitsN1, hideIf: "noActivity" },
  { key: "calculated", value: (r) => r.calculated, hideIf: "noCalculated" },
  { key: "plannedDraft", value: (r) => r.plannedDraft },
  { key: "plannedValidated", value: (r) => r.plannedValidated },
  { key: "planned", value: (r) => r.planned },
  {
    key: "vsN1",
    value: (r) => (r.visitsN1 ? r.planned / r.visitsN1 - 1 : null),
    kind: "delta",
    hideIf: "noActivity",
  },
  {
    key: "vsCalculated",
    value: (r) => (r.calculated ? r.planned / r.calculated : null),
    kind: "pct",
    hideIf: "noCalculated",
  },
  { key: "perHp", value: (r) => share(r.planned, r.highPotential), kind: "ratio" },
  { key: "hpShare", value: (r) => share(r.plannedHighPotential, r.planned), kind: "pct" },
];

/** Tableau par UGA, triable sur chaque colonne, avec recherche. */
export function UgaTable({
  rows,
  hasActivity,
  hasCalculated,
  kpiLabel,
}: {
  rows: UgaRow[];
  hasActivity: boolean;
  hasCalculated: boolean;
  /** Libellé du KPI principal (colonne masquée sans KPI principal). */
  kpiLabel: string | null;
}) {
  const t = useTranslations("Analysis.table");
  const format = useFormatter();
  const [sort, setSort] = useState("planned");
  const [desc, setDesc] = useState(true);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);

  const cols = COLS.filter(
    (c) =>
      !(c.hideIf === "noActivity" && !hasActivity) &&
      !(c.hideIf === "noCalculated" && !hasCalculated) &&
      !(c.hideIf === "noKpi" && !kpiLabel),
  );

  const sorted = useMemo(() => {
    const col = COLS.find((c) => c.key === sort)!;
    const s = q.trim().toLowerCase();
    const list = s
      ? rows.filter(
          (r) => r.brick.toLowerCase().includes(s) || (r.territory ?? "").toLowerCase().includes(s),
        )
      : rows;
    return [...list].sort((a, b) => {
      const va = col.value(a);
      const vb = col.value(b);
      // Les valeurs vides vont toujours en bas, quel que soit le sens.
      if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
      const c =
        typeof va === "string" ? va.localeCompare(String(vb), undefined, { numeric: true }) : va - (vb as number);
      return desc ? -c : c;
    });
  }, [rows, sort, desc, q]);
  const shown = all ? sorted : sorted.slice(0, PAGE);

  const cell = (c: Col, r: UgaRow) => {
    const v = c.value(r);
    if (v === null) return <span className="text-foreground/40">—</span>;
    if (typeof v === "string") return v;
    switch (c.kind) {
      case "pct":
        return format.number(v, { style: "percent", maximumFractionDigits: 0 });
      case "ratio":
        return format.number(v, { maximumFractionDigits: 1 });
      case "delta":
        return (
          <span
            className={
              v > 0.005
                ? "text-green-700 dark:text-green-400"
                : v < -0.005
                  ? "text-red-700 dark:text-red-400"
                  : ""
            }
          >
            {format.number(v, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" })}
          </span>
        );
      default:
        return format.number(v);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("search")}
        aria-label={t("search")}
        className="w-full max-w-xs rounded-lg border border-black/10 bg-surface px-3 py-1.5 text-sm dark:border-white/15"
      />
      <div className="max-h-[36rem] overflow-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
        <table className="w-full min-w-[1100px] text-left text-sm">
          <thead className="sticky top-0 bg-surface text-foreground/60 shadow-[0_1px_0_rgb(0_0_0/0.06)]">
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  aria-sort={sort === c.key ? (desc ? "descending" : "ascending") : undefined}
                  className={`px-3 py-2.5 font-medium ${c.kind === "text" ? "" : "text-right"}`}
                >
                  <button
                    type="button"
                    onClick={() => (sort === c.key ? setDesc(!desc) : (setSort(c.key), setDesc(c.kind !== "text")))}
                    className="inline-flex items-center gap-1 hover:text-foreground"
                    title={t(`hint.${c.key}`, { kpi: kpiLabel ?? "" })}
                  >
                    {c.key === "kpi" ? kpiLabel : t(`col.${c.key}`)}
                    <span aria-hidden className={sort === c.key ? "" : "opacity-0"}>
                      {desc ? "↓" : "↑"}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.brick} className="border-t border-black/5 hover:bg-foreground/[0.03] dark:border-white/10">
                {cols.map((c) => (
                  <td
                    key={c.key}
                    className={`px-3 py-2 ${c.kind === "text" ? (c.key === "brick" ? "font-mono" : "text-foreground/70") : "text-right tabular-nums"}`}
                  >
                    {cell(c, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {sorted.length === 0 && <p className="px-4 py-8 text-center text-foreground/60">{t("empty")}</p>}
      </div>
      {sorted.length > PAGE && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="self-center rounded-full border border-black/10 px-4 py-1.5 text-sm transition hover:bg-foreground/5 dark:border-white/15"
        >
          {all ? t("less") : t("more", { count: sorted.length })}
        </button>
      )}
    </div>
  );
}
