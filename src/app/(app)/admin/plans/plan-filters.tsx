"use client";

import { useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

/** Choix de l'équipe et du cycle, reflétés dans l'URL. */
export function PlanFilters({
  team,
  cycle,
  teams,
  cycles,
}: {
  team: string;
  cycle: string;
  teams: { name: string; bu: string | null }[];
  cycles: { id: string; code: string; label: string | null }[];
}) {
  const t = useTranslations("Admin.plans");
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  function apply(next: { team?: string; cycle?: string }) {
    const params = new URLSearchParams();
    const merged = { team, cycle, ...next };
    if (merged.team) params.set("team", merged.team);
    if (merged.cycle) params.set("cycle", merged.cycle);
    startTransition(() => router.replace(`${pathname}?${params}`));
  }

  const field =
    "h-10 min-w-48 rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none focus:border-foreground/40 dark:border-white/20 [&>option]:bg-background";

  return (
    <div className={`flex flex-wrap gap-4 transition-opacity ${pending ? "opacity-60" : ""}`}>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">{t("team")}</span>
        <select value={team} onChange={(e) => apply({ team: e.target.value })} className={field}>
          <option value="">{t("chooseTeam")}</option>
          {teams.map((tm) => (
            <option key={tm.name} value={tm.name}>
              {tm.bu ? `${tm.name} · ${tm.bu}` : tm.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">{t("cycle")}</span>
        <select value={cycle} onChange={(e) => apply({ cycle: e.target.value })} className={field}>
          <option value="">{t("chooseCycle")}</option>
          {cycles.map((c) => (
            <option key={c.id} value={c.code}>
              {c.label ? `${c.code} · ${c.label}` : c.code}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
