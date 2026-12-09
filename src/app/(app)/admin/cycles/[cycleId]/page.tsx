import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { db } from "@/lib/db";
import { cycleScope } from "@/lib/client-scope";
import { updateCycle } from "../actions";
import { CycleForm } from "../cycle-form";

export default function EditCyclePage({ params }: PageProps<"/admin/cycles/[cycleId]">) {
  return (
    <Suspense>
      <EditCycleContent params={params} />
    </Suspense>
  );
}

async function EditCycleContent({
  params,
}: {
  params: PageProps<"/admin/cycles/[cycleId]">["params"];
}) {
  const admin = await requireClientAdmin();
  const { cycleId } = await params;
  const [cycle, t] = await Promise.all([
    db.cycle.findFirst({
      where: { id: cycleId, ...cycleScope(admin) },
      select: {
        id: true,
        code: true,
        clientId: true,
        label: true,
        startDate: true,
        endDate: true,
        _count: { select: { plans: true } },
      },
    }),
    getTranslations("Admin.cycles"),
  ]);
  if (!cycle) notFound();

  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/cycles" className="text-sm text-foreground/60 hover:text-foreground">
          ← {t("back")}
        </Link>
        <h1 className="mt-1 font-mono text-2xl font-semibold">{cycle.code}</h1>
        <p className="text-sm text-foreground/60">
          {t("field.id")} <span className="font-mono select-all">{cycle.id}</span>
          {cycle.clientId && (
            <>
              {" "}
              · {t("field.clientId")} <span className="font-mono">{cycle.clientId}</span>
            </>
          )}{" "}
          · {t("usedBy", { count: cycle._count.plans })}
        </p>
      </div>
      {cycle._count.plans > 0 && (
        <p className="max-w-3xl rounded-xl bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          {t("inUseWarning")}
        </p>
      )}
      <CycleForm
        action={updateCycle.bind(null, cycle.id)}
        cycleId={cycle.id}
        planCount={cycle._count.plans}
        initial={{
          code: cycle.code,
          label: cycle.label ?? "",
          startDate: iso(cycle.startDate),
          endDate: iso(cycle.endDate),
        }}
      />
    </div>
  );
}
