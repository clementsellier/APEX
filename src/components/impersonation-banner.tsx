import { getFormatter, getTranslations } from "next-intl/server";
import { getCurrentUser } from "@/lib/dal";
import { stopImpersonation } from "@/app/(app)/impersonation-actions";

/** Bandeau toujours visible pendant une connexion « en tant que », avec le retour au compte. */
export async function ImpersonationBanner() {
  const [user, t, format] = await Promise.all([getCurrentUser(), getTranslations(), getFormatter()]);
  if (!user.impersonator) return null;

  return (
    <div role="status" className="bg-amber-400 text-amber-950">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm sm:px-6">
        <p>
          {t("Impersonation.banner", {
            name: user.name,
            role: t(`Roles.${user.role}`),
            actor: user.impersonator.name,
            time: format.dateTime(user.impersonator.endsAt, { timeStyle: "short" }),
          })}
        </p>
        <form action={stopImpersonation}>
          <button
            type="submit"
            className="rounded-full bg-amber-950 px-3 py-1 text-xs font-medium text-amber-50 transition hover:opacity-90"
          >
            {t("Impersonation.stop")}
          </button>
        </form>
      </div>
    </div>
  );
}
