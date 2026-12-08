"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { saveTeamCosts, type TeamCostsState } from "../actions";

export type TeamCosts = {
  dayCost: number | null;
  callsPerDay: number | null;
  evtAttCost: number | null;
  aemailCost: number | null;
};

const FIELDS = [
  { name: "dayCost", unit: "€", step: "1" },
  { name: "callsPerDay", unit: "", step: "0.1" },
  { name: "evtAttCost", unit: "€", step: "1" },
  { name: "aemailCost", unit: "€", step: "1" },
] as const;

/** Coûts de l'équipe : servent à chiffrer ses plans dans la vue coûts. */
export function TeamCostsForm({ team, costs }: { team: string; costs: TeamCosts }) {
  const t = useTranslations("Admin.teams.costs");
  const [state, action, pending] = useActionState<TeamCostsState, FormData>(
    saveTeamCosts.bind(null, team),
    {},
  );

  return (
    <section className="rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <h2 className="font-medium">{t("title")}</h2>
      <p className="mt-1 text-sm text-foreground/60">{t("intro")}</p>
      <form action={action} className="mt-4 flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map(({ name, unit, step }) => (
            <label key={name} className="text-sm">
              <span className="block font-medium">{t(`${name}.label`)}</span>
              <span className="mt-1 flex items-center gap-2">
                <input
                  name={name}
                  type="number"
                  min="0"
                  step={step}
                  inputMode="decimal"
                  defaultValue={costs[name] ?? ""}
                  className="w-full rounded-lg border border-black/10 bg-background px-3 py-2 tabular-nums dark:border-white/15"
                />
                {unit && <span className="text-foreground/60">{unit}</span>}
              </span>
              <span className="mt-1 block text-xs text-foreground/50">{t(`${name}.hint`)}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-end gap-3">
          {state.ok && <p className="text-sm text-green-700 dark:text-green-400">{t("saved")}</p>}
          {state.error && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {t(state.error)}
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {pending ? "…" : t("save")}
          </button>
        </div>
      </form>
    </section>
  );
}
