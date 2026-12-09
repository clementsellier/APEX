import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { getManagerOptions, getTeamOptions } from "@/lib/admin-users";
import { createUser } from "../actions";
import { UserForm } from "../user-form";

export default function NewUserPage() {
  return (
    <Suspense>
      <NewUserContent />
    </Suspense>
  );
}

async function NewUserContent() {
  const admin = await requireClientAdmin();
  const [managers, teams, t] = await Promise.all([
    getManagerOptions(admin.clientId),
    getTeamOptions(admin.clientId),
    getTranslations("Admin.users"),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/users" className="text-sm text-foreground/60 hover:text-foreground">
          ← {t("backToList")}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{t("new")}</h1>
      </div>
      {/* Nouveau compte rattaché par défaut au client de l'administrateur. */}
      <UserForm
        action={createUser}
        managers={managers}
        teams={teams}
        defaults={{ clientId: admin.clientId }}
      />
    </div>
  );
}
