"use client";

import { useActionState, useState } from "react";
import { useTranslations } from "next-intl";
import { startImpersonation, type ImpersonationState } from "@/app/(app)/impersonation-actions";
import { MAX_REASON } from "@/lib/impersonation-limits";

/** Bouton « Se connecter en tant que… » : demande un motif (journalisé) avant la bascule. */
export function ImpersonateForm({ targetId, targetName }: { targetId: string; targetName: string }) {
  const t = useTranslations("Impersonation");
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<ImpersonationState, FormData>(
    startImpersonation.bind(null, targetId),
    {},
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full border border-black/15 px-3 py-1 text-xs whitespace-nowrap transition hover:bg-foreground/5 dark:border-white/20"
      >
        {t("open")}
      </button>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-2 text-left">
      <p className="text-sm font-medium">{t("title", { name: targetName })}</p>
      <p className="text-xs text-foreground/60">{t("intro")}</p>
      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium">{t("reason")}</span>
        <input
          name="reason"
          required
          minLength={5}
          maxLength={MAX_REASON}
          autoFocus
          placeholder={t("reasonPlaceholder")}
          className="rounded-lg border border-black/15 bg-surface px-2.5 py-1.5 text-sm dark:border-white/20"
        />
      </label>
      {state.error && (
        <p role="alert" className="text-xs text-red-700 dark:text-red-400">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-full bg-foreground px-3 py-1 text-xs font-medium text-background disabled:opacity-50"
        >
          {pending ? "…" : t("submit")}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-full px-3 py-1 text-xs text-foreground/60 hover:text-foreground"
        >
          {t("cancel")}
        </button>
      </div>
    </form>
  );
}
