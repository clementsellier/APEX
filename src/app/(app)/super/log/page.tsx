import { Suspense } from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/dal";
import { db } from "@/lib/db";

// Journal des connexions « en tant que » (toutes, admins client compris).
export default function LogPage() {
  return (
    <Suspense>
      <LogContent />
    </Suspense>
  );
}

async function LogContent() {
  await requireRole("SUPER_ADMIN");
  const [entries, t, format] = await Promise.all([
    db.impersonation.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        reason: true,
        createdAt: true,
        startedAt: true,
        endedAt: true,
        actor: { select: { firstName: true, lastName: true, role: true } },
        target: { select: { firstName: true, lastName: true, email: true, clientId: true } },
      },
    }),
    getTranslations(),
    getFormatter(),
  ]);
  const date = (d: Date) => format.dateTime(d, { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("Super.log.title")}</h1>
        <p className="text-sm text-foreground/60">{t("Super.log.intro")}</p>
      </div>
      {entries.length === 0 ? (
        <p className="text-sm text-foreground/60">{t("Super.log.empty")}</p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
          <table className="w-full text-left text-sm">
            <thead className="bg-foreground/5 text-foreground/60">
              <tr>
                {(["date", "actor", "target", "reason", "duration"] as const).map((c) => (
                  <th key={c} className="px-4 py-2.5 font-medium">
                    {t(`Super.log.col.${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id} className="border-t border-black/5 align-top dark:border-white/10">
                  <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                    {date(e.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    {e.actor.firstName} {e.actor.lastName}
                    <span className="block text-xs text-foreground/50">
                      {t(`Roles.${e.actor.role}`)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    {e.target.firstName} {e.target.lastName}
                    <span className="block text-xs text-foreground/50">
                      {e.target.email} · {e.target.clientId ?? "—"}
                    </span>
                  </td>
                  <td className="max-w-80 px-4 py-2.5 text-foreground/80">{e.reason}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap text-foreground/70 tabular-nums">
                    {!e.startedAt
                      ? t("Super.log.notStarted")
                      : e.endedAt
                        ? date(e.endedAt)
                        : t("Super.log.ongoing")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
