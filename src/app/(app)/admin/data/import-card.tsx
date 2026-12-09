"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ImportKind } from "@/lib/imports";
import type { ImportResult } from "@/lib/imports/run";
import type { ExistingMode } from "@/lib/imports/types";
import { ImportProgressBar } from "@/components/import-progress-bar";
import { postWithProgress, type ImportProgress } from "@/lib/import-progress";

const MAX_ISSUES = 25;
/** Imports dont les compteurs ont un libellé propre (plans, cibles). */
const OWN_COUNT_LABELS: ImportKind[] = ["plans", "targets"];

/**
 * Carte d'import : modèle, choix du fichier, analyse (aperçu), puis import.
 * `confirm` : les lignes déjà présentes ne sont écrasées qu'après un choix explicite
 * (écraser, ne pas intégrer, ou abandonner l'import).
 */
export function ImportCard({ kind, confirm = false }: { kind: ImportKind; confirm?: boolean }) {
  const t = useTranslations("Admin.data");
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [mode, setMode] = useState<"analyze" | "apply">("analyze");
  const [existing, setExisting] = useState<ExistingMode | null>(null);

  function reset() {
    setResult(null);
    setExisting(null);
  }

  function abandon() {
    reset();
    if (input.current) input.current.value = "";
  }

  function send(apply: boolean) {
    const file = input.current?.files?.[0];
    const data = new FormData();
    if (file) data.set("file", file);
    if (apply) data.set("apply", "1");
    if (apply && existing) data.set("existing", existing);
    if (!apply) setExisting(null);
    setMode(apply ? "apply" : "analyze");
    setBusy(true);
    setProgress({ step: "upload", done: 0 });
    postWithProgress<ImportResult>(`/api/admin/import/${kind}`, data, setProgress)
      .catch(() => ({ ok: false, error: "failed" }) as const)
      .then((r) => {
        setResult(r);
        if (r.ok && r.applied !== undefined) router.refresh();
      })
      .finally(() => {
        setBusy(false);
        setProgress(null);
      });
  }

  const preview = result?.ok ? result.preview : null;
  const applied = result?.ok ? result.applied : undefined;
  const kept = result?.ok ? (result.kept ?? 0) : 0;
  const errors = preview?.issues.filter((i) => i.severity === "error").length ?? 0;
  // Lignes déjà présentes : à confirmer avant l'import (imports avec confirmation).
  const mustChoose = confirm && !!preview && applied === undefined && preview.updated > 0;
  const importable = !preview
    ? 0
    : confirm && existing !== "overwrite"
      ? preview.created
      : preview.created + preview.updated;
  const countLabel = (k: "total" | "created" | "updated" | "skipped") =>
    OWN_COUNT_LABELS.includes(kind) && (k === "created" || k === "updated") ? `${kind}_${k}` : k;

  /** Journal des anomalies (ligne, gravité, message) en CSV, ouvert directement par Excel. */
  function downloadLog() {
    if (!preview) return;
    const esc = (s: string) => (/[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s);
    const lines = [
      [t("log.line"), t("log.severity"), t("log.message")],
      ...preview.issues.map((i) => [
        i.line > 0 ? String(i.line) : "",
        t(`log.${i.severity}`),
        t(`issues.${i.code}`, { value: i.value ?? "" }),
      ]),
    ];
    const csv = lines.map((r) => r.map(esc).join(";")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), {
      href: url,
      download: `journal-import-${kind}.csv`,
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-medium">{t(`kinds.${kind}.title`)}</h2>
          <p className="text-sm text-foreground/60">{t(`kinds.${kind}.intro`)}</p>
        </div>
        <a
          href={`/api/admin/templates/${kind}`}
          className="rounded-full border border-black/15 px-3 py-1.5 text-xs whitespace-nowrap transition hover:bg-foreground/5 dark:border-white/20"
        >
          ↓ {t("template")}
        </a>
      </div>

      <input
        ref={input}
        type="file"
        accept=".xlsx,.csv"
        aria-label={t("file")}
        onChange={reset}
        className="text-sm file:mr-3 file:rounded-full file:border-0 file:bg-foreground/10 file:px-3 file:py-1.5 file:text-sm"
      />

      {result && !result.ok && (
        <p
          role="alert"
          className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
        >
          {t(`errors.${result.error}`, { detail: result.detail ?? "" })}
        </p>
      )}

      {preview && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-sm ${applied !== undefined ? "bg-green-500/10" : "bg-foreground/5"}`}
        >
          <p className="font-medium">
            {applied !== undefined ? t("applied", { count: applied }) : t("preview")}
          </p>
          <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
            {(["total", "created", "updated", "skipped"] as const).map((k) => (
              <div key={k}>
                <dt className="text-xs text-foreground/60">{t(`counts.${countLabel(k)}`)}</dt>
                <dd className="text-lg font-semibold tabular-nums">{preview[k]}</dd>
              </div>
            ))}
          </dl>
          {preview.issues.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-medium text-foreground/70">
                {t("issuesTitle", { errors, warnings: preview.issues.length - errors })}
              </p>
              <ul className="mt-1 max-h-48 overflow-y-auto text-xs">
                {preview.issues.slice(0, MAX_ISSUES).map((issue, i) => (
                  <li key={i} className="flex gap-2 py-0.5">
                    <span
                      className={
                        issue.severity === "error"
                          ? "text-red-700 dark:text-red-400"
                          : "text-amber-700 dark:text-amber-300"
                      }
                    >
                      {issue.severity === "error" ? "✕" : "⚠"}
                    </span>
                    {issue.line > 0 && (
                      <span className="text-foreground/50 tabular-nums">
                        {t("line", { line: issue.line })}
                      </span>
                    )}
                    <span>{t(`issues.${issue.code}`, { value: issue.value ?? "" })}</span>
                  </li>
                ))}
              </ul>
              {preview.issues.length > MAX_ISSUES && (
                <p className="mt-1 text-xs text-foreground/50">
                  {t("moreIssues", { count: preview.issues.length - MAX_ISSUES })}
                </p>
              )}
              <button
                type="button"
                onClick={downloadLog}
                className="mt-2 text-xs text-foreground/60 underline underline-offset-2 hover:text-foreground"
              >
                ↓ {t("log.download")}
              </button>
            </div>
          )}
          {applied !== undefined && kept > 0 && (
            <p className="mt-2 text-xs text-foreground/70">{t("existing.kept", { count: kept })}</p>
          )}
        </div>
      )}

      {mustChoose && (
        <fieldset className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          <legend className="sr-only">{t("existing.legend")}</legend>
          <p className="font-medium text-amber-900 dark:text-amber-200">
            {t(`existing.${kind === "targets" ? "targets" : "plans"}`, { count: preview.updated })}
          </p>
          <div className="mt-2 flex flex-col gap-1.5">
            {(["overwrite", "skip"] as const).map((m) => (
              <label key={m} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`existing-${kind}`}
                  checked={existing === m}
                  onChange={() => setExisting(m)}
                  disabled={busy}
                />
                {t(`existing.${m}`, { count: preview.updated })}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {busy && progress && <ImportProgressBar progress={progress} mode={mode} />}

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => send(false)}
          disabled={busy}
          className="rounded-full border border-black/15 px-4 py-2 text-sm transition hover:bg-foreground/5 disabled:opacity-50 dark:border-white/20"
        >
          {busy && mode === "analyze" ? t("analyzing") : t("analyze")}
        </button>
        {preview && applied === undefined && (importable > 0 || mustChoose) && (
          <button
            type="button"
            onClick={() => send(true)}
            disabled={busy || (mustChoose && !existing) || importable === 0}
            className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {busy && mode === "apply" ? t("importing") : t("apply", { count: importable })}
          </button>
        )}
        {preview && applied === undefined && (
          <button
            type="button"
            onClick={abandon}
            disabled={busy}
            className="rounded-full px-4 py-2 text-sm text-foreground/70 transition hover:bg-foreground/5 disabled:opacity-50"
          >
            {t("abandon")}
          </button>
        )}
      </div>
    </section>
  );
}
