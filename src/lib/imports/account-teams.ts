// Import de l'activité des PDS par équipe (table AccountTeam) : visites, dernière visite,
// e-mails approuvés, événements. Affichée au délégué quand il cherche un PDS à ajouter.

import type { Column } from "./table";
import { preview, type ImportIssue, type Importer } from "./types";

const columns: Column[] = [
  {
    key: "crmId",
    headers: ["CRM_ID", "ID_CRM"],
    required: true,
    help: "Identifiant CRM du PDS (déjà importé).",
    example: "CRM-A-3001",
  },
  {
    key: "team",
    headers: ["EQUIPE", "TEAM"],
    required: true,
    help: "Équipe concernée.",
    example: "FRONCO",
  },
  {
    key: "nbCall",
    headers: ["NB_VISITES", "NBCALL", "NB_CALL"],
    help: "Nombre de visites (entier, 0 par défaut).",
    example: "12",
  },
  {
    key: "lastCallDate",
    headers: ["DERNIERE_VISITE", "LASTCALLDATE", "LAST_CALL_DATE"],
    help: "Date de la dernière visite (AAAA-MM-JJ ou JJ/MM/AAAA).",
    example: "2026-10-14",
  },
  {
    key: "nbAprvdEmail",
    headers: ["NB_EMAILS", "NBAPRVDEMAIL", "NB_APRVD_EMAIL"],
    help: "Nombre d'e-mails approuvés (entier, 0 par défaut).",
    example: "4",
  },
  {
    key: "nbEvtAtt",
    headers: ["NB_EVENEMENTS", "NBEVTATT", "NB_EVT_ATT"],
    help: "Nombre de participations à des événements (entier, 0 par défaut).",
    example: "1",
  },
];

export type AccountTeamItem = {
  exists: boolean;
  accountId: string;
  team: string;
  data: { nbCall: number; lastCallDate: Date | null; nbAprvdEmail: number; nbEvtAtt: number };
};

const count = (v: string | undefined) => (v ? (/^\d+$/.test(v.trim()) ? Number(v) : NaN) : 0);

/** Date au format AAAA-MM-JJ (Excel ou texte) ou JJ/MM/AAAA, à minuit UTC. */
function parseDate(v: string | undefined): Date | null | undefined {
  if (!v) return null;
  const s = v.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  const fr = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : fr ? [fr[3], fr[2], fr[1]] : [];
  if (!y) return undefined;
  const date = new Date(`${y}-${m}-${d}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(d) ? undefined : date;
}

export const accountTeamsImporter: Importer<AccountTeamItem> = {
  columns,
  async analyze({ db, clientId }, rows) {
    const issues: ImportIssue[] = [];
    const accounts = await db.account.findMany({
      where: { clientId, crmId: { in: rows.map((r) => r.values.crmId).filter(Boolean) } },
      select: { id: true, crmId: true, teamStats: { select: { team: true } } },
    });
    const byCrm = new Map(accounts.map((a) => [a.crmId!, a]));
    const seen = new Set<string>();
    const items: AccountTeamItem[] = [];

    for (const { line, values: v } of rows) {
      const err = (code: string, value?: string) =>
        issues.push({ line, severity: "error", code, value });
      const account = byCrm.get(v.crmId);
      if (!account) {
        err("unknownAccount", v.crmId);
        continue;
      }
      if (!v.team) {
        err("missingField");
        continue;
      }
      const nbCall = count(v.nbCall);
      const nbAprvdEmail = count(v.nbAprvdEmail);
      const nbEvtAtt = count(v.nbEvtAtt);
      const bad = (
        [
          [v.nbCall, nbCall],
          [v.nbAprvdEmail, nbAprvdEmail],
          [v.nbEvtAtt, nbEvtAtt],
        ] as const
      ).find(([, n]) => Number.isNaN(n));
      if (bad) {
        err("invalidNumber", bad[0]);
        continue;
      }
      const lastCallDate = parseDate(v.lastCallDate);
      if (lastCallDate === undefined) {
        err("invalidDate", v.lastCallDate);
        continue;
      }
      const key = `${account.id}|${v.team}`;
      if (seen.has(key)) {
        err("duplicate", `${v.crmId} · ${v.team}`);
        continue;
      }
      seen.add(key);
      items.push({
        exists: account.teamStats.some((s) => s.team === v.team),
        accountId: account.id,
        team: v.team,
        data: { nbCall, lastCallDate, nbAprvdEmail, nbEvtAtt },
      });
    }
    return { preview: preview(rows.length, items, issues), items };
  },

  async apply({ db, progress }, items) {
    for (let i = 0; i < items.length; i += 500) {
      progress?.(i, items.length);
      await db.$transaction(
        items.slice(i, i + 500).map((it) =>
          db.accountTeam.upsert({
            where: { accountId_team: { accountId: it.accountId, team: it.team } },
            create: { accountId: it.accountId, team: it.team, ...it.data },
            update: it.data,
          }),
        ),
      );
    }
    progress?.(items.length, items.length);
    return items.length;
  },
};
