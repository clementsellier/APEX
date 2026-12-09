import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/dal";
import { db } from "@/lib/db";
import { ImpersonateForm } from "@/components/impersonate-form";
import type { Prisma } from "@/generated/prisma/client";

const LIMIT = 50;

// Recherche d'un utilisateur (e-mail ou nom, filtre client) pour se connecter à sa place.
export default function SuperUsersPage({ searchParams }: PageProps<"/super/users">) {
  return (
    <Suspense>
      <SuperUsersContent searchParams={searchParams} />
    </Suspense>
  );
}

async function SuperUsersContent({
  searchParams,
}: {
  searchParams: PageProps<"/super/users">["searchParams"];
}) {
  await requireRole("SUPER_ADMIN");
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "").trim();
  const q = one(params.q);
  const client = one(params.client);
  const [clients, t] = await Promise.all([
    db.client.findMany({ select: { id: true, name: true, status: true }, orderBy: { id: "asc" } }),
    getTranslations(),
  ]);

  const searching = q.length >= 2 || !!client;
  const where: Prisma.UserWhereInput = {
    NOT: { role: "SUPER_ADMIN" },
    ...(client && { clientId: client }),
    ...(q.length >= 2 && {
      OR: [
        { email: { contains: q, mode: "insensitive" } },
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
      ],
    }),
  };
  const users = searching
    ? await db.user.findMany({
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          role: true,
          status: true,
          clientId: true,
          client: { select: { status: true } },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        take: LIMIT + 1,
      })
    : [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("Super.users.title")}</h1>
        <p className="text-sm text-foreground/60">{t("Super.users.intro")}</p>
      </div>
      <form className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{t("Super.users.search")}</span>
          <input
            name="q"
            defaultValue={q}
            className="h-10 w-72 rounded-lg border border-black/15 bg-transparent px-3 dark:border-white/20"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{t("Super.users.client")}</span>
          <select
            name="client"
            defaultValue={client}
            className="h-10 rounded-lg border border-black/15 bg-transparent px-3 dark:border-white/20 [&>option]:bg-background"
          >
            <option value="">{t("Super.users.allClients")}</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.id} — {c.name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="h-10 rounded-full bg-foreground px-5 text-sm font-medium text-background hover:opacity-90"
        >
          {t("Super.users.submit")}
        </button>
      </form>

      {!searching ? (
        <p className="text-sm text-foreground/60">{t("Super.users.hint")}</p>
      ) : users.length === 0 ? (
        <p className="text-sm text-foreground/60">{t("Super.users.empty")}</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
            <table className="w-full text-left text-sm">
              <thead className="bg-foreground/5 text-foreground/60">
                <tr>
                  {(["name", "email", "client", "role"] as const).map((c) => (
                    <th key={c} className="px-4 py-2.5 font-medium">
                      {t(`Super.users.col.${c}`)}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.slice(0, LIMIT).map((u) => {
                  const name = `${u.firstName} ${u.lastName}`;
                  const active = u.status === "ACTIVE" && u.client?.status === "ACTIVE";
                  return (
                    <tr
                      key={u.id}
                      className="border-t border-black/5 align-top dark:border-white/10"
                    >
                      <td className="px-4 py-2.5 font-medium">{name}</td>
                      <td className="px-4 py-2.5 text-foreground/70">{u.email}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{u.clientId ?? "—"}</td>
                      <td className="px-4 py-2.5">{t(`Roles.${u.role}`)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {active ? (
                          <ImpersonateForm targetId={u.id} targetName={name} />
                        ) : (
                          <span className="text-xs text-foreground/50">
                            {t("Super.users.inactive")}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {users.length > LIMIT && (
            <p className="text-sm text-foreground/60">{t("Super.users.more")}</p>
          )}
        </>
      )}
    </div>
  );
}
