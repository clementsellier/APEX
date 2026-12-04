"use client";

import { useTranslations } from "next-intl";
import type { ImportProgress, ImportStep } from "@/lib/import-progress";

// Part de la barre pour chaque étape : l'envoi du fichier pèse lourd à l'analyse,
// l'enregistrement en base à l'import.
const SPANS: Record<"analyze" | "apply", Record<ImportStep, [number, number]>> = {
  analyze: { upload: [0, 60], read: [60, 85], analyze: [85, 100], write: [100, 100] },
  apply: { upload: [0, 30], read: [30, 40], analyze: [40, 50], write: [50, 100] },
};

const size = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1e3))} Ko`;

/** Barre d'avancement d'un import : étape en cours, volume traité et pourcentage global. */
export function ImportProgressBar({
  progress,
  mode,
}: {
  progress: ImportProgress;
  mode: "analyze" | "apply";
}) {
  const t = useTranslations("ImportProgress");
  const [from, to] = SPANS[mode][progress.step];
  const ratio =
    progress.total && progress.done !== undefined
      ? Math.min(1, progress.done / progress.total)
      : null;
  // Étape sans compteur (lecture, analyse) : la barre se place au milieu de l'étape.
  const percent = Math.round(from + (to - from) * (ratio ?? 0.5));
  const detail =
    ratio === null
      ? ""
      : progress.step === "upload"
        ? t("bytes", { done: size(progress.done!), total: size(progress.total!) })
        : t("count", { done: progress.done!, total: progress.total! });

  return (
    <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
      <div className="flex justify-between gap-3 text-xs text-foreground/70">
        <span>
          {t(`steps.${progress.step}`)}
          {detail && <span className="text-foreground/50"> · {detail}</span>}
        </span>
        <span className="tabular-nums">{percent} %</span>
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={t(`steps.${progress.step}`)}
        className="h-2 overflow-hidden rounded-full bg-foreground/10"
      >
        <div
          className={`h-full rounded-full bg-[#2a78d6] transition-[width] duration-300 ease-out dark:bg-[#3987e5] ${
            ratio === null ? "animate-pulse" : ""
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
