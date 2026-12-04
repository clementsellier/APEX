"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

const LINKS = [
  { href: "/super", key: "clients" },
  { href: "/super/users", key: "users" },
  { href: "/super/log", key: "log" },
] as const;

/** Onglets de l'espace super admin. */
export function SuperNav() {
  const t = useTranslations("Super.nav");
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/super"
      ? pathname === href || pathname.startsWith("/super/clients")
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav
      aria-label={t("label")}
      className="flex w-fit gap-1 rounded-full border border-black/10 p-1 dark:border-white/15"
    >
      {LINKS.map(({ href, key }) => (
        <Link
          key={href}
          href={href}
          aria-current={isActive(href) ? "page" : undefined}
          className="rounded-full px-4 py-1.5 text-sm text-foreground/60 transition hover:text-foreground aria-[current=page]:bg-foreground aria-[current=page]:text-background"
        >
          {t(key)}
        </Link>
      ))}
    </nav>
  );
}
