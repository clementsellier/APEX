"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { changePassword, type AccountState } from "./actions";

const INPUT =
  "mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm outline-none focus:border-sky-500/60 dark:border-white/15";

/** Changement du mot de passe du compte connecté. */
export function PasswordForm({ minLength, disabled }: { minLength: number; disabled: boolean }) {
  const t = useTranslations("Account");
  const [state, action, pending] = useActionState<AccountState, FormData>(changePassword, {});

  return (
    // La clé recrée le formulaire après un succès : les champs se vident.
    <form key={state.ok ? "done" : "edit"} action={action} className="flex flex-col gap-4">
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium">
          {t("currentPassword")}
          <input
            name="currentPassword"
            type="password"
            required
            autoComplete="current-password"
            className={INPUT}
          />
        </label>
        <label className="text-sm font-medium">
          {t("newPassword")}
          <input
            name="newPassword"
            type="password"
            required
            minLength={minLength}
            autoComplete="new-password"
            className={INPUT}
          />
        </label>
        <label className="text-sm font-medium">
          {t("confirmPassword")}
          <input
            name="confirm"
            type="password"
            required
            minLength={minLength}
            autoComplete="new-password"
            className={INPUT}
          />
        </label>
      </fieldset>
      <p className="text-xs text-foreground/50">{t("passwordHint", { min: minLength })}</p>
      <div className="flex items-center justify-end gap-3">
        {state.ok && (
          <p className="text-sm text-green-700 dark:text-green-400">{t("passwordChanged")}</p>
        )}
        {state.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {t(`errors.${state.error}`, { min: minLength })}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || disabled}
          className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition hover:opacity-90 active:scale-95 disabled:opacity-40"
        >
          {pending ? "…" : t("changePassword")}
        </button>
      </div>
    </form>
  );
}
