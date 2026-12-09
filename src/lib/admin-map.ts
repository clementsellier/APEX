import "server-only";
import type { Feature, FeatureCollection, Geometry, MultiPolygon } from "geojson";
import { merge } from "topojson-client";
import { topology } from "topojson-server";
import { db } from "@/lib/db";

export type AdminZone = {
  code: string;
  department: string | null;
  sector: string | null;
  accounts: number;
  geometry: Geometry;
};
export type SectorInfo = {
  code: string;
  zones: number;
  accounts: number;
  reps: string[];
  /** Contour du secteur (fusion de ses UGA), pour les limites épaisses et l'étiquette. */
  outline: MultiPolygon | null;
};

/** Toutes les UGA avec leur secteur, et les secteurs avec leurs délégués et leur contour. */
export async function getAdminMap(clientId: string) {
  const [bricks, reps] = await Promise.all([
    db.brick.findMany({
      where: { clientId },
      select: {
        code: true,
        department: true,
        territory: true,
        shape: true,
        _count: { select: { accounts: true } },
      },
      orderBy: { code: "asc" },
    }),
    db.user.findMany({
      where: { clientId, role: "FIELD_USER", status: "ACTIVE", primaryTerritory: { not: null } },
      select: { firstName: true, lastName: true, primaryTerritory: true },
    }),
  ]);

  const zones: AdminZone[] = bricks
    .filter((b) => b.shape)
    .map((b) => ({
      code: b.code,
      department: b.department,
      sector: b.territory,
      accounts: b._count.accounts,
      geometry: b.shape as unknown as Geometry,
    }));

  // Fusion des UGA par secteur sur une topologie commune : les frontières internes disparaissent.
  const geo: FeatureCollection = {
    type: "FeatureCollection",
    features: zones.map((z): Feature => ({
      type: "Feature",
      geometry: z.geometry,
      properties: { sector: z.sector },
    })),
  };
  const topo = topology({ zones: geo }, 1e5);
  const object = topo.objects.zones as unknown as {
    geometries: { properties: { sector: string | null } }[];
  };

  const sectors = new Map<string, SectorInfo>();
  for (const b of bricks) {
    if (!b.territory) continue;
    const s = sectors.get(b.territory) ?? {
      code: b.territory,
      zones: 0,
      accounts: 0,
      reps: [],
      outline: null,
    };
    s.zones += 1;
    s.accounts += b._count.accounts;
    sectors.set(b.territory, s);
  }
  for (const s of sectors.values()) {
    const parts = object.geometries.filter((g) => g.properties.sector === s.code);
    if (parts.length) {
      s.outline = merge(topo, parts as unknown as Parameters<typeof merge>[1]);
    }
  }
  for (const r of reps) {
    sectors.get(r.primaryTerritory!)?.reps.push(`${r.firstName} ${r.lastName}`);
  }

  return {
    zones,
    sectors: [...sectors.values()].sort((a, b) => a.code.localeCompare(b.code)),
    withoutShape: bricks.filter((b) => !b.shape).length,
    total: bricks.length,
  };
}

/** Zones compactées pour l'aperçu du super admin (TopoJSON : frontières communes et coordonnées entières). */
export type MapTopology = {
  /** Objet « zones » : une géométrie par zone, propriétés c (code), d (département), s (secteur), a (PDS). */
  topology: unknown;
  sectors: Omit<SectorInfo, "outline">[];
  withoutShape: number;
  total: number;
};

/**
 * Carte d'un client sous forme de TopoJSON : ~3 à 5 fois plus léger que le GeoJSON des contours,
 * et le navigateur reconstruit lui-même les contours des secteurs (fusion des zones).
 */
export async function getMapTopology(clientId: string): Promise<MapTopology> {
  const [bricks, reps] = await Promise.all([
    db.brick.findMany({
      where: { clientId },
      select: {
        code: true,
        department: true,
        territory: true,
        shape: true,
        _count: { select: { accounts: true } },
      },
      orderBy: { code: "asc" },
    }),
    db.user.findMany({
      where: { clientId, role: "FIELD_USER", status: "ACTIVE", primaryTerritory: { not: null } },
      select: { firstName: true, lastName: true, primaryTerritory: true },
    }),
  ]);

  const features: Feature[] = bricks
    .filter((b) => b.shape)
    .map((b) => ({
      type: "Feature",
      geometry: b.shape as unknown as Geometry,
      properties: { c: b.code, d: b.department, s: b.territory, a: b._count.accounts },
    }));
  // Quantification 1e5 : précision ~1 m sur la France, largement suffisante pour l'affichage.
  const collection: FeatureCollection = { type: "FeatureCollection", features };
  const topo = topology({ zones: collection }, 1e5);

  const sectors = new Map<string, Omit<SectorInfo, "outline">>();
  for (const b of bricks) {
    if (!b.territory) continue;
    const s = sectors.get(b.territory) ?? { code: b.territory, zones: 0, accounts: 0, reps: [] };
    s.zones += 1;
    s.accounts += b._count.accounts;
    sectors.set(b.territory, s);
  }
  for (const r of reps) {
    sectors.get(r.primaryTerritory!)?.reps.push(`${r.firstName} ${r.lastName}`);
  }

  return {
    topology: topo,
    sectors: [...sectors.values()].sort((a, b) => a.code.localeCompare(b.code)),
    withoutShape: bricks.filter((b) => !b.shape).length,
    total: bricks.length,
  };
}
