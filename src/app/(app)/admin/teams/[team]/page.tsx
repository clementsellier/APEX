import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { db } from "@/lib/db";
import { TeamConfigForm } from "./config-form";
import { TeamCostsForm } from "./costs-form";

// Configuration d'une équipe : qualifications des PDS et KPI de zone affichés à ses délégués
// et managers dans les tableaux de PDS (plan, ajout de cibles), dans quel ordre et sous quel nom.
export default function TeamConfigPage({ params }: PageProps<"/admin/teams/[team]">) {
  return (
    <Suspense>
      <TeamConfigContent params={params} />
    </Suspense>
  );
}

function decode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function TeamConfigContent({
  params,
}: {
  params: PageProps<"/admin/teams/[team]">["params"];
}) {
  const { clientId } = await requireClientAdmin();
  const name = decode((await params).team);
  const team = await db.team.findUnique({
    where: { clientId_name: { clientId, name } },
    select: {
      name: true,
      bu: true,
      dayCost: true,
      callsPerDay: true,
      evtAttCost: true,
      aemailCost: true,
      qualifs: {
        select: { label: true, displayLabel: true, visible: true },
        orderBy: [{ position: "asc" }, { label: "asc" }],
      },
      kpis: {
        select: { kpiKey: true, label: true, visible: true },
        orderBy: [{ position: "asc" }, { kpiKey: "asc" }],
      },
    },
  });
  if (!team) notFound();

  const [present, definitions, t] = await Promise.all([
    // Qualifications portées par les PDS du client pour cette équipe (avec leur nombre).
    db.accountQualif.groupBy({
      by: ["label"],
      where: { team: name, account: { clientId } },
      _count: { _all: true },
      orderBy: { _count: { label: "desc" } },
    }),
    db.kpiDefinition.findMany({
      select: { key: true, label: true, unit: true },
      orderBy: { key: "asc" },
    }),
    getTranslations("Admin.teams.config"),
  ]);

  // Qualifications : celles déjà configurées (dans leur ordre), puis les nouvelles des données.
  const count = new Map(present.map((p) => [p.label, p._count._all]));
  const configured = new Set(team.qualifs.map((q) => q.label));
  const qualifs = [
    ...team.qualifs.map((q) => ({
      label: q.label,
      title: q.displayLabel ?? q.label,
      visible: q.visible,
      count: count.get(q.label) ?? 0,
    })),
    ...present
      .filter((p) => !configured.has(p.label))
      // Pas encore configurée : visible si l'équipe n'a aucune configuration (comportement actuel).
      .map((p) => ({
        label: p.label,
        title: p.label,
        visible: configured.size === 0,
        count: p._count._all,
      })),
  ];

  // KPI : ceux configurés (dans leur ordre), puis les autres, masqués.
  const defByKey = new Map(definitions.map((d) => [d.key, d]));
  const kpiConfigured = new Set(team.kpis.map((k) => k.kpiKey));
  const kpis = [
    ...team.kpis
      .filter((k) => defByKey.has(k.kpiKey))
      .map((k) => ({
        key: k.kpiKey,
        name: defByKey.get(k.kpiKey)!.label,
        unit: defByKey.get(k.kpiKey)!.unit,
        title: k.label ?? "",
        visible: k.visible,
      })),
    ...definitions
      .filter((d) => !kpiConfigured.has(d.key))
      .map((d) => ({ key: d.key, name: d.label, unit: d.unit, title: "", visible: false })),
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/teams" className="text-sm text-foreground/60 hover:text-foreground">
          ← {t("back")}
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">{t("title", { team: team.name })}</h1>
        <p className="text-sm text-foreground/60">
          {team.bu ? `${team.bu} · ` : ""}
          {t("intro")}
        </p>
      </div>
      <TeamCostsForm
        team={team.name}
        costs={{
          dayCost: team.dayCost,
          callsPerDay: team.callsPerDay,
          evtAttCost: team.evtAttCost,
          aemailCost: team.aemailCost,
        }}
      />
      <TeamConfigForm team={team.name} qualifs={qualifs} kpis={kpis} />
    </div>
  );
}
