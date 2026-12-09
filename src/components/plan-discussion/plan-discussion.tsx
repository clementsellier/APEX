import { getFormatter, getTranslations } from "next-intl/server";
import type { HistoryEvent } from "@/lib/plan-workflow";
import { CommentForm } from "./comment-form";

const TAGS: Partial<Record<HistoryEvent["action"], string>> = {
  SUBMITTED: "bg-indigo-500/15 text-indigo-800 dark:text-indigo-200",
  RETURNED: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  VALIDATED: "bg-green-500/15 text-green-800 dark:text-green-200",
};

/**
 * Discussion du plan entre le délégué et son manager : commentaires d'envoi, de renvoi
 * et de validation, plus les messages échangés à tout moment. Du plus ancien au plus récent.
 * `viewerId` place les messages de la personne connectée à droite ; sans `planId`, lecture seule.
 */
export async function PlanDiscussion({
  history,
  viewerId,
  planId,
  audience,
}: {
  history: HistoryEvent[];
  viewerId: string;
  planId?: string;
  audience: "field" | "manager" | "readOnly";
}) {
  // La création n'est pas un échange (commentaire technique de l'admin) : on l'écarte.
  const messages = history.filter((e) => e.comment && e.action !== "CREATED").reverse();
  if (!planId && messages.length === 0) return null;
  const [t, tWorkflow, format] = await Promise.all([
    getTranslations("Discussion"),
    getTranslations("Workflow"),
    getFormatter(),
  ]);

  return (
    <section className="rounded-2xl border border-sky-500/25 bg-gradient-to-b from-sky-500/5 to-transparent p-5">
      <h2 className="flex items-center gap-2 text-lg font-medium">
        <span aria-hidden>💬</span>
        {t("title")}
        {messages.length > 0 && (
          <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-xs text-sky-800 tabular-nums dark:text-sky-200">
            {messages.length}
          </span>
        )}
      </h2>
      <p className="mt-1 text-sm text-foreground/60">{t(`intro.${audience}`)}</p>

      {messages.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/50 italic">{t("empty")}</p>
      ) : (
        <ol className="mt-4 flex flex-col gap-3">
          {messages.map((m) => {
            const mine = m.actorId === viewerId;
            return (
              <li key={m.id} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground/60">
                  <span className="font-medium text-foreground/80">
                    {mine ? t("you") : m.actor}
                  </span>
                  <span>
                    {format.dateTime(m.date, { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  {TAGS[m.action] && (
                    <span className={`rounded-full px-2 py-0.5 ${TAGS[m.action]}`}>
                      {tWorkflow(`action.${m.action}`)}
                    </span>
                  )}
                </p>
                <p
                  className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-line ${
                    mine
                      ? "rounded-br-sm bg-gradient-to-br from-sky-500 to-indigo-500 text-white"
                      : "rounded-bl-sm bg-foreground/[0.06]"
                  }`}
                >
                  {m.comment}
                </p>
              </li>
            );
          })}
        </ol>
      )}

      {planId && <CommentForm planId={planId} placeholder={t(`placeholder.${audience}`)} />}
    </section>
  );
}
