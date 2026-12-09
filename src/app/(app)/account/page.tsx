import { Suspense } from "react";
import Link from "next/link";
import { getFormatter, getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/dal";
import { ROLE_HOME } from "@/lib/roles";
import { MIN_PASSWORD } from "./constants";
import { PasswordForm } from "./password-form";
import { ProfileForm } from "./profile-form";

// Espace « Mon compte », pour tous les rôles : informations du compte, nom et e-mail, mot de passe.
export default function AccountPage() {
  return (
    <Suspense>
      <AccountContent />
    </Suspense>
  );
}

async function AccountContent() {
  const current = await getCurrentUser();
  const [user, t, tRoles, format] = await Promise.all([
    db.user.findUniqueOrThrow({
      where: { id: current.id },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        role: true,
        locale: true,
        team: true,
        primaryRegion: true,
        primaryTerritory: true,
        lastLoginAt: true,
        createdAt: true,
        client: { select: { id: true, name: true } },
        teamRef: { select: { bu: true } },
        manager: { select: { firstName: true, lastName: true, email: true } },
      },
    }),
    getTranslations("Account"),
    getTranslations("Roles"),
    getFormatter(),
  ]);
  const impersonating = current.impersonator !== null;
  const initials = `${user.firstName[0] ?? ""}${user.lastName[0] ?? ""}`.toUpperCase();

  const infos: [string, string | null][] = [
    [t("info.role"), tRoles(user.role)],
    [t("info.client"), user.client ? `${user.client.name} (${user.client.id})` : null],
    [t("info.team"), user.team ? [user.team, user.teamRef?.bu].filter(Boolean).join(" · ") : null],
    [
      t("info.manager"),
      user.manager ? `${user.manager.firstName} ${user.manager.lastName} · ${user.manager.email}` : null,
    ],
    [t("info.region"), user.primaryRegion],
    [t("info.territory"), user.primaryTerritory],
    [t("info.locale"), t(`locales.${user.locale}`)],
    [
      t("info.lastLogin"),
      user.lastLoginAt ? format.dateTime(user.lastLoginAt, { dateStyle: "long", timeStyle: "short" }) : null,
    ],
    [t("info.since"), format.dateTime(user.createdAt, { dateStyle: "long" })],
  ];

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link href={ROLE_HOME[current.role]} className="text-sm text-foreground/60 hover:text-foreground">
        ← {t("back")}
      </Link>

      <header className="flex items-center gap-4 rounded-2xl bg-gradient-to-r from-sky-500/15 via-indigo-500/10 to-fuchsia-500/10 p-5">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-500 text-lg font-semibold text-white shadow">
          {initials}
        </span>
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {user.firstName} {user.lastName}
          </h1>
          <p className="truncate text-sm text-foreground/60">
            {user.email} · {tRoles(user.role)}
          </p>
        </div>
      </header>

      {impersonating && (
        <p role="status" className="rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          {t("impersonating")}
        </p>
      )}

      <section className="rounded-2xl border border-black/10 bg-surface p-5 dark:border-white/10">
        <h2 className="font-medium">{t("infoTitle")}</h2>
        <p className="mt-1 text-sm text-foreground/60">{t("infoIntro")}</p>
        <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {infos
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label}>
                <dt className="text-foreground/60">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
        </dl>
      </section>

      <section className="rounded-2xl border border-black/10 bg-surface p-5 dark:border-white/10">
        <h2 className="mb-4 font-medium">{t("profileTitle")}</h2>
        <ProfileForm
          firstName={user.firstName}
          lastName={user.lastName}
          email={user.email}
          disabled={impersonating}
        />
      </section>

      <section className="rounded-2xl border border-black/10 bg-surface p-5 dark:border-white/10">
        <h2 className="mb-4 font-medium">{t("passwordTitle")}</h2>
        <PasswordForm minLength={MIN_PASSWORD} disabled={impersonating} />
      </section>
    </div>
  );
}
