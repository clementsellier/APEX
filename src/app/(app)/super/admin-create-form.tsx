"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { createClientAdmin, type AdminFormState } from "./actions";

const INPUT =
  "h-9 rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none focus:border-indigo-500 dark:border-white/20";

/** Création d'un admin client par le super admin. */
export function AdminCreateForm({ clientId }: { clientId: string }) {
  const t = useTranslations("Super.clients.admins");
  const [state, action, pending] = useActionState<AdminFormState, FormData>(
    createClientAdmin.bind(null, clientId),
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <p className="text-sm font-medium">{t("create")}</p>
      <div className="flex flex-wrap gap-2">
        <input
          name="firstName"
          placeholder={t("firstName")}
          aria-label={t("firstName")}
          className={INPUT}
        />
        <input
          name="lastName"
          placeholder={t("lastName")}
          aria-label={t("lastName")}
          className={INPUT}
        />
        <input
          name="email"
          type="email"
          placeholder={t("email")}
          aria-label={t("email")}
          className={`${INPUT} min-w-64`}
        />
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-foreground px-4 text-sm font-medium text-background disabled:opacity-60"
        >
          {pending ? "…" : t("submit")}
        </button>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {t(`errors.${state.error}`)}
        </p>
      )}
      {state.tempPassword && (
        <p
          role="status"
          className="rounded-lg bg-green-500/10 px-3 py-2 text-sm text-green-800 dark:text-green-300"
        >
          {t("created")} <span className="font-mono">{state.email}</span> ·{" "}
          <span className="font-mono font-semibold select-all">{state.tempPassword}</span>
        </p>
      )}
    </form>
  );
}
