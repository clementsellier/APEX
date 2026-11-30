// Blocs « d'un coup d'œil » de l'analyse d'un plan : verdict et points clés, jauge d'alignement,
// écarts par UGA, couverture par potentiel et répartition des canaux.

import type { getFormatter, getTranslations } from "next-intl/server";
import type { BrickStats, PlanStats } from "@/lib/plan-stats";

type T = Awaited<ReturnType<typeof getTranslations>>;
type F = Awaited<ReturnType<typeof getFormatter>>;
type Tone = "good" | "warning" | "critical" | "neutral";

/** Palette de statut (réservée aux états, toujours accompagnée d'une icône et d'un libellé). */
const TONE = {
  good: { color: "#0ca30c", icon: "✓", soft: "bg-green-500/10" },
  warning: { color: "#fab219", icon: "!", soft: "bg-amber-500/10" },
  critical: { color: "#d03b3b", icon: "!", soft: "bg-red-500/10" },
  neutral: { color: "#8a8983", icon: "i", soft: "bg-foreground/5" },
} as const;

// Seuils de l'écart plan / marché (en points) au-delà desquels une UGA est signalée.
const GAP_ALERT = 5;

function toneOf(alignment: number | null): Tone {
  if (alignment === null) return "neutral";
  if (alignment >= 85) return "good";
  if (alignment >= 70) return "warning";
  return "critical";
}

const gapOf = (b: BrickStats) => (b.market.share === null ? null : b.plan.share - b.market.share);

/** Verdict et 3 points clés au maximum, rédigés à partir des chiffres du plan. */
export function KeyInsights({ stats, t, format }: { stats: PlanStats; t: T; format: F }) {
  const { alignment, bricks, total, reference, segments, opportunities } = stats;
  const tone = toneOf(alignment);
  const n = (v: number) => format.number(v, { maximumFractionDigits: 0 });

  const points: { tone: Tone; text: string }[] = [];
  const withGap = bricks.filter((b) => gapOf(b) !== null);
  const under = [...withGap].sort((a, b) => gapOf(a)! - gapOf(b)!)[0];
  const over = [...withGap].sort((a, b) => gapOf(b)! - gapOf(a)!)[0];
  if (under && gapOf(under)! <= -GAP_ALERT) {
    points.push({
      tone: "critical",
      text: t("Glance.point.under", { brick: under.brick, gap: n(Math.abs(gapOf(under)!)) }),
    });
  }
  if (opportunities.length > 0 && segments.label) {
    points.push({
      tone: "warning",
      text: t("Glance.point.opportunities", {
        count: opportunities.length,
        value: opportunities[0].value,
        label: segments.label,
      }),
    });
  }
  if (over && gapOf(over)! >= GAP_ALERT) {
    points.push({
      tone: "warning",
      text: t("Glance.point.over", { brick: over.brick, gap: n(gapOf(over)!) }),
    });
  }
  if (reference && total.actual.interactions > 0) {
    const change =
      ((total.plan.interactions - total.actual.interactions) / total.actual.interactions) * 100;
    points.push({
      tone: change >= 0 ? "good" : "warning",
      text: t(change >= 0 ? "Glance.point.more" : "Glance.point.less", {
        value: n(Math.abs(change)),
        cycle: reference.cycle,
      }),
    });
  }
  if (points.length === 0) points.push({ tone: "good", text: t("Glance.point.nothing") });

  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <div className="flex items-start gap-3">
        <StatusIcon tone={tone} large />
        <div>
          <p className="text-xs font-medium tracking-wide text-foreground/50 uppercase">
            {t("Glance.keyPoints")}
          </p>
          <h2 className="text-xl font-semibold">{t(`Glance.verdict.${tone}`)}</h2>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {points.slice(0, 3).map((p) => (
          <li
            key={p.text}
            className={`flex items-start gap-3 rounded-xl px-3 py-2.5 text-sm ${TONE[p.tone].soft}`}
          >
            <StatusIcon tone={p.tone} />
            <span>{p.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatusIcon({ tone, large = false }: { tone: Tone; large?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-bold text-white ${large ? "h-9 w-9 text-base" : "h-5 w-5 text-[11px]"}`}
      style={{ backgroundColor: TONE[tone].color }}
    >
      {TONE[tone].icon}
    </span>
  );
}

/** Jauge demi-cercle du score d'alignement plan / marché. */
export function AlignmentGauge({ value, t, format }: { value: number | null; t: T; format: F }) {
  const tone = toneOf(value);
  const r = 70;
  const length = Math.PI * r;
  const filled = value === null ? 0 : (Math.min(100, Math.max(0, value)) / 100) * length;
  return (
    <section className="flex flex-col items-center justify-center gap-2 rounded-2xl border bg-surface border-black/10 p-5 text-center dark:border-white/10">
      <p className="text-sm text-foreground/60">{t("Glance.alignment")}</p>
      <div className="relative">
        <svg viewBox="0 0 180 100" className="w-48" role="img" aria-label={t("Glance.alignment")}>
          <path
            d={`M 20 90 A ${r} ${r} 0 0 1 160 90`}
            fill="none"
            stroke="currentColor"
            strokeOpacity={0.1}
            strokeWidth={14}
            strokeLinecap="round"
          />
          <path
            d={`M 20 90 A ${r} ${r} 0 0 1 160 90`}
            fill="none"
            stroke={TONE[tone].color}
            strokeWidth={14}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${length}`}
          />
        </svg>
        <p className="absolute inset-x-0 bottom-1 text-4xl font-semibold tabular-nums">
          {value === null ? "—" : `${format.number(value, { maximumFractionDigits: 0 })}`}
          <span className="text-lg text-foreground/50">{value === null ? "" : " %"}</span>
        </p>
      </div>
      <p className="flex items-center gap-1.5 text-sm">
        <StatusIcon tone={tone} />
        {t(`Glance.verdictShort.${tone}`)}
      </p>
      <p className="max-w-56 text-xs text-foreground/50">{t("Glance.alignmentHint")}</p>
    </section>
  );
}

/** Écart plan / marché par UGA : barre vers la droite = sur-investie, vers la gauche = négligée. */
export function GapBars({ bricks, t, format }: { bricks: BrickStats[]; t: T; format: F }) {
  const rows = bricks.filter((b) => gapOf(b) !== null).sort((a, b) => gapOf(a)! - gapOf(b)!);
  const max = Math.max(10, ...rows.map((b) => Math.abs(gapOf(b)!)));
  const n = (v: number) => format.number(v, { maximumFractionDigits: 0 });
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <div>
        <h2 className="font-medium">{t("Glance.gap.title")}</h2>
        <p className="text-sm text-foreground/60">{t("Glance.gap.intro")}</p>
      </div>
      <div className="flex justify-between text-xs text-foreground/50">
        <span>← {t("Glance.gap.under")}</span>
        <span>{t("Glance.gap.over")} →</span>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground/60">{t("Glance.gap.noData")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((b) => {
            const gap = gapOf(b)!;
            const width = `${(Math.abs(gap) / max) * 50}%`;
            const alert = Math.abs(gap) >= GAP_ALERT;
            return (
              <li
                key={b.brick}
                className="grid grid-cols-[4.5rem_1fr_4.5rem] items-center gap-3"
                title={t("Glance.gap.tooltip", {
                  brick: b.brick,
                  plan: n(b.plan.share),
                  market: n(b.market.share!),
                })}
              >
                <span className="font-mono text-xs text-foreground/70">{b.brick}</span>
                <div className="relative h-6">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-foreground/20" />
                  <div
                    className={`absolute inset-y-1 rounded-[4px] ${gap < 0 ? "right-1/2 rounded-r-none" : "left-1/2 rounded-l-none"}`}
                    style={{
                      width,
                      backgroundColor: gap < 0 ? "#d03b3b" : "#2a78d6",
                      opacity: alert ? 1 : 0.45,
                    }}
                  />
                </div>
                <span
                  className={`text-right text-xs tabular-nums ${alert ? "font-semibold" : "text-foreground/60"}`}
                >
                  {gap > 0 ? "+" : gap < 0 ? "−" : ""}
                  {n(Math.abs(gap))} pts
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Couverture des médecins du secteur par valeur de potentiel (P1, P2…). */
export function SegmentCoverage({
  segments,
  t,
  format,
}: {
  segments: PlanStats["segments"];
  t: T;
  format: F;
}) {
  const n = (v: number, d = 0) => format.number(v, { maximumFractionDigits: d });
  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <div>
        <h2 className="font-medium">
          {t("Glance.coverage.title", { label: segments.label ?? t("Glance.coverage.potential") })}
        </h2>
        <p className="text-sm text-foreground/60">{t("Glance.coverage.intro")}</p>
      </div>
      {segments.values.length === 0 ? (
        <p className="text-sm text-foreground/60">{t("Glance.coverage.noData")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {segments.values.map((s) => {
            const share = s.total ? s.targeted / s.total : 0;
            return (
              <li key={s.value} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: s.color ?? "currentColor" }}
                    />
                    {s.value}
                  </span>
                  <span className="text-foreground/70 tabular-nums">
                    {t("Glance.coverage.count", { targeted: s.targeted, total: s.total })}
                    {s.targeted > 0 && (
                      <span className="text-foreground/50">
                        {" "}
                        · {t("Glance.coverage.calls", { value: n(s.calls / s.targeted, 1) })}
                      </span>
                    )}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-foreground/10">
                  <div
                    className="h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]"
                    style={{ width: `${share * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const CHANNELS = [
  { key: "call", color: "#2a78d6" },
  { key: "evtAtt", color: "#eb6834" },
  { key: "aemail", color: "#1baf7a" },
] as const;

/** Répartition des interactions prévues entre visites, événements et e-mails. */
export function ChannelMix({ plan, t, format }: { plan: BrickStats["plan"]; t: T; format: F }) {
  const totalCount = plan.call + plan.evtAtt + plan.aemail;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <h2 className="font-medium">{t("Glance.channels.title")}</h2>
      {totalCount === 0 ? (
        <p className="text-sm text-foreground/60">{t("Glance.channels.none")}</p>
      ) : (
        <>
          <div className="flex h-7 gap-0.5 overflow-hidden rounded-[4px]">
            {CHANNELS.map(({ key, color }) => {
              const share = plan[key] / totalCount;
              if (!share) return null;
              return (
                <div
                  key={key}
                  className="flex items-center px-2 text-xs font-medium text-white"
                  style={{ width: `${share * 100}%`, backgroundColor: color }}
                  title={`${t(`Glance.channels.${key}`)} : ${plan[key]}`}
                >
                  {share >= 0.12 &&
                    format.number(share, { style: "percent", maximumFractionDigits: 0 })}
                </div>
              );
            })}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground/70">
            {CHANNELS.map(({ key, color }) => (
              <li key={key} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: color }} />
                {t(`Glance.channels.${key}`)}{" "}
                <span className="tabular-nums text-foreground">{plan[key]}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
