import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ImpersonationBanner } from "@/components/impersonation-banner";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { getTheme } from "@/lib/theme-server";
import { getCurrentUser } from "@/lib/dal";
import { logout } from "./actions";

// Cadre commun des espaces connectés. La session est lue dans un composant sous <Suspense>,
// pas en haut du layout, pour ne pas bloquer le rendu des pages enfants.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex flex-1 flex-col">
      <Suspense>
        <ImpersonationBanner />
      </Suspense>
      <header className="border-b border-black/[0.06] bg-surface dark:border-white/10">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <span className="text-lg font-semibold tracking-tight">APEX</span>
          <div className="flex items-center gap-3">
            <Suspense fallback={<div className="h-9 w-40" />}>
              <UserMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}

async function UserMenu() {
  const [user, t, theme] = await Promise.all([getCurrentUser(), getTranslations(), getTheme()]);

  return (
    <>
      <Link
        href="/account"
        title={t("Nav.account")}
        className="flex items-center gap-2 rounded-full py-1 pr-1 pl-3 text-sm leading-tight transition hover:bg-foreground/5"
      >
        <span className="hidden text-right sm:block">
          <span className="block font-medium">{user.name}</span>
          <span className="block text-foreground/60">{t(`Roles.${user.role}`)}</span>
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-indigo-500 text-xs font-semibold text-white">
          {user.name
            .split(" ")
            .map((part) => part[0])
            .slice(0, 2)
            .join("")
            .toUpperCase()}
        </span>
      </Link>
      <ThemeSwitcher initial={theme} />
      <LocaleSwitcher />
      <form action={logout}>
        <button
          type="submit"
          className="rounded-full border border-black/10 px-3 py-1.5 text-sm transition hover:bg-foreground/5 dark:border-white/15"
        >
          {t("Nav.signOut")}
        </button>
      </form>
    </>
  );
}
