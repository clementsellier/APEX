"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { saveClientKpis, type KpisState } from "./actions";

export type KpiRow = {
  key: string;
  reference: string;
  label: string;
  unit: string;
  bricks: number;
  min: number | null;
  max: number | null;
};

/** KPI de zone du client : libellé, unité et KPI principal. Enregistrement en une fois. */
export function KpisForm({ rows: initial, main: initialMain }: { rows: KpiRow[]; main: string }) {
  const t = useTranslations("Admin.kpis");
  const [rows, setRows] = useState(initial);
  const [main, setMain] = useState(initialMain);
  const [state, setState] = useState<KpisState>({});
  const [pending, startTransition] = useTransition();

  const update = (key: string, patch: Partial<KpiRow>) => {
    setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    setState({});
  };

  function save() {
    startTransition(async () => {
      setState(
        await saveClientKpis({
          kpis: rows.map(({ key, label, unit }) => ({ key, label, unit })),
          main,
        }),
      );
    });
  }

  const input =
    "w-full rounded-lg border border-black/10 bg-background px-3 py-1.5 text-sm dark:border-white/15";

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-foreground/5 text-foreground/60">
            <tr>
              <th className="px-4 py-3 font-medium">{t("col.key")}</th>
              <th className="px-4 py-3 font-medium">{t("col.label")}</th>
              <th className="w-28 px-4 py-3 font-medium">{t("col.unit")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("col.bricks")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("col.range")}</th>
              <th className="px-4 py-3 text-center font-medium">{t("col.main")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-black/5 dark:border-white/10">
                <td className="px-4 py-2 font-mono text-foreground/70">{r.key}</td>
                <td className="px-4 py-2">
                  <input
                    value={r.label}
                    onChange={(e) => update(r.key, { label: e.target.value })}
                    placeholder={r.reference}
                    maxLength={60}
                    aria-label={t("col.label") + " — " + r.key}
                    className={input}
                  />
                </td>
                <td className="px-4 py-2">
                  <input
                    value={r.unit}
                    onChange={(e) => update(r.key, { unit: e.target.value })}
                    maxLength={10}
                    aria-label={t("col.unit") + " — " + r.key}
                    className={input}
                  />
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{r.bricks}</td>
                <td className="px-4 py-2 text-right text-xs tabular-nums text-foreground/60">
                  {r.min === null ? "—" : `${r.min} → ${r.max}`}
                </td>
                <td className="px-4 py-2 text-center">
                  <input
                    type="radio"
                    name="main"
                    checked={main === r.key}
                    onChange={() => (setMain(r.key), setState({}))}
                    aria-label={t("col.main") + " — " + r.key}
                    className="size-4 accent-foreground"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3">
        {main && (
          <button
            type="button"
            onClick={() => (setMain(""), setState({}))}
            className="text-sm text-foreground/60 hover:text-foreground"
          >
            {t("noMain")}
          </button>
        )}
        {state.ok && <p className="text-sm text-green-700 dark:text-green-400">{t("saved")}</p>}
        {state.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {t("failed")}
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-50"
        >
          {pending ? "…" : t("save")}
        </button>
      </div>
    </div>
  );
}
