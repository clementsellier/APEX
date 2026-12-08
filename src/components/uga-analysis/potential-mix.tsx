"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

export type MixClass = { value: string; doctors: number; planned: number };

// Rampe ordinale bleue (potentiel ordonné) : le plus fort potentiel est le plus foncé en clair,
// le plus lumineux en sombre. Au-delà de trois classes, le reste est regroupé ; gris = non qualifié.
const RAMP = [
  "bg-[#0f4a96] dark:bg-[#9dc8f7]",
  "bg-[#257de0] dark:bg-[#519ced]",
  "bg-[#84b9f3] dark:bg-[#1b64be]",
];
// Couleur du pourcentage écrit dans chaque segment, lisible sur son fond.
const RAMP_TEXT = ["text-white dark:text-black", "text-white dark:text-black", "text-black dark:text-white"];
const REST = "bg-foreground/25";

/**
 * Répartition par classe de potentiel : des médecins du client et des visites planifiées.
 * Deux barres empilées à 100 % : si les visites suivent le potentiel, les segments foncés
 * sont plus larges en bas qu'en haut.
 */
export function PotentialMix({
  classes,
  doctors,
  planned,
  label,
}: {
  classes: MixClass[];
  doctors: number;
  planned: number;
  label: string | null;
}) {
  const t = useTranslations("Analysis.mix");
  const format = useFormatter();
  const [hover, setHover] = useState<string | null>(null);
  const pct = (v: number) => format.number(v, { style: "percent", maximumFractionDigits: 0 });

  const main = classes.slice(0, RAMP.length);
  const others = classes.slice(RAMP.length);
  const segments = [
    ...main.map((c, i) => ({ key: c.value, name: c.value, color: RAMP[i], ink: RAMP_TEXT[i], doctors: c.doctors, planned: c.planned })),
    ...(others.length
      ? [
          {
            key: "__others",
            name: t("others"),
            color: REST,
            ink: "text-foreground",
            doctors: others.reduce((s, c) => s + c.doctors, 0),
            planned: others.reduce((s, c) => s + c.planned, 0),
          },
        ]
      : []),
  ];
  const qualifiedDoctors = segments.reduce((s, c) => s + c.doctors, 0);
  const qualifiedPlanned = segments.reduce((s, c) => s + c.planned, 0);
  segments.push({
    key: "__none",
    name: t("none"),
    color: "bg-foreground/10",
    ink: "text-foreground",
    doctors: Math.max(0, doctors - qualifiedDoctors),
    planned: Math.max(0, planned - qualifiedPlanned),
  });

  if (!label || classes.length === 0) return <p className="text-sm text-foreground/60">{t("empty")}</p>;

  const bars = [
    { key: "doctors" as const, title: t("doctors"), total: doctors },
    { key: "planned" as const, title: t("planned"), total: planned },
  ];

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-wrap gap-4 text-sm text-foreground/70" aria-label={t("legend", { label })}>
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 rounded-sm ${s.color}`} />
            {s.name}
          </li>
        ))}
      </ul>
      {bars.map((b) => (
        <div key={b.key}>
          <div className="mb-1.5 flex justify-between text-sm">
            <span>{b.title}</span>
            <span className="tabular-nums text-foreground/60">{format.number(b.total)}</span>
          </div>
          <div className="flex h-7 gap-[2px] overflow-hidden rounded-[4px]">
            {segments
              .filter((s) => s[b.key] > 0)
              .map((s) => {
                const share = b.total > 0 ? s[b.key] / b.total : 0;
                return (
                  <div
                    key={s.key}
                    tabIndex={0}
                    onMouseEnter={() => setHover(s.key)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(s.key)}
                    onBlur={() => setHover(null)}
                    title={`${s.name} : ${s[b.key]} (${pct(share)})`}
                    className={`flex items-center justify-center text-xs font-medium outline-none transition-opacity ${s.ink} ${s.color} ${hover && hover !== s.key ? "opacity-40" : ""}`}
                    style={{ width: `${share * 100}%` }}
                  >
                    {share >= 0.1 && <span className="tabular-nums">{pct(share)}</span>}
                  </div>
                );
              })}
          </div>
        </div>
      ))}
      <p className="text-xs text-foreground/50">{t("note", { label })}</p>
    </div>
  );
}
