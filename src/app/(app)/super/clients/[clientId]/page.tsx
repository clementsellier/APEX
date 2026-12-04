import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/dal";
import { db } from "@/lib/db";
import { ImpersonateForm } from "@/components/impersonate-form";
import { AdminCreateForm } from "../../admin-create-form";
import { ClientForm } from "../../client-form";

export default function ClientPage({ params }: PageProps<"/super/clients/[clientId]">) {
  return (
    <Suspense>
      <ClientContent params={params} />
    </Suspense>
  );
}

async function ClientContent({ params }: { params: PageProps<"/super/clients/[clientId]">["params"] }) {
  await requireRole("SUPER_ADMIN");
  const { clientId } = await params;
  const [client, admins, t] = await Promise.all([
    db.client.findUnique({ where: { id: decodeURIComponent(clientId) } }),
    db.user.findMany({
      where: { clientId: decodeURIComponent(clientId), role: "CLIENT_ADMIN" },
      select: { id: true, firstName: true, lastName: true, email: true, status: true },
      orderBy: { lastName: "asc" },
    }),
    getTranslations("Super.clients"),
  ]);
  if (!client) notFound();

  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link href="/super" className="text-sm text-foreground/60 hover:text-foreground">
          {t("backToList")}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">
          {client.name} <span className="font-mono text-base text-foreground/50">{client.id}</span>
        </h1>
      </div>

      <ClientForm
        clientId={client.id}
        initial={{
          id: client.id,
          name: client.name,
          country: client.country ?? "",
          addressLine1: client.addressLine1 ?? "",
          addressLine2: client.addressLine2 ?? "",
          postalCode: client.postalCode ?? "",
          city: client.city ?? "",
          status: client.status,
        }}
      />

      <section className="flex max-w-3xl flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
        <div>
          <h2 className="font-medium">{t("admins.title")}</h2>
          <p className="text-sm text-foreground/60">{t("admins.intro")}</p>
        </div>
        {admins.length === 0 ? (
          <p className="text-sm text-foreground/60">{t("admins.none")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-black/5 dark:divide-white/10">
            {admins.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-2.5 text-sm">
                <span>
                  <span className="font-medium">
                    {a.firstName} {a.lastName}
                  </span>{" "}
                  <span className="text-foreground/60">{a.email}</span>
                  {a.status !== "ACTIVE" && (
                    <span className="ml-2 text-xs text-foreground/50">({t("status.INACTIVE")})</span>
                  )}
                </span>
                {a.status === "ACTIVE" && client.status === "ACTIVE" && (
                  <ImpersonateForm targetId={a.id} targetName={`${a.firstName} ${a.lastName}`} />
                )}
              </li>
            ))}
          </ul>
        )}
        <AdminCreateForm clientId={client.id} />
      </section>
    </div>
  );
}
