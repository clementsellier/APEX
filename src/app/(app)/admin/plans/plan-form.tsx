"use client";

import { startTransition, useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { createPlan, type PlanField, type PlanFormState } from "./actions";

export type OwnerOption = {
  id: string;
  name: string;
  team: string | null;
  territory: string | null;
};

/**
 * Création d'un plan de cycle à l'unité. Le territoire et le nom se pré-remplissent d'après le
 * délégué choisi (secteur principal, « cycle-équipe-secteur »), et restent modifiables.
 */
export function PlanForm({
  cycles,
  owners,
  territories,
  defaultCycleId,
}: {
  cycles: { id: string; code: string }[];
  owners: OwnerOption[];
  territories: string[];
  defaultCycleId: string;
}) {
  const t = useTranslations("Admin.plans.create");
  const [state, formAction, pending] = useActionState<PlanFormState, FormData>(createPlan, {});
  const [cycleId, setCycleId] = useState(defaultCycleId);
  const [ownerId, setOwnerId] = useState("");
  const [territory, setTerritory] = useState("");
  const [name, setName] = useState("");
  // Après une création réussie, on vide le formulaire.
  const [lastOk, setLastOk] = useState<PlanFormState | null>(null);
  if (state.ok && state !== lastOk) {
    setLastOk(state);
    setOwnerId("");
    setTerritory("");
    setName("");
  }

  const suggest = (cycle: string, owner: string, terr: string) => {
    const code = cycles.find((c) => c.id === cycle)?.code;
    const team = owners.find((o) => o.id === owner)?.team;
    return code && terr ? [code, team, terr].filter(Boolean).join("-") : "";
  };
  // Le nom suit la proposition tant que l'administrateur ne l'a pas modifié lui-même.
  const follows = (n: string) => !n || n === suggest(cycleId, ownerId, territory);

  function pickOwner(id: string) {
    const terr = owners.find((o) => o.id === id)?.territory ?? territory;
    if (follows(name)) setName(suggest(cycleId, id, terr));
    setOwnerId(id);
    setTerritory(terr);
  }
  function pickTerritory(terr: string) {
    if (follows(name)) setName(suggest(cycleId, ownerId, terr));
    setTerritory(terr);
  }
  function pickCycle(id: string) {
    if (follows(name)) setName(suggest(id, ownerId, territory));
    setCycleId(id);
  }

  const errors = state.ok ? {} : (state.errors ?? {});
  const err = (field: PlanField | "form") => (errors[field] ? t(`errors.${errors[field]}`) : null);

  return (
    <details
      className="group rounded-2xl border bg-surface border-black/10 dark:border-white/10"
      open={!!state.errors || !!state.ok}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3 font-medium">
        <span>+ {t("title")}</span>
        <span className="text-xs font-normal text-foreground/50 group-open:hidden">
          {t("hint")}
        </span>
      </summary>
      <form
        // Envoi sans la réinitialisation automatique du formulaire par React : après une erreur,
        // les choix (délégué, territoire) restent affichés.
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
        noValidate
        className="grid gap-4 border-t border-black/5 p-5 sm:grid-cols-2 lg:grid-cols-[8rem_1fr_9rem_1fr_9rem_auto] lg:items-start dark:border-white/10"
      >
        <Field label={t("field.cycleId")} error={err("cycleId")}>
          <select
            name="cycleId"
            value={cycleId}
            onChange={(e) => pickCycle(e.target.value)}
            className={INPUT}
          >
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("field.ownerId")} error={err("ownerId")}>
          <select
            name="ownerId"
            value={ownerId}
            onChange={(e) => pickOwner(e.target.value)}
            className={INPUT}
          >
            <option value="">{t("chooseOwner")}</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.territory ? ` · ${o.territory}` : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("field.territory")} error={err("territory")}>
          <select
            name="territory"
            value={territory}
            onChange={(e) => pickTerritory(e.target.value)}
            className={INPUT}
          >
            <option value="">—</option>
            {territories.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("field.name")} error={err("name")}>
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={`${INPUT} font-mono`}
          />
        </Field>
        <Field label={t("field.theoreticalGoalCall")} error={err("theoreticalGoalCall")}>
          <input
            name="theoreticalGoalCall"
            inputMode="numeric"
            defaultValue={state.values?.theoreticalGoalCall}
            key={state.ok ? `ok-${state.created}` : "form"}
            className={`${INPUT} text-right tabular-nums`}
          />
        </Field>
        <div className="lg:pt-6">
          <button
            type="submit"
            disabled={pending}
            className="h-10 rounded-full bg-foreground px-5 text-sm font-medium whitespace-nowrap text-background transition hover:opacity-90 disabled:opacity-60"
          >
            {pending ? "…" : t("submit")}
          </button>
        </div>
        {err("form") && (
          <p
            role="alert"
            className="text-sm text-red-700 sm:col-span-2 lg:col-span-6 dark:text-red-400"
          >
            {err("form")}
          </p>
        )}
        {state.ok && (
          <p
            role="status"
            className="text-sm text-green-800 sm:col-span-2 lg:col-span-6 dark:text-green-300"
          >
            ✓ {t("created", { name: state.created ?? "" })}
          </p>
        )}
      </form>
    </details>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {error && <span className="text-xs text-red-700 dark:text-red-400">{error}</span>}
    </label>
  );
}

const INPUT =
  "h-10 w-full rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-white/20 [&>option]:bg-background";
