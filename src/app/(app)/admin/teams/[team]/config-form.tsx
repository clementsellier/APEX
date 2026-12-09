"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { saveTeamConfig, type TeamConfigState } from "../actions";

type QualifRow = { label: string; title: string; visible: boolean; count: number };
type KpiRow = { key: string; name: string; unit: string | null; title: string; visible: boolean };

/**
 * Configuration d'une équipe : pour chaque qualification et chaque KPI, affiché ou non, ordre
 * (flèches) et libellé propre à l'équipe. Enregistrement en une fois.
 */
export function TeamConfigForm({
  team,
  qualifs: initialQualifs,
  kpis: initialKpis,
}: {
  team: string;
  qualifs: QualifRow[];
  kpis: KpiRow[];
}) {
  const t = useTranslations("Admin.teams.config");
  const [qualifs, setQualifs] = useState(initialQualifs);
  const [kpis, setKpis] = useState(initialKpis);
  const [state, setState] = useState<TeamConfigState>({});
  const [pending, startTransition] = useTransition();

  function save() {
    startTransition(async () => {
      setState(
        await saveTeamConfig(team, {
          qualifs: qualifs.map(({ label, title, visible }) => ({ label, title, visible })),
          kpis: kpis.map(({ key, title, visible }) => ({ key, title, visible })),
        }),
      );
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Section title={t("qualifs.title")} intro={t("qualifs.intro")}>
        {qualifs.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-foreground/60">{t("qualifs.empty")}</p>
        ) : (
          <ConfigTable
            rows={qualifs}
            onChange={(rows) => {
              setQualifs(rows);
              setState({});
            }}
            head={[t("col.qualif"), t("col.accounts")]}
            cells={(q) => [
              <span key="l" className="font-medium">
                {q.label}
              </span>,
              <span key="c" className="tabular-nums text-foreground/60">
                {q.count}
              </span>,
            ]}
            placeholder={(q) => q.label}
            labels={{
              visible: t("col.visible"),
              title: t("col.title"),
              order: t("col.order"),
              up: t("up"),
              down: t("down"),
            }}
          />
        )}
      </Section>

      <Section title={t("kpis.title")} intro={t("kpis.intro")}>
        {kpis.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-foreground/60">{t("kpis.empty")}</p>
        ) : (
          <ConfigTable
            rows={kpis}
            onChange={(rows) => {
              setKpis(rows);
              setState({});
            }}
            head={[t("col.kpi"), t("col.unit")]}
            cells={(k) => [
              <span key="l">
                <span className="font-medium">{k.name}</span>{" "}
                <span className="font-mono text-xs text-foreground/50">{k.key}</span>
              </span>,
              <span key="u" className="text-foreground/60">
                {k.unit ?? "—"}
              </span>,
            ]}
            placeholder={(k) => k.name}
            labels={{
              visible: t("col.visible"),
              title: t("col.title"),
              order: t("col.order"),
              up: t("up"),
              down: t("down"),
            }}
          />
        )}
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-10 rounded-full bg-foreground px-5 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-60"
        >
          {pending ? "…" : t("save")}
        </button>
        {state.ok && (
          <p role="status" className="text-sm text-green-800 dark:text-green-300">
            ✓ {t("saved")}
          </p>
        )}
        {state.error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {t("failed")}
          </p>
        )}
      </div>
    </div>
  );
}

function Section({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border bg-surface border-black/10 dark:border-white/10">
      <header className="px-5 py-4">
        <h2 className="font-medium">{title}</h2>
        <p className="text-sm text-foreground/60">{intro}</p>
      </header>
      {children}
    </section>
  );
}

type Row = { title: string; visible: boolean };

function ConfigTable<T extends Row>({
  rows,
  onChange,
  head,
  cells,
  placeholder,
  labels,
}: {
  rows: T[];
  onChange: (rows: T[]) => void;
  head: [string, string];
  cells: (row: T) => React.ReactNode[];
  placeholder: (row: T) => string;
  labels: { visible: string; title: string; order: string; up: string; down: string };
}) {
  const set = (i: number, patch: Partial<Row>) =>
    onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, to: number) => {
    const next = [...rows];
    const [row] = next.splice(i, 1);
    next.splice(to, 0, row);
    onChange(next);
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="bg-foreground/5 text-foreground/60">
          <tr>
            <th className="w-20 px-4 py-2 font-medium">{labels.visible}</th>
            <th className="px-4 py-2 font-medium">{head[0]}</th>
            <th className="px-4 py-2 font-medium">{head[1]}</th>
            <th className="px-4 py-2 font-medium">{labels.title}</th>
            <th className="w-24 px-4 py-2 text-right font-medium">{labels.order}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const [name, extra] = cells(row);
            return (
              <tr
                key={placeholder(row) + i}
                className={`border-t border-black/5 dark:border-white/10 ${row.visible ? "" : "opacity-60"}`}
              >
                <td className="px-4 py-2">
                  <input
                    type="checkbox"
                    checked={row.visible}
                    onChange={(e) => set(i, { visible: e.target.checked })}
                    aria-label={`${labels.visible} — ${placeholder(row)}`}
                    className="h-4 w-4"
                  />
                </td>
                <td className="px-4 py-2">{name}</td>
                <td className="px-4 py-2">{extra}</td>
                <td className="px-4 py-2">
                  <input
                    value={row.title}
                    onChange={(e) => set(i, { title: e.target.value })}
                    placeholder={placeholder(row)}
                    maxLength={60}
                    aria-label={`${labels.title} — ${placeholder(row)}`}
                    className="h-9 w-full min-w-40 rounded-lg border border-black/15 bg-transparent px-3 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/30 dark:border-white/20"
                  />
                </td>
                <td className="px-4 py-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => move(i, i - 1)}
                    disabled={i === 0}
                    aria-label={`${labels.up} — ${placeholder(row)}`}
                    className="h-8 w-8 rounded-full transition hover:bg-foreground/10 disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, i + 1)}
                    disabled={i === rows.length - 1}
                    aria-label={`${labels.down} — ${placeholder(row)}`}
                    className="h-8 w-8 rounded-full transition hover:bg-foreground/10 disabled:opacity-30"
                  >
                    ↓
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
