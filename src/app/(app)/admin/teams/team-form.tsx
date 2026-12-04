"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { createTeam, deleteTeam, updateTeam, type TeamFormState } from "./actions";

const INPUT =
  "h-10 w-full rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-white/20";

/** Création d'une équipe. */
export function TeamForm() {
  const t = useTranslations("Admin.teams");
  const [state, action, pending] = useActionState(createTeam, {});
  // Après une création réussie, on vide le formulaire en le recréant.
  const [formKey, setFormKey] = useState(0);
  const [lastOk, setLastOk] = useState<TeamFormState | null>(null);
  if (state.ok && state !== lastOk) {
    setLastOk(state);
    setFormKey((k) => k + 1);
  }

  return (
    <form
      key={formKey}
      action={action}
      className="grid gap-4 rounded-2xl border bg-surface border-black/10 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end dark:border-white/10"
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("field.name")}</span>
        <input
          name="name"
          required
          defaultValue={state.values?.name}
          placeholder="FRONCO"
          className={INPUT}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("field.bu")}</span>
        <input
          name="bu"
          defaultValue={state.values?.bu}
          placeholder={t("hint.bu")}
          className={INPUT}
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="h-10 rounded-full bg-foreground px-5 text-sm font-medium whitespace-nowrap text-background transition hover:opacity-90 disabled:opacity-60"
      >
        {pending ? "…" : `+ ${t("create")}`}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-red-700 sm:col-span-3 dark:text-red-400">
          {t(`errors.${state.error}`)}
        </p>
      )}
    </form>
  );
}

/** Ligne du tableau : libellés modifiables sur place, suppression si l'équipe n'est pas utilisée. */
export function TeamRow({ name, bu, users }: { name: string; bu: string; users: number }) {
  const t = useTranslations("Admin.teams");
  const [state, action, pending] = useActionState(updateTeam.bind(null, name), {});
  const [error, setError] = useState<TeamFormState["error"]>();
  const formId = `team-${name}`;

  async function remove() {
    if (!window.confirm(t("confirmDelete", { name }))) return;
    setError((await deleteTeam(name)).error);
  }

  const shown = error ?? state.error;
  return (
    <tr className="border-t border-black/5 align-top dark:border-white/10">
      <td className="px-4 py-2">
        <input
          form={formId}
          name="name"
          defaultValue={state.values?.name ?? name}
          aria-label={t("field.name")}
          className={`${INPUT} font-medium`}
        />
        {shown && (
          <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">
            {t(`errors.${shown}`)}
          </p>
        )}
      </td>
      <td className="px-4 py-2">
        <input
          form={formId}
          name="bu"
          defaultValue={state.values?.bu ?? bu}
          aria-label={t("field.bu")}
          placeholder={t("hint.bu")}
          className={INPUT}
        />
      </td>
      <td className="px-4 py-2 text-right leading-10 tabular-nums">{users}</td>
      <td className="px-4 py-2 text-right whitespace-nowrap">
        <Link
          href={`/admin/teams/${encodeURIComponent(name)}`}
          className="mr-1 inline-flex h-10 items-center rounded-full px-3 text-sm text-indigo-700 transition hover:bg-indigo-500/10 dark:text-indigo-300"
        >
          {t("configure")}
        </Link>
        <form id={formId} action={action} className="inline">
          <button
            type="submit"
            disabled={pending}
            className="h-10 rounded-full border border-black/15 px-4 text-sm transition hover:bg-foreground/5 disabled:opacity-60 dark:border-white/20"
          >
            {pending ? "…" : t("save")}
          </button>
        </form>
        <button
          type="button"
          onClick={remove}
          disabled={users > 0}
          title={users > 0 ? t("errors.hasUsers") : undefined}
          className="ml-1 h-10 rounded-full px-3 text-sm text-red-700 transition hover:bg-red-500/10 disabled:opacity-40 dark:text-red-400"
        >
          {t("delete")}
        </button>
      </td>
    </tr>
  );
}
