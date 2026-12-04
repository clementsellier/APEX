import { Suspense } from "react";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { requireRole } from "@/lib/dal";
import { ClientForm } from "../../client-form";

export default function NewClientPage() {
  return (
    <Suspense>
      <NewClientContent />
    </Suspense>
  );
}

async function NewClientContent() {
  await requireRole("SUPER_ADMIN");
  const t = await getTranslations("Super.clients");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/super" className="text-sm text-foreground/60 hover:text-foreground">
          {t("backToList")}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{t("new")}</h1>
      </div>
      <ClientForm clientId={null} />
    </div>
  );
}
