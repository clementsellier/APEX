"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { saveClient, type ClientField, type ClientFormState } from "./actions";

const INPUT =
  "h-10 rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-white/20 [&>option]:bg-background";

export type ClientValues = Record<ClientField, string>;

/** Fiche client : création (identifiant libre) ou modification (identifiant figé). */
export function ClientForm({
  clientId,
  initial,
}: {
  clientId: string | null;
  initial?: ClientValues;
}) {
  const t = useTranslations("Super.clients");
  const [state, action, pending] = useActionState<ClientFormState, FormData>(
    saveClient.bind(null, clientId),
    {},
  );
  const values = { ...initial, ...state.values } as Partial<ClientValues>;
  const err = (f: ClientField | "form") =>
    state.errors?.[f] ? t(`errors.${state.errors[f]}`) : null;

  const field = (name: Exclude<ClientField, "status" | "id">, wide = false) => (
    <label className={`flex flex-col gap-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="text-sm font-medium">
        {t(`field.${name}`)}
        {name === "name" && " *"}
      </span>
      <input name={name} defaultValue={values[name] ?? ""} className={INPUT} />
      {err(name) && <span className="text-xs text-red-700 dark:text-red-400">{err(name)}</span>}
    </label>
  );

  return (
    <form action={action} className="flex max-w-3xl flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("field.id")} *</span>
          <input
            name="id"
            defaultValue={clientId ?? values.id ?? ""}
            readOnly={!!clientId}
            className={`${INPUT} font-mono uppercase ${clientId ? "text-foreground/60" : ""}`}
          />
          <span
            className={`text-xs ${err("id") ? "text-red-700 dark:text-red-400" : "text-foreground/50"}`}
          >
            {err("id") ?? t("hint.id")}
          </span>
        </label>
        {field("name")}
        {field("addressLine1")}
        {field("addressLine2")}
        {field("postalCode")}
        {field("city")}
        {field("country")}
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("field.status")}</span>
          <select name="status" defaultValue={values.status || "ACTIVE"} className={INPUT}>
            <option value="ACTIVE">{t("status.ACTIVE")}</option>
            <option value="INACTIVE">{t("status.INACTIVE")}</option>
          </select>
          <span className="text-xs text-foreground/50">{t("hint.status")}</span>
        </label>
      </div>
      {err("form") && (
        <p
          role="alert"
          className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
        >
          {err("form")}
        </p>
      )}
      {state.ok && (
        <p
          role="status"
          className="rounded-lg bg-green-500/10 px-3 py-2 text-sm text-green-800 dark:text-green-300"
        >
          ✓ {t("saved")}
        </p>
      )}
      <div>
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-foreground px-5 py-2.5 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-60"
        >
          {pending ? t("saving") : t("save")}
        </button>
      </div>
    </form>
  );
}
