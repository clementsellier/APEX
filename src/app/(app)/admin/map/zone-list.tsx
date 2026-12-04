"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

type Cell = string | number | null;

/**
 * Liste repliable de l'aperçu d'import : une phrase de synthèse toujours visible, le détail
 * (tableau défilant) à la demande, et un export CSV quand la liste est trop longue à lire.
 */
export function ZoneList({
  summary,
  columns,
  rows,
  filename,
  warn = false,
}: {
  summary: ReactNode;
  columns: string[];
  rows: Cell[][];
  filename: string;
  warn?: boolean;
}) {
  const t = useTranslations("Admin.map.import");
  const tone = warn ? "text-amber-800 dark:text-amber-300" : "";
  if (!rows.length) return <li className={tone}>{summary}</li>;

  function download() {
    const esc = (v: Cell) => {
      const s = v === null ? "" : String(v);
      return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
    };
    // Point-virgule et BOM : ouverture directe dans Excel en français.
    const csv = [columns, ...rows].map((r) => r.map(esc).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <li>
      <details className="group">
        <summary
          className={`flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 ${tone}`}
        >
          <span>{summary}</span>
          <span className="text-xs text-foreground/50 underline-offset-2 group-hover:underline">
            <span className="group-open:hidden">{t("zoneList.show")}</span>
            <span className="hidden group-open:inline">{t("zoneList.hide")}</span>
          </span>
        </summary>
        <div className="mt-2 max-h-60 overflow-auto rounded-lg border border-black/10 bg-surface dark:border-white/10">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="sticky top-0 bg-surface shadow-[0_1px_0] shadow-black/10 dark:shadow-white/10">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="px-3 py-1.5 font-medium text-foreground/60">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-black/5 dark:border-white/5">
                  {r.map((v, k) => (
                    <td key={k} className={`px-3 py-1 ${k === 0 ? "font-mono" : ""}`}>
                      {v ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          onClick={download}
          className="mt-1.5 text-xs text-foreground/60 underline underline-offset-2 hover:text-foreground"
        >
          {t("zoneList.download", { count: rows.length })}
        </button>
      </details>
    </li>
  );
}
