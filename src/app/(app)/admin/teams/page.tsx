import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { requireClientAdmin } from "@/lib/dal";
import { db } from "@/lib/db";
import { TeamForm, TeamRow } from "./team-form";

// Équipes : référentiel proposé à la création des utilisateurs (libellé de l'équipe et de sa BU).
export default function TeamsPage() {
  return (
    <Suspense>
      <TeamsContent />
    </Suspense>
  );
}

async function TeamsContent() {
  const { clientId } = await requireClientAdmin();
  const [teams, t] = await Promise.all([
    db.team.findMany({
      where: { clientId },
      select: { name: true, bu: true, _count: { select: { users: true } } },
      orderBy: { name: "asc" },
    }),
    getTranslations("Admin.teams"),
  ]);

  // BU déjà utilisées par les équipes du client : proposées en liste déroulante.
  const buOptions = [...new Set(teams.map((team) => team.bu).filter((bu): bu is string => !!bu))];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-foreground/60">{t("intro")}</p>
      </div>

      <TeamForm buOptions={buOptions} />

      <div className="overflow-x-auto rounded-2xl border bg-surface border-black/10 dark:border-white/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-foreground/5 text-foreground/60">
            <tr>
              <th className="px-4 py-3 font-medium">{t("field.name")}</th>
              <th className="px-4 py-3 font-medium">{t("field.bu")}</th>
              <th className="px-4 py-3 text-right font-medium">{t("users")}</th>
              <th className="w-48" />
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <TeamRow
                key={`${team.name}-${team.bu}`}
                name={team.name}
                bu={team.bu ?? ""}
                users={team._count.users}
                buOptions={buOptions}
              />
            ))}
          </tbody>
        </table>
        {teams.length === 0 && (
          <p className="px-4 py-10 text-center text-foreground/60">{t("empty")}</p>
        )}
      </div>
    </div>
  );
}
