"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { setTheoreticalGoal } from "./actions";

/** Saisie sur place de l'objectif théorique de visites, enregistrée en quittant le champ. */
export function TheoreticalGoal({ planId, value }: { planId: string; value: number | null }) {
  const t = useTranslations("Admin.plans");
  const [saved, setSaved] = useState(value === null ? "" : String(value));
  const [draft, setDraft] = useState(saved);
  const [status, setStatus] = useState<"idle" | "ok" | "error">("idle");
  const [pending, startTransition] = useTransition();
  const invalid = draft.trim() !== "" && !/^\d+$/.test(draft.trim());

  function save() {
    if (draft.trim() === saved || invalid) return;
    startTransition(async () => {
      const r = await setTheoreticalGoal(planId, draft).catch(() => ({ ok: false }));
      setStatus(r.ok ? "ok" : "error");
      if (r.ok) setSaved(draft.trim());
    });
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        type="text"
        inputMode="numeric"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          setStatus("idle");
        }}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        aria-label={t("col.theoretical")}
        aria-invalid={invalid || status === "error"}
        placeholder="—"
        className="h-8 w-20 rounded-md border border-black/15 bg-transparent px-2 text-right text-sm tabular-nums outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 aria-invalid:border-red-500 dark:border-white/20"
      />
      <span aria-live="polite" className="w-3 text-xs">
        {pending ? "…" : status === "ok" ? "✓" : status === "error" ? "!" : ""}
      </span>
    </span>
  );
}
