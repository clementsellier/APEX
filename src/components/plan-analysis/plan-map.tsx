"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { Geometry } from "geojson";
import { labelPoint } from "@/components/map/geo";
import { diverging, NO_DATA, sequential, type Scale } from "@/components/map/scales";
import { UgaMap, type MapZone } from "@/components/map/uga-map";
import type { MapTarget } from "@/lib/plan-map";
import type { BrickStats, Opportunity, PlanStats } from "@/lib/plan-stats";
import Link from "next/link";

type Indicator = "gap" | "market" | "evolution" | "interactions";
type View = "focus" | "all" | "france";
const VIEWS: View[] = ["focus", "all", "france"];
const INDICATORS: Indicator[] = ["gap", "market", "evolution", "interactions"];

function useIsDark() {
  return useSyncExternalStore(
    (cb) => {
      const o = new MutationObserver(cb);
      o.observe(document.documentElement, { attributeFilter: ["data-theme"] });
      return () => o.disconnect();
    },
    () => {
      const t = document.documentElement.getAttribute("data-theme");
      return (
        t === "dark" || (t !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches)
      );
    },
    () => false,
  );
}

export function PlanMap({
  clientId,
  zones,
  bricks,
  targets,
  referenceCycle,
  segments,
  opportunities,
  addHref,
}: {
  /** Client du plan : clé du cache navigateur des contours (une carte par client). */
  clientId: string;
  zones: { code: string; department: string | null; geometry: Geometry }[];
  bricks: BrickStats[];
  targets: MapTarget[];
  referenceCycle: string | null;
  segments: PlanStats["segments"];
  opportunities: Opportunity[];
  /** Écran d'ajout de cibles (délégué, plan en création) ; null = lecture seule. */
  addHref: string | null;
}) {
  const t = useTranslations("Map");
  const format = useFormatter();
  const theme = useIsDark() ? "dark" : "light";
  const [indicator, setIndicator] = useState<Indicator>("gap");
  const [selected, setSelected] = useState<string | null>(null);
  // Cadrage : les UGA où se joue le plan (cibles ou données marché), ou tout le secteur.
  const [view, setView] = useState<View>("focus");
  // Reste de la France : chargé seulement quand on choisit cette vue.
  const [france, setFrance] = useState<{ code: string; geometry: Geometry }[] | null>(null);
  const [franceState, setFranceState] = useState<"idle" | "loading" | "failed">("idle");
  const [showOpps, setShowOpps] = useState(true);
  const [flyTo, setFlyTo] = useState<{ lng: number; lat: number; key: number } | null>(null);
  const goTo = (lng: number | null, lat: number | null) => {
    if (lng !== null && lat !== null) setFlyTo((prev) => ({ lng, lat, key: (prev?.key ?? 0) + 1 }));
  };

  const byBrick = useMemo(() => new Map(bricks.map((b) => [b.brick, b])), [bricks]);
  const pct = (v: number) => format.number(v / 100, { style: "percent", maximumFractionDigits: 0 });
  const num = (v: number) => format.number(v, { maximumFractionDigits: 0 });
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${num(Math.abs(v))} pts`;

  const valueOf = (code: string): number | null => {
    const b = byBrick.get(code);
    if (!b) return null;
    if (indicator === "gap") return b.market.share === null ? null : b.plan.share - b.market.share;
    if (indicator === "market") return b.market.share;
    if (indicator === "evolution") return b.market.evolution;
    return b.plan.interactions;
  };

  // L'indicateur a-t-il au moins une valeur dans le secteur ? (ex. pas de ventes = pas de poids marché)
  const hasData = bricks.some((b) => {
    const v = valueOf(b.brick);
    return v !== null && (indicator !== "interactions" || v > 0);
  });

  const scale: Scale = useMemo(() => {
    const max = (f: (b: BrickStats) => number | null) =>
      Math.max(0, ...bricks.map((b) => f(b) ?? 0));
    if (indicator === "gap")
      return diverging(theme, { mid: 0, small: 3, large: 10, format: signed });
    if (indicator === "evolution")
      return diverging(theme, { mid: 100, small: 1, large: 5, format: num });
    if (indicator === "market")
      return sequential(
        theme,
        max((b) => b.market.share),
        pct,
      );
    return sequential(
      theme,
      max((b) => b.plan.interactions),
      num,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicator, theme, bricks]);

  const mapZones: MapZone[] = useMemo(
    () =>
      zones.map((z) => ({
        code: z.code,
        geometry: z.geometry,
        fill: scale.color(valueOf(z.code)),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zones, scale],
  );
  // Étiquettes seulement sur les UGA utiles (cibles ou données marché) : les autres
  // gardent leur code dans l'infobulle, sans encombrer la carte.
  const labels = useMemo(
    () =>
      zones.flatMap((z) => {
        const b = byBrick.get(z.code);
        if (!b || (b.plan.targets === 0 && b.market.share === null)) return [];
        const p = labelPoint(z.geometry);
        return p ? [{ id: z.code, lng: p[0], lat: p[1], text: z.code }] : [];
      }),
    [zones, byBrick],
  );
  const focusZones = useMemo(() => {
    const codes = new Set(labels.map((l) => l.id));
    return zones.filter((z) => codes.has(z.code));
  }, [labels, zones]);
  const sectorCodes = useMemo(() => new Set(zones.map((z) => z.code)), [zones]);
  const context = useMemo(
    () => (view === "france" && france ? france.filter((z) => !sectorCodes.has(z.code)) : []),
    [view, france, sectorCodes],
  );
  const focus =
    view === "france" && france
      ? { key: "france", zones: france }
      : view === "focus" && focusZones.length
        ? { key: "focus", zones: focusZones }
        : { key: "all", zones: [] };

  async function chooseView(next: View) {
    setView(next);
    if (next !== "france" || france) return;
    setFranceState("loading");
    try {
      const res = await fetch(`/api/uga/shapes?client=${encodeURIComponent(clientId)}`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { zones: { code: string; geometry: Geometry }[] };
      setFrance(data.zones);
      setFranceState("idle");
    } catch {
      setFranceState("failed");
    }
  }

  // Taille des points selon les visites prévues : un coup d'œil suffit pour voir où va l'effort.
  const points = useMemo(
    () => [
      ...targets.flatMap((tg) =>
        tg.lng !== null && tg.lat !== null
          ? [{ id: tg.id, lng: tg.lng, lat: tg.lat, radius: targetRadius(tg.goals.call) }]
          : [],
      ),
      ...(showOpps
        ? opportunities.flatMap((o) =>
            o.lng !== null && o.lat !== null
              ? [
                  {
                    id: `opp:${o.id}`,
                    lng: o.lng,
                    lat: o.lat,
                    radius: 6,
                    kind: "opportunity" as const,
                  },
                ]
              : [],
          )
        : []),
    ],
    [targets, opportunities, showOpps],
  );
  const targetById = useMemo(() => new Map(targets.map((tg) => [tg.id, tg])), [targets]);
  const oppById = useMemo(
    () => new Map(opportunities.map((o) => [`opp:${o.id}`, o])),
    [opportunities],
  );
  const pointDetails = (id: string) => {
    const tg = targetById.get(id);
    if (tg) {
      return (
        <>
          <p className="font-semibold">{tg.name}</p>
          <p className="text-foreground/60">
            {tg.specialty ?? "—"} · {tg.brick ?? "—"}
          </p>
          <p className="mt-1.5">{t("goals", tg.goals)}</p>
        </>
      );
    }
    const o = oppById.get(id);
    if (!o) return null;
    return (
      <>
        <p className="font-semibold">{o.name}</p>
        <p className="text-foreground/60">
          {o.specialty ?? "—"} · {o.brick ?? "—"}
        </p>
        <p className="mt-1.5 font-medium text-[#c2410c] dark:text-[#fb923c]">
          {t("opportunity", { value: o.value })}
        </p>
        {o.lastCalls > 0 && (
          <p className="text-foreground/60">{t("lastCalls", { count: o.lastCalls })}</p>
        )}
      </>
    );
  };
  const topSegment = segments.values[0];

  const selectedTargets = selected ? targets.filter((tg) => tg.brick === selected) : [];

  const details = (code: string) => {
    const b = byBrick.get(code);
    return (
      <>
        <p className="mb-1.5 font-mono font-semibold">{code}</p>
        {b ? (
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
            <dt className="text-foreground/60">{t("metric.planShare")}</dt>
            <dd className="text-right tabular-nums">{pct(b.plan.share)}</dd>
            <dt className="text-foreground/60">{t("metric.market")}</dt>
            <dd className="text-right tabular-nums">
              {b.market.share === null ? "—" : pct(b.market.share)}
            </dd>
            <dt className="text-foreground/60">{t("metric.gap")}</dt>
            <dd className="text-right tabular-nums">
              {b.market.share === null ? "—" : signed(b.plan.share - b.market.share)}
            </dd>
            <dt className="text-foreground/60">{t("metric.evolution")}</dt>
            <dd className="text-right tabular-nums">
              {b.market.evolution === null ? "—" : num(b.market.evolution)}
            </dd>
            <dt className="text-foreground/60">{t("metric.targets")}</dt>
            <dd className="text-right tabular-nums">{b.plan.targets}</dd>
            <dt className="text-foreground/60">{t("metric.interactions")}</dt>
            <dd className="text-right tabular-nums">{b.plan.interactions}</dd>
          </dl>
        ) : (
          <p className="text-foreground/60">{t("noActivity")}</p>
        )}
      </>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="radiogroup"
          aria-label={t("indicator")}
          className="flex flex-wrap gap-1 rounded-full border border-black/10 p-1 dark:border-white/15"
        >
          {INDICATORS.map((key) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={indicator === key}
              onClick={() => setIndicator(key)}
              className="rounded-full px-3 py-1.5 text-sm text-foreground/60 transition hover:text-foreground aria-checked:bg-foreground aria-checked:text-background"
            >
              {t(`indicators.${key}`)}
            </button>
          ))}
        </div>
        <p className="text-xs text-foreground/60">
          {t(`hints.${indicator}`, { cycle: referenceCycle ?? "—" })}
        </p>
      </div>

      <ul
        aria-label={t("legend")}
        className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-foreground/70"
      >
        {hasData ? (
          scale.legend.map((item, i) => (
            <li key={i} className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: item.color }} />
              {item.label}
            </li>
          ))
        ) : (
          <li className="font-medium text-foreground">
            {t("noDataFor", { indicator: t(`indicators.${indicator}`).toLowerCase() })}
          </li>
        )}
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: NO_DATA[theme] }} />
          {t("noData")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="flex items-end gap-0.5">
            <span className="h-2 w-2 rounded-full bg-foreground" />
            <span className="h-3 w-3 rounded-full bg-foreground" />
            <span className="h-4 w-4 rounded-full bg-foreground" />
          </span>
          {t("targetSize")}
        </li>
        {opportunities.length > 0 && (
          <li>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={showOpps}
                onChange={(e) => setShowOpps(e.target.checked)}
                className="accent-[#eb6834]"
              />
              <span className="h-3.5 w-3.5 rounded-full border-[2.5px] border-[#eb6834] dark:border-[#d95926]" />
              {t("opportunities", { value: opportunities[0].value })}
            </label>
          </li>
        )}
        {view === "france" && (
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-sm border border-foreground/20 bg-foreground/5" />
            {t("outsideSector")}
          </li>
        )}
        <li className="ml-auto">
          <div
            role="radiogroup"
            aria-label={t("view.label")}
            className="flex gap-0.5 rounded-full border border-black/10 p-0.5 dark:border-white/15"
          >
            {VIEWS.filter((v) => v !== "focus" || focusZones.length > 0).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => chooseView(v)}
                className="rounded-full px-3 py-1 text-xs text-foreground/60 transition hover:text-foreground aria-checked:bg-foreground aria-checked:text-background"
              >
                {v === "france" && franceState === "loading" ? "…" : t(`view.${v}`)}
              </button>
            ))}
          </div>
        </li>
      </ul>
      {franceState === "failed" && (
        <p role="alert" className="-mt-2 text-xs text-red-700 dark:text-red-400">
          {t("franceFailed")}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <UgaMap
          zones={mapZones}
          labels={labels}
          points={points}
          selected={selected}
          onSelect={setSelected}
          focus={focus}
          context={context}
          tooltip={details}
          pointTooltip={pointDetails}
          flyTo={flyTo}
          ariaLabel={t("aria")}
        />

        <aside className="rounded-2xl border bg-surface border-black/10 p-4 text-sm dark:border-white/10">
          {selected ? (
            <div className="flex flex-col gap-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1">{details(selected)}</div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label={t("close")}
                  className="rounded px-1.5 text-foreground/50 hover:bg-foreground/10"
                >
                  ✕
                </button>
              </div>
              <div>
                <h3 className="mb-2 font-medium">
                  {t("targetsIn", { count: selectedTargets.length })}
                </h3>
                <ul className="flex flex-col gap-2">
                  {selectedTargets.map((tg) => (
                    <li key={tg.id} className="rounded-lg bg-foreground/5 px-3 py-2">
                      <p className="font-medium">{tg.name}</p>
                      <p className="text-xs text-foreground/60">
                        {tg.specialty ?? "—"} · {t("goals", tg.goals)}
                      </p>
                    </li>
                  ))}
                </ul>
                {selectedTargets.length === 0 && (
                  <p className="text-foreground/60">{t("noTargetsHere")}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="font-medium">{t("panelTitle")}</p>
              {/* D'un coup d'œil : couverture du meilleur potentiel et opportunités */}
              {topSegment && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="inline-flex items-center gap-1.5 text-foreground/70">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: topSegment.color ?? "currentColor" }}
                      />
                      {t("coverage", { value: topSegment.value })}
                    </span>
                    <span className="text-2xl font-semibold tabular-nums">
                      {topSegment.targeted}
                      <span className="text-base text-foreground/50">/{topSegment.total}</span>
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-foreground/10">
                    <div
                      className="h-full rounded-full bg-[#2a78d6] dark:bg-[#3987e5]"
                      style={{
                        width: `${topSegment.total ? (topSegment.targeted / topSegment.total) * 100 : 0}%`,
                      }}
                    />
                  </div>
                </div>
              )}
              {opportunities.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-medium tracking-wide text-foreground/50 uppercase">
                    {t("toTarget", { count: opportunities.length })}
                  </p>
                  <ul className="flex flex-col gap-1.5">
                    {opportunities.slice(0, 5).map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          onClick={() => goTo(o.lng, o.lat)}
                          disabled={o.lng === null}
                          title={t("showOnMap")}
                          className="flex w-full items-center gap-2 rounded-lg bg-[#eb6834]/10 px-2.5 py-2 text-left transition hover:bg-[#eb6834]/20 disabled:cursor-default"
                        >
                          <span className="h-3 w-3 shrink-0 rounded-full border-2 border-[#eb6834]" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{o.name}</span>
                            <span className="block text-xs text-foreground/60">
                              {o.brick ?? "—"}
                              {o.lastCalls > 0 && <> · {t("lastCalls", { count: o.lastCalls })}</>}
                            </span>
                          </span>
                          {o.lng !== null && (
                            <span aria-hidden className="text-foreground/40">
                              ⌖
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {addHref && (
                    <Link
                      href={addHref}
                      className="rounded-full bg-foreground px-4 py-2 text-center text-sm font-medium text-background transition hover:opacity-90"
                    >
                      + {t("addTargets")}
                    </Link>
                  )}
                </div>
              ) : (
                topSegment && (
                  <p className="text-sm text-foreground/60">
                    {t("allCovered", { value: topSegment.value })}
                  </p>
                )
              )}
              <p className="text-xs text-foreground/50">{t("panelHint")}</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Rayon d'une cible selon ses visites prévues (aire proportionnelle, plafonnée). */
function targetRadius(calls: number) {
  return Math.min(14, 4 + 2.2 * Math.sqrt(Math.max(0, calls)));
}
