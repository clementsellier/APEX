import { useFormatter } from "next-intl";

// Qualifications des PDS (ex. « Potentiel » = « P1 ») affichées en colonnes dans les tableaux.

export type Qualif = { label: string; value: string; color: string | null };

/**
 * Libellés de qualification présents dans un tableau, un par colonne :
 * les plus fréquents d'abord (le potentiel avant une qualification rare), puis par ordre alphabétique.
 */
export function qualifColumns(rows: { qualifs: Qualif[] }[]): string[] {
  const count = new Map<string, number>();
  for (const row of rows)
    for (const q of row.qualifs) count.set(q.label, (count.get(q.label) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label]) => label);
}

/** Valeur d'une qualification avec sa pastille de couleur ; tiret si le PDS n'en a pas. */
export function QualifCell({ qualifs, label }: { qualifs: Qualif[]; label: string }) {
  const q = qualifs.find((x) => x.label === label);
  if (!q) return <span className="text-foreground/30">—</span>;
  return (
    <span
      title={`${q.label} : ${q.value}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-black/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap dark:border-white/15"
    >
      <span
        aria-hidden
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: q.color ?? "currentColor" }}
      />
      {q.value}
    </span>
  );
}

/**
 * Colonnes affichées à une équipe (configuration Admin → Équipes) : qualifications dans l'ordre
 * et sous le libellé choisis (null = non configurée : toutes celles présentes), puis KPI de la
 * zone du PDS (aucun par défaut).
 */
export type TeamDisplay = {
  qualifs: { label: string; title: string }[] | null;
  kpis: { key: string; title: string; unit: string | null }[];
};

/**
 * Colonnes de qualification d'un tableau : avec une configuration, les qualifications visibles
 * présentes dans le tableau, dans l'ordre choisi ; sans, toutes celles présentes.
 */
export function displayQualifColumns(
  rows: { qualifs: Qualif[] }[],
  display: TeamDisplay | undefined,
): { label: string; title: string }[] {
  const present = qualifColumns(rows);
  if (!display?.qualifs) return present.map((label) => ({ label, title: label }));
  const set = new Set(present);
  return display.qualifs.filter((q) => set.has(q.label));
}

/** Valeur d'un KPI de la zone du PDS ; tiret si la zone n'a pas de valeur. */
export function KpiCell({ value, unit }: { value: number | undefined; unit: string | null }) {
  const format = useFormatter();
  if (value === undefined) return <span className="text-foreground/30">—</span>;
  return (
    <span className="tabular-nums whitespace-nowrap">
      {format.number(value, { maximumFractionDigits: 1 })}
      {unit ? <span className="ml-0.5 text-xs text-foreground/50">{unit}</span> : null}
    </span>
  );
}
