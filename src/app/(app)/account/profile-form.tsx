"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { updateProfile, type AccountState } from "./actions";

const INPUT =
  "mt-1 w-full rounded-lg border border-black/10 bg-background px-3 py-2 text-sm outline-none focus:border-sky-500/60 dark:border-white/15";

/** Nom, prénom et e-mail du compte connecté. */
export function ProfileForm({
  firstName,
  lastName,
  email,
  disabled,
}: {
  firstName: string;
  lastName: string;
  email: string;
  disabled: boolean;
}) {
  const t = useTranslations("Account");
  const [state, action, pending] = useActionState<AccountState, FormData>(updateProfile, {});
  const [newEmail, setNewEmail] = useState(email);
  const emailChanged = newEmail.trim().toLowerCase() !== email;

  return (
    <form action={action} className="flex flex-col gap-4">
      <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          {t("firstName")}
          <input name="firstName" required defaultValue={firstName} className={INPUT} />
        </label>
        <label className="text-sm font-medium">
          {t("lastName")}
          <input name="lastName" required defaultValue={lastName} className={INPUT} />
        </label>
        <label className="text-sm font-medium sm:col-span-2">
          {t("email")}
          <input
            name="email"
            type="email"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            className={INPUT}
          />
          <span className="mt-1 block text-xs font-normal text-foreground/50">{t("emailHint")}</span>
        </label>
        {emailChanged && (
          <label className="text-sm font-medium sm:col-span-2">
            {t("currentPassword")}
            <input
              name="currentPassword"
              type="password"
              required
              autoComplete="current-password"
              className={INPUT}
            />
            <span className="mt-1 block text-xs font-normal text-foreground/50">
              {t("emailPasswordHint")}
            </span>
          </label>
        )}
      </fieldset>
      <div className="flex items-center justify-end gap-3">
        {state.ok && <p className="text-sm text-green-700 dark:text-green-400">{t("saved")}</p>}
        {state.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {t(`errors.${state.error}`)}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || disabled}
          className="rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-5 py-2 text-sm font-medium text-white shadow-sm transition hover:opacity-90 active:scale-95 disabled:opacity-40"
        >
          {pending ? "…" : t("save")}
        </button>
      </div>
    </form>
  );
}
