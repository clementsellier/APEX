import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/dal";
import { db } from "@/lib/db";

// Liste des clients (laboratoires).
export default function ClientsPage() {
  return (
    <Suspense>
      <ClientsContent />
    </Suspense>
  );
}

async function ClientsContent() {
  await requireRole("SUPER_ADMIN");
  const [clients, admins, t] = await Promise.all([
    db.client.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        country: true,
        city: true,
        status: true,
        _count: { select: { users: true } },
      },
    }),
    db.user.groupBy({
      by: ["clientId"],
      where: { role: "CLIENT_ADMIN", status: "ACTIVE" },
      _count: { _all: true },
    }),
    getTranslations("Super.clients"),
  ]);
  const adminCount = new Map(admins.map((a) => [a.clientId, a._count._all]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t("title")}</h1>
          <p className="text-sm text-foreground/60">{t("intro")}</p>
        </div>
        <Link
          href="/super/clients/new"
          className="rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background hover:opacity-90"
        >
          + {t("new")}
        </Link>
      </div>
      <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-foreground/5 text-foreground/60">
            <tr>
              {(["id", "name", "city", "country", "users", "admins", "status"] as const).map(
                (c) => (
                  <th key={c} className="px-4 py-2.5 font-medium">
                    {t(`col.${c}`)}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {clients.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-foreground/60">
                  {t("empty")}
                </td>
              </tr>
            )}
            {clients.map((c) => (
              <tr key={c.id} className="border-t border-black/5 dark:border-white/10">
                <td className="px-4 py-2.5 font-mono">
                  <Link
                    href={`/super/clients/${c.id}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {c.id}
                  </Link>
                </td>
                <td className="px-4 py-2.5 font-medium">{c.name}</td>
                <td className="px-4 py-2.5 text-foreground/70">{c.city ?? "—"}</td>
                <td className="px-4 py-2.5 text-foreground/70">{c.country ?? "—"}</td>
                <td className="px-4 py-2.5 tabular-nums">{c._count.users}</td>
                <td className="px-4 py-2.5 tabular-nums">{adminCount.get(c.id) ?? 0}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${c.status === "ACTIVE" ? "bg-green-500/10 text-green-800 dark:text-green-300" : "bg-foreground/10 text-foreground/60"}`}
                  >
                    {t(`status.${c.status}`)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
