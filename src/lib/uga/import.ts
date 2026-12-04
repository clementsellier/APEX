// Import du découpage territorial : contours des zones (GeoJSON) et rattachement aux secteurs
// (propriétés du GeoJSON et/ou liste Excel), pour un client donné. Chaque client a son propre découpage : UGA IQVIA,
// bricks, codes postaux, zones maison… Le format des codes n'est donc pas imposé.
// Module sans "server-only" : il sert aussi au seed (exécuté hors Next.js).

import ExcelJS from "exceljs";
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from "geojson";
import { feature } from "topojson-client";
import { topology } from "topojson-server";
import { presimplify, quantile, simplify } from "topojson-simplify";
import { Prisma, type PrismaClient } from "../../generated/prisma/client";

/** Part des sommets conservés : ~10 % suffit à l'échelle d'un secteur (≈ 750 Ko pour la France). */
const KEEP = 0.1;
/** Arrondi des coordonnées : 4 décimales ≈ 10 m. */
const PRECISION = 1e4;
/** Code de zone : lettres, chiffres, « _ », « - », « . » (après passage en majuscules). */
export const ZONE_CODE = /^[A-Z0-9][A-Z0-9_.-]{0,29}$/;
/** Code de secteur (même règle que la sectorisation sur la carte). */
const SECTOR_CODE = /^[A-Z0-9_-]{1,20}$/;
/** Codes UGA IQVIA : département (2 caractères, 2A/2B pour la Corse) + 3 caractères. */
const UGA_CODE = /^[0-9][0-9AB][0-9A-Z]{3}$/;

/** `undefined` = champ absent du fichier : la valeur en base est conservée. */
export type UgaRow = { code: string; department?: string | null; sector?: string | null };
export type UgaShapes = Map<string, Geometry>;

/** Propriétés du GeoJSON à lire pour chaque zone (noms exacts, choisis par l'administrateur). */
export type GeoMapping = { code: string; sector?: string | null; department?: string | null };

export class UgaImportError extends Error {
  constructor(
    public code:
      | "geoInvalid"
      | "geoNoCode"
      | "geoProjection"
      | "geoNoPolygon"
      | "excelInvalid"
      | "excelNoColumns",
    message?: string,
  ) {
    super(message ?? code);
  }
}

const clean = (v: unknown) => {
  const s = (typeof v === "object" && v !== null && "text" in v ? String(v.text) : String(v ?? ""))
    .trim()
    .toUpperCase();
  return s || null;
};

/** Département déduit du code quand le fichier n'en donne pas (UGA IQVIA seulement). */
const departmentOf = (code: string) => (UGA_CODE.test(code) ? code.slice(0, 2) : null);

function readFeatureCollection(text: string): FeatureCollection {
  let geo: FeatureCollection & { crs?: { properties?: { name?: string } } };
  try {
    geo = JSON.parse(text);
  } catch {
    throw new UgaImportError("geoInvalid");
  }
  if (geo?.type !== "FeatureCollection" || !Array.isArray(geo.features)) {
    throw new UgaImportError("geoInvalid");
  }
  // La carte attend des coordonnées GPS (WGS84). Un export en Lambert 93 (EPSG:2154) donne des
  // coordonnées en mètres : on le refuse plutôt que d'afficher des zones au large de l'Afrique.
  const crs = geo.crs?.properties?.name;
  if (crs && !/CRS84|4326/i.test(crs)) throw new UgaImportError("geoProjection");
  for (const f of geo.features.slice(0, 50)) {
    if (!f?.geometry || !("coordinates" in f.geometry)) continue;
    const point = firstPosition(f.geometry.coordinates);
    if (point && (Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90)) {
      throw new UgaImportError("geoProjection");
    }
  }
  return geo;
}

function firstPosition(c: unknown): number[] | null {
  let cur = c;
  while (Array.isArray(cur) && Array.isArray(cur[0])) cur = cur[0];
  return Array.isArray(cur) && typeof cur[0] === "number" ? (cur as number[]) : null;
}

/** Valeur d'une propriété, nom comparé sans tenir compte de la casse. */
function prop(f: Feature, key: string | null | undefined): unknown {
  if (!key || !f.properties) return undefined;
  if (key in f.properties) return f.properties[key];
  const lower = key.toLowerCase();
  const found = Object.keys(f.properties).find((k) => k.toLowerCase() === lower);
  return found ? f.properties[found] : undefined;
}

export type ParsedZones = {
  shapes: UgaShapes;
  /** Secteur / département lus dans les propriétés (seulement si ces propriétés sont choisies). */
  rows?: UgaRow[];
  /** Zones ignorées : code vide ou invalide, ou géométrie autre que polygone. */
  skipped: number;
};

/**
 * Contours des zones, simplifiés en préservant les frontières communes (pas de trou ni de
 * chevauchement entre zones voisines). Plusieurs entités avec le même code sont réunies.
 */
export function parseZonesGeoJson(text: string, mapping: GeoMapping): ParsedZones {
  const geo = readFeatureCollection(text);
  const codeOf = (f: Feature) => clean(prop(f, mapping.code) ?? (mapping.code ? undefined : f.id));

  const valid = geo.features.filter((f) => {
    const code = codeOf(f);
    const type = f?.geometry?.type;
    return code && ZONE_CODE.test(code) && (type === "Polygon" || type === "MultiPolygon");
  });
  if (!geo.features.some((f) => codeOf(f))) throw new UgaImportError("geoNoCode");
  if (!valid.length) throw new UgaImportError("geoNoPolygon");

  // Types des bibliothèques topojson trop stricts sur les propriétés : on passe par `object`.
  const input = { type: "FeatureCollection", features: valid } as FeatureCollection;
  let topo = topology({ zones: input }, 1e5) as unknown as Parameters<typeof presimplify>[0];
  topo = presimplify(topo);
  topo = simplify(topo, quantile(topo, KEEP));
  const simplified = feature(topo, topo.objects.zones) as FeatureCollection;

  const shapes: UgaShapes = new Map();
  for (const f of simplified.features) {
    const code = codeOf(f)!;
    if (!f.geometry) continue;
    const geometry = round(f.geometry);
    const previous = shapes.get(code);
    shapes.set(code, previous ? mergePolygons(previous, geometry) : geometry);
  }

  let rows: UgaRow[] | undefined;
  if (mapping.sector || mapping.department) {
    const byCode = new Map<string, UgaRow>();
    for (const f of valid) {
      const code = codeOf(f)!;
      const row = byCode.get(code) ?? { code };
      if (mapping.sector) {
        const sector = clean(prop(f, mapping.sector));
        row.sector = sector && SECTOR_CODE.test(sector) ? sector : (row.sector ?? null);
      }
      if (mapping.department) {
        row.department = clean(prop(f, mapping.department)) ?? row.department ?? null;
      }
      byCode.set(code, row);
    }
    rows = [...byCode.values()];
  }

  return { shapes, rows, skipped: geo.features.length - valid.length };
}

/** Référentiel UGA IQVIA (seed, démo) : code dans la propriété « UGA », à défaut l'identifiant. */
export function parseUgaGeoJson(text: string): UgaShapes {
  const geo = JSON.parse(text) as FeatureCollection;
  const hasUga = geo.features?.some((f) => prop(f, "UGA") !== undefined);
  return parseZonesGeoJson(text, { code: hasUga ? "UGA" : "" }).shapes;
}

function mergePolygons(a: Geometry, b: Geometry): MultiPolygon {
  const parts = (g: Geometry) =>
    g.type === "Polygon"
      ? [(g as Polygon).coordinates]
      : g.type === "MultiPolygon"
        ? (g as MultiPolygon).coordinates
        : [];
  return { type: "MultiPolygon", coordinates: [...parts(a), ...parts(b)] };
}

function round(geometry: Geometry): Geometry {
  const r = (c: unknown): unknown =>
    typeof (c as number[])[0] === "number"
      ? (c as number[]).map((n) => Math.round(n * PRECISION) / PRECISION)
      : (c as unknown[]).map(r);
  return "coordinates" in geometry
    ? ({ ...geometry, coordinates: r(geometry.coordinates) } as Geometry)
    : geometry;
}

/**
 * Liste des zones (1er onglet) : colonne du code (« UGA », « Brick », « Zone » ou « Code »),
 * et si présentes « Département » et « Secteur ».
 */
export async function parseUgaExcel(data: ArrayBuffer): Promise<UgaRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(data);
  } catch {
    throw new UgaImportError("excelInvalid");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new UgaImportError("excelInvalid");

  // Repère les colonnes par leur en-tête (accents et casse ignorés).
  const norm = (v: unknown) =>
    (clean(v) ?? "")
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .replace(/[^A-Z]/g, "");
  const columns: Record<string, number> = {};
  sheet.getRow(1).eachCell((cell, col) => {
    const name = norm(cell.value);
    if (["UGA", "BRICK", "ZONE", "CODE", "CODEZONE"].includes(name)) columns.code ??= col;
    else if (name.startsWith("DEPARTEMENT")) columns.department = col;
    else if (name === "SECTEUR" || name === "SECTOR" || name === "TERRITOIRE") columns.sector = col;
  });
  if (!columns.code) throw new UgaImportError("excelNoColumns");

  const rows: UgaRow[] = [];
  sheet.eachRow((row, i) => {
    if (i === 1) return;
    const code = clean(row.getCell(columns.code).value);
    if (!code || !ZONE_CODE.test(code)) return;
    const sector = columns.sector ? clean(row.getCell(columns.sector).value) : undefined;
    rows.push({
      code,
      department: columns.department ? clean(row.getCell(columns.department).value) : undefined,
      sector: sector === undefined ? undefined : sector && SECTOR_CODE.test(sector) ? sector : null,
    });
  });
  return rows;
}

/** Réunit les lignes de deux sources : la seconde (liste Excel) l'emporte champ par champ. */
export function mergeRows(...sources: (UgaRow[] | undefined)[]): UgaRow[] | undefined {
  const present = sources.filter((s): s is UgaRow[] => !!s);
  if (!present.length) return undefined;
  const byCode = new Map<string, UgaRow>();
  for (const rows of present) {
    for (const r of rows) {
      const prev = byCode.get(r.code) ?? { code: r.code };
      byCode.set(r.code, {
        code: r.code,
        department: r.department !== undefined ? r.department : prev.department,
        sector: r.sector !== undefined ? r.sector : prev.sector,
      });
    }
  }
  return [...byCode.values()];
}

export type ZoneImportInput = {
  rows?: UgaRow[];
  shapes?: UgaShapes;
  /** Remplace le découpage : les zones absentes du GeoJSON sont supprimées (ou masquées). */
  replace?: boolean;
};

export type UgaImportPlan = {
  created: string[];
  /** Zones dont le secteur change (seulement si un secteur est fourni). */
  moved: { code: string; from: string | null; to: string | null }[];
  shapes: number;
  /** Zones de la liste sans contour (seulement si les deux sources sont fournies). */
  withoutShape: string[];
  /** Zones dont un plan cible des PDS et qui changent de secteur. */
  movedWithPlans: string[];
  /** Mode remplacement : zones absentes du fichier, supprimées. */
  removed: string[];
  /** Mode remplacement : zones absentes du fichier mais encore rattachées à des PDS (gardées, sans contour). */
  kept: { code: string; accounts: number }[];
  sectors: { code: string; count: number }[];
  total: number;
};

/** Zones absentes du fichier en mode remplacement : supprimables ou encore utilisées par des PDS. */
async function absentZones(db: PrismaClient, clientId: string, codes: Set<string>) {
  const absent = await db.brick.findMany({
    where: { clientId, code: { notIn: [...codes] } },
    select: { code: true, _count: { select: { accounts: true } } },
    orderBy: { code: "asc" },
  });
  return {
    removed: absent.filter((b) => b._count.accounts === 0).map((b) => b.code),
    kept: absent
      .filter((b) => b._count.accounts > 0)
      .map((b) => ({ code: b.code, accounts: b._count.accounts })),
  };
}

/** Analyse l'import sans rien écrire : nouvelles zones, changements de secteur, suppressions. */
export async function planUgaImport(
  db: PrismaClient,
  clientId: string,
  { rows, shapes, replace }: ZoneImportInput,
): Promise<UgaImportPlan> {
  const existing = new Map(
    (await db.brick.findMany({ where: { clientId }, select: { code: true, territory: true } })).map(
      (b) => [b.code, b.territory],
    ),
  );
  const codes = new Set([...(rows?.map((r) => r.code) ?? []), ...(shapes?.keys() ?? [])]);
  const created = [...codes].filter((c) => !existing.has(c)).sort();
  const moved = (rows ?? [])
    .filter(
      (r) => r.sector !== undefined && existing.has(r.code) && existing.get(r.code) !== r.sector,
    )
    .map((r) => ({ code: r.code, from: existing.get(r.code) ?? null, to: r.sector ?? null }));

  const movedWithPlans = moved.length
    ? (
        await db.brick.findMany({
          where: {
            clientId,
            code: { in: moved.map((m) => m.code) },
            accounts: { some: { targets: { some: {} } } },
          },
          select: { code: true },
        })
      ).map((b) => b.code)
    : [];

  const { removed, kept } =
    replace && shapes ? await absentZones(db, clientId, codes) : { removed: [], kept: [] };

  const finalSector = new Map(existing);
  for (const code of removed) finalSector.delete(code);
  for (const r of rows ?? []) if (r.sector !== undefined) finalSector.set(r.code, r.sector);
  for (const c of codes) if (!finalSector.has(c)) finalSector.set(c, null);
  const bySector = new Map<string, number>();
  for (const s of finalSector.values()) if (s) bySector.set(s, (bySector.get(s) ?? 0) + 1);

  return {
    created,
    moved,
    shapes: shapes?.size ?? 0,
    withoutShape: rows && shapes ? rows.filter((r) => !shapes.has(r.code)).map((r) => r.code) : [],
    movedWithPlans,
    removed,
    kept,
    sectors: [...bySector.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => a.code.localeCompare(b.code)),
    total: finalSector.size,
  };
}

/**
 * Applique l'import : crée les zones manquantes, met à jour secteur et département (quand ils
 * sont fournis) et contours. Sans `replace`, les zones absentes des fichiers sont gardées telles
 * quelles. Avec `replace`, elles sont supprimées, sauf celles encore rattachées à des PDS :
 * gardées (les plans en cours restent cohérents) mais sans contour, pour ne pas chevaucher le
 * nouveau découpage sur la carte.
 */
export async function applyUgaImport(
  db: PrismaClient,
  clientId: string,
  { rows, shapes, replace }: ZoneImportInput,
  /** Avancement (zones enregistrées / total), pour la barre de progression. */
  onProgress?: (done: number, total: number) => void,
) {
  const byCode = new Map<string, { code: string } & Prisma.BrickUpdateInput>();
  for (const r of rows ?? []) {
    byCode.set(r.code, {
      code: r.code,
      ...(r.department !== undefined && { department: r.department }),
      ...(r.sector !== undefined && { territory: r.sector }),
    });
  }
  for (const [code, shape] of shapes ?? []) {
    const entry = byCode.get(code) ?? { code };
    entry.shape = shape as unknown as Prisma.InputJsonValue;
    byCode.set(code, entry);
  }

  const entries = [...byCode.values()];
  // Par lots, pour ne pas garder une transaction ouverte trop longtemps.
  onProgress?.(0, entries.length);
  for (let i = 0; i < entries.length; i += 200) {
    if (i) onProgress?.(i, entries.length);
    await db.$transaction(
      entries.slice(i, i + 200).map(({ code, ...data }) =>
        db.brick.upsert({
          where: { clientId_code: { clientId, code } },
          create: {
            clientId,
            code,
            department: (data.department as string | null | undefined) ?? departmentOf(code),
            territory: (data.territory as string | null | undefined) ?? null,
            shape: data.shape as Prisma.InputJsonValue | undefined,
          },
          update: data,
        }),
      ),
    );
  }

  onProgress?.(entries.length, entries.length);
  if (replace && shapes) {
    const codes = [...byCode.keys()];
    await db.$transaction([
      // KPI supprimés en cascade ; une zone encore rattachée à un PDS n'est jamais supprimée.
      db.brick.deleteMany({
        where: { clientId, code: { notIn: codes }, accounts: { none: {} } },
      }),
      db.brick.updateMany({
        where: { clientId, code: { notIn: codes } },
        data: { shape: Prisma.DbNull },
      }),
    ]);
  }
  return entries.length;
}
