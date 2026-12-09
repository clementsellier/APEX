"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { postPlanComment } from "@/app/(app)/plan-comment-actions";

/** Zone de saisie d'un message dans la discussion du plan. */
export function CommentForm({ planId, placeholder }: { planId: string; placeholder: string }) {
  const t = useTranslations("Discussion");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setFailed(false);
    const result = await postPlanComment({ planId, comment: text }).catch(() => ({ ok: false }));
    setBusy(false);
    if (result.ok) setText("");
    else setFailed(true);
  }

  return (
    <form onSubmit={send} className="mt-4 flex flex-col gap-2">
      <label htmlFor="plan-comment" className="sr-only">
        {t("label")}
      </label>
      <textarea
        id="plan-comment"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send(e);
        }}
        maxLength={1000}
        rows={2}
        placeholder={placeholder}
        className="w-full resize-none rounded-xl border border-black/10 bg-background p-3 text-sm outline-none focus:border-sky-500/60 dark:border-white/15"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-foreground/50">{t("hint")}</p>
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="rounded-full bg-gradient-to-r from-sky-500 to-indigo-500 px-5 py-2 text-sm font-medium text-white shadow-sm transition hover:opacity-90 active:scale-95 disabled:opacity-40"
        >
          {busy ? t("sending") : t("send")}
        </button>
      </div>
      {failed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {t("failed")}
        </p>
      )}
    </form>
  );
}
