"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { createTeam, deleteTeam, updateTeam, type TeamFormState } from "./actions";

const INPUT =
  "h-10 w-full rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-white/20";

const NEW = "__new__";

/**
 * Choix de la BU : liste déroulante des BU déjà utilisées par le client, ou saisie d'une nouvelle
 * (option « Nouvelle BU… », qui remplace la liste par un champ texte).
 */
function BuSelect({
  options,
  defaultValue,
  form,
}: {
  options: string[];
  defaultValue: string;
  form?: string;
}) {
  const t = useTranslations("Admin.teams");
  const [custom, setCustom] = useState(false);
  const [value, setValue] = useState(defaultValue);
  if (custom) {
    return (
      <div className="flex gap-1">
        <input
          form={form}
          name="bu"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={t("field.bu")}
          placeholder={t("hint.bu")}
          className={INPUT}
        />
        <button
          type="button"
          onClick={() => {
            setCustom(false);
            setValue(defaultValue);
          }}
          title={t("bu.backToList")}
          aria-label={t("bu.backToList")}
          className="h-10 shrink-0 rounded-full px-3 text-sm text-foreground/60 transition hover:bg-foreground/10"
        >
          ✕
        </button>
      </div>
    );
  }
  // La valeur actuelle reste proposée même si elle n'est plus utilisée ailleurs.
  const list = [...new Set([...options, ...(defaultValue ? [defaultValue] : [])])].sort((a, b) =>
    a.localeCompare(b),
  );
  return (
    <select
      form={form}
      name="bu"
      value={value}
      onChange={(e) => {
        if (e.target.value === NEW) {
          setCustom(true);
          setValue("");
        } else setValue(e.target.value);
      }}
      aria-label={t("field.bu")}
      className={`${INPUT} [&>option]:bg-background`}
    >
      <option value="">{t("bu.none")}</option>
      {list.map((bu) => (
        <option key={bu} value={bu}>
          {bu}
        </option>
      ))}
      <option value={NEW}>{t("bu.new")}</option>
    </select>
  );
}

/** Création d'une équipe. */
export function TeamForm({ buOptions }: { buOptions: string[] }) {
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
        <BuSelect options={buOptions} defaultValue={state.values?.bu ?? ""} />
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
export function TeamRow({
  name,
  bu,
  users,
  buOptions,
}: {
  name: string;
  bu: string;
  users: number;
  buOptions: string[];
}) {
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
        <BuSelect form={formId} options={buOptions} defaultValue={state.values?.bu ?? bu} />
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
