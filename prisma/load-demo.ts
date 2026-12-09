// Chargement du jeu de démo « DATA_DEMO.xlsx » (onglets LISTE HCP, HCP_QUALIF, LISTE USER,
// LISTE PLANS, LISTE TARGET, SECTO) dans une base vide.
//
//   npm run db:load-demo -- "C:\chemin\DATA_DEMO.xlsx"
//
// Corrige au passage les incohérences du fichier : e-mails avec espaces ou accents,
// identifiants « USR… » référencés en « US… », prénom / nom inversés des managers,
// objectifs vides (on reprend les objectifs calculés).

import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Role } from "../src/generated/prisma/client";
import { pgOptions, TRANSACTION_OPTIONS } from "../src/lib/pg-options";
import { applyUgaImport, parseUgaGeoJson } from "../src/lib/uga/import";

const db = new PrismaClient({
  adapter: new PrismaPg(pgOptions()),
  transactionOptions: TRANSACTION_OPTIONS,
});

const BATCH = 1000;
const TEAM = "CARDIO SPE";
const ADMIN_EMAIL = "admin@labodemo1.demo";
const SUPER_EMAIL = "super@labodemo1.demo";
/** Client (laboratoire) auquel le jeu de démo est rattaché. */
const CLIENT = "CL01";
// Couleurs nommées du fichier → codes hexadécimaux.
const COLORS: Record<string, string> = {
  GREEN: "#2E7D32",
  ORANGE: "#EF6C00",
  BLUE: "#1565C0",
  RED: "#C62828",
};

type Row = Record<string, string>;

function text(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("result" in v && v.result !== undefined) return String(v.result);
    if ("text" in v && v.text !== undefined) return String(v.text);
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    return "";
  }
  return String(v).trim();
}

function sheet(wb: ExcelJS.Workbook, name: string): Row[] {
  const ws = wb.getWorksheet(name);
  if (!ws) throw new Error(`Onglet « ${name} » introuvable`);
  const headers = (ws.getRow(1).values as ExcelJS.CellValue[]).slice(1).map(text);
  const rows: Row[] = [];
  ws.eachRow((r, i) => {
    if (i === 1) return;
    const o: Row = {};
    headers.forEach((h, j) => (o[h] = text(r.getCell(j + 1).value)));
    if (Object.values(o).some(Boolean)) rows.push(o);
  });
  return rows;
}

/** « Samira.El Amrani@LABODEMO1.demo » → « samira.elamrani@labodemo1.demo ». */
const email = (v: string) =>
  v
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/\s+/g, "")
    .toLowerCase();
/** « USR0000016 » et « US0000016 » désignent le même utilisateur. */
const userKey = (v: string) => v.replace(/^\D+/, "");
const title = (v: string) => (/^pr/i.test(v) ? "Pr" : "Dr");
const capitalize = (v: string) =>
  v
    .toLowerCase()
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase());
const int = (v: string) => (v ? Math.max(0, Math.min(99, Math.round(Number(v)))) : 0);

async function inBatches<T>(items: T[], run: (chunk: T[]) => Promise<unknown>, label: string) {
  for (let i = 0; i < items.length; i += BATCH) {
    await run(items.slice(i, i + BATCH));
    process.stdout.write(`\r  ${label} : ${Math.min(i + BATCH, items.length)} / ${items.length}`);
  }
  if (items.length) process.stdout.write("\n");
}

async function main() {
  const file = process.argv[2];
  if (!file || !existsSync(file))
    throw new Error("Chemin du fichier DATA_DEMO.xlsx manquant ou invalide");
  if ((await db.user.count()) > 0) {
    throw new Error(
      "La base contient déjà des utilisateurs : chargement refusé (base vide uniquement).",
    );
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const hcps = sheet(wb, "LISTE HCP");
  const qualifs = sheet(wb, "HCP_QUALIF");
  const users = sheet(wb, "LISTE USER");
  const plans = sheet(wb, "LISTE PLANS");
  const targets = sheet(wb, "LISTE TARGET");
  const secto = sheet(wb, "SECTO");
  console.log(
    `Fichier lu : ${hcps.length} PDS, ${qualifs.length} qualifications, ${users.length} utilisateurs, ` +
      `${plans.length} plans, ${targets.length} cibles, ${secto.length} UGA.`,
  );

  await db.client.upsert({
    where: { id: CLIENT },
    create: { id: CLIENT, name: "Labo démo 1", country: "France" },
    update: {},
  });

  // ─── Référentiel UGA : sectorisation du fichier + contours IQVIA s'ils sont présents ───
  const geo = "prisma/data/uga.geojson";
  const shapes = existsSync(geo) ? parseUgaGeoJson(readFileSync(geo, "utf8")) : undefined;
  const ugaRows = secto.map((s) => ({
    code: s.Brick.toUpperCase(),
    department: s.Brick.slice(0, 2),
    sector: s.Secteur || null,
  }));
  await applyUgaImport(db, CLIENT, { rows: ugaRows, shapes });
  const regionBySector = new Map(secto.map((s) => [s.Secteur, s.Region]));
  console.log(`  UGA : ${ugaRows.length}${shapes ? " (avec contours)" : " (sans contour)"}`);

  // ─── Cycle 2026 ───
  const start = plans[0]?.["start date"] || "2026-01-01";
  const end = plans[0]?.["end date"] || "2026-12-31";
  const cycle = await db.cycle.create({
    data: {
      clientId: CLIENT,
      code: `${start.slice(2, 4)}C1`,
      label: `${start.slice(0, 4)} – Cycle annuel`,
      startDate: new Date(`${start}T00:00:00Z`),
      endDate: new Date(`${end}T00:00:00Z`),
    },
  });

  // ─── Utilisateurs : managers d'abord (les délégués les référencent) ───
  const passwordCache = new Map<string, string>();
  const hash = async (pwd: string) => {
    if (!passwordCache.has(pwd)) passwordCache.set(pwd, await bcrypt.hash(pwd, 10));
    return passwordCache.get(pwd)!;
  };
  const demoPassword = users.find((u) => u.password)?.password ?? "DEMO1";
  const idByKey = new Map<string, string>();
  const ordered = [...users].sort(
    (a, b) => Number(a.user_type === "FIELD_USER") - Number(b.user_type === "FIELD_USER"),
  );
  // Référentiel des équipes : celles du fichier, avant les utilisateurs qui y sont rattachés.
  await db.team.createMany({
    data: [...new Set([TEAM, ...users.map((u) => u.team).filter(Boolean)])].map((name) => ({
      clientId: CLIENT,
      name,
    })),
    skipDuplicates: true,
  });
  for (const u of ordered) {
    const manager = u.user_type !== "FIELD_USER";
    const role: Role = manager ? "FIELD_MANAGER" : "FIELD_USER";
    const created = await db.user.create({
      data: {
        clientId: CLIENT,
        crmId: u.USRer_crmid || null,
        email: email(u.email),
        passwordHash: await hash(u.password || demoPassword),
        // Les lignes « MANAGER » du fichier ont prénom et nom inversés.
        firstName: manager ? u.LastName : u.FirstName,
        lastName: (manager ? u.FirstName : u.LastName).toUpperCase(),
        role,
        status: !u.status || /^act/i.test(u.status) ? "ACTIVE" : "INACTIVE",
        locale: /^en/i.test(u.language) ? "en" : "fr",
        team: u.team || TEAM,
        primaryRegion:
          u.primary_region ||
          (u.primary_territory ? regionBySector.get(u.primary_territory) : null) ||
          null,
        primaryTerritory: u.primary_territory || null,
        managerId: u.manager_id ? (idByKey.get(userKey(u.manager_id)) ?? null) : null,
      },
      select: { id: true },
    });
    idByKey.set(userKey(u.USRer_crmid), created.id);
  }
  await db.user.create({
    data: {
      email: ADMIN_EMAIL,
      passwordHash: await hash(demoPassword),
      firstName: "Admin",
      lastName: "DEMO",
      role: "CLIENT_ADMIN",
      team: TEAM,
      clientId: CLIENT,
    },
  });
  await db.user.create({
    data: {
      email: SUPER_EMAIL,
      passwordHash: await hash(demoPassword),
      firstName: "Super",
      lastName: "ADMIN",
      role: "SUPER_ADMIN",
    },
  });
  console.log(`  Utilisateurs : ${users.length} + 1 admin client + 1 super admin`);

  // ─── PDS, adresses et qualifications ───
  const knownBricks = new Set(ugaRows.map((r) => r.code));
  const accountByCrm = new Map<string, string>();
  await inBatches(
    hcps,
    async (chunk) => {
      const created = await db.account.createManyAndReturn({
        data: chunk.map((h) => ({
          clientId: CLIENT,
          crmId: h["CRM CODE"],
          type: "HCP" as const,
          title: title(h.SALUTATION),
          firstName: capitalize(h.FIRSTNAME),
          lastName: h.LASTNALE.toUpperCase(),
          name: `${title(h.SALUTATION)} ${capitalize(h.FIRSTNAME)} ${h.LASTNALE.toUpperCase()}`,
          specialty: h["HCP SPECIALTY"] || null,
          workplace: h["WORKPLACE NAME"] || null,
          brickCode: knownBricks.has(h.BRICK) ? h.BRICK : null,
        })),
        select: { id: true, crmId: true },
      });
      for (const a of created) accountByCrm.set(a.crmId!, a.id);
      await db.address.createMany({
        data: chunk.map((h) => ({
          accountId: accountByCrm.get(h["CRM CODE"])!,
          line1: h["ADDRESS L1"] || h["WORKPLACE NAME"] || "—",
          postalCode: h["POSTAL CODE"] ? h["POSTAL CODE"].padStart(5, "0") : null,
          city: h.CITY || null,
          isPrimary: true,
        })),
      });
    },
    "PDS",
  );

  const qualifData = qualifs.flatMap((q) => {
    const accountId = accountByCrm.get(q["HCP_id-crm"]);
    if (!accountId || !q.Qualif_Label || !q.Qualif_Value) return [];
    return [
      {
        team: q.Team || TEAM,
        accountId,
        label: q.Qualif_Label,
        value: q.Qualif_Value,
        color: COLORS[q.Qualif_color?.toUpperCase()] ?? null,
      },
    ];
  });
  await inBatches(
    qualifData,
    (chunk) => db.accountQualif.createMany({ data: chunk, skipDuplicates: true }),
    "Qualifications",
  );

  // ─── Plans et cibles ───
  const planById = new Map<string, string>();
  for (const p of plans) {
    const ownerId = idByKey.get(userKey(p.owner_id));
    if (!ownerId) {
      console.warn(`  Plan ${p.plan_name} ignoré : délégué ${p.owner_id} introuvable`);
      continue;
    }
    const plan = await db.plan.create({
      data: {
        clientId: CLIENT,
        name: p.plan_name,
        crmId: p.plan_id_crm || null,
        territory: p.territory,
        status: /^(build|cr)/i.test(p.status) ? "IN_CREATION" : "IN_CREATION",
        ownerId,
        cycleId: cycle.id,
        createdById: ownerId,
        updatedById: ownerId,
        events: {
          create: { actorId: ownerId, action: "CREATED", comment: "Plan préconçu importé" },
        },
      },
      select: { id: true },
    });
    planById.set(p["Id Plan"], plan.id);
  }

  const seen = new Set<string>();
  const targetData = targets.flatMap((t) => {
    const planId = planById.get(t.PLAan_id);
    const accountId = accountByCrm.get(t["CRM CODE"]);
    if (!planId || !accountId || seen.has(`${planId}|${accountId}`)) return [];
    seen.add(`${planId}|${accountId}`);
    const calc = {
      call: int(t.CalculatedGoal_Call),
      evt: int(t.CalculatedGoal_EvtAtt),
      mail: int(t.CalculatedGoalAemail),
    };
    return [
      {
        planId,
        accountId,
        // Objectifs vides dans le fichier : on part des objectifs calculés.
        goalCall: t.Goal_Call ? int(t.Goal_Call) : calc.call,
        goalEvtAtt: t.Goal_EvtAtt ? int(t.Goal_EvtAtt) : calc.evt,
        goalAemail: t.Goal_Aemail ? int(t.Goal_Aemail) : calc.mail,
        calculatedGoalCall: calc.call,
        calculatedGoalEvtAtt: calc.evt,
        calculatedGoalAemail: calc.mail,
      },
    ];
  });
  await inBatches(targetData, (chunk) => db.target.createMany({ data: chunk }), "Cibles");

  console.log("Chargement terminé :", {
    users: await db.user.count(),
    accounts: await db.account.count(),
    qualifs: await db.accountQualif.count(),
    plans: await db.plan.count(),
    targets: await db.target.count(),
    bricks: await db.brick.count({ where: { clientId: CLIENT, territory: { not: null } } }),
  });
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
