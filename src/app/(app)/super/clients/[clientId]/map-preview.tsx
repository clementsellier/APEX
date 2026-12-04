"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { feature, merge } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Geometry, MultiPolygon } from "geojson";
import type { AdminZone, MapTopology, SectorInfo } from "@/lib/admin-map";

// La carte (MapLibre, ~1 Mo de JavaScript) n'est chargée qu'à l'affichage de l'aperçu.
const AdminMap = dynamic(() => import("@/app/(app)/admin/map/admin-map").then((m) => m.AdminMap), {
  ssr: false,
  loading: () => <Placeholder />,
});

/** Hauteur réservée : la page ne saute pas quand la carte apparaît. */
const HEIGHT = "h-[660px]";

type Props = { c: string; d: string | null; s: string | null; a: number };
type Ready = { zones: AdminZone[]; sectors: SectorInfo[]; withoutShape: number; total: number };

/** TopoJSON → zones et contours des secteurs (fusion des zones d'un même secteur, en un passage). */
function decode(data: MapTopology): Ready {
  const topo = data.topology as Topology<{ zones: GeometryCollection<Props> }>;
  const zones: AdminZone[] = feature(topo, topo.objects.zones).features.map((f) => ({
    code: f.properties.c,
    department: f.properties.d,
    sector: f.properties.s,
    accounts: f.properties.a,
    geometry: f.geometry as Geometry,
  }));
  const bySector = new Map<string, GeometryCollection<Props>["geometries"]>();
  for (const g of topo.objects.zones.geometries) {
    const s = (g.properties as Props | undefined)?.s;
    if (!s) continue;
    const list = bySector.get(s);
    if (list) list.push(g);
    else bySector.set(s, [g]);
  }
  const sectors = data.sectors.map((s) => {
    const parts = bySector.get(s.code);
    return {
      ...s,
      outline: parts?.length
        ? (merge(topo, parts as Parameters<typeof merge>[1]) as MultiPolygon)
        : null,
    };
  });
  return { zones, sectors, withoutShape: data.withoutShape, total: data.total };
}

function Placeholder({ text }: { text?: string }) {
  return (
    <div
      className={`${HEIGHT} flex items-center justify-center rounded-xl bg-foreground/5 text-sm text-foreground/60`}
    >
      {text ?? "…"}
    </div>
  );
}

/**
 * Aperçu (lecture seule) du découpage d'un client. Chargé quand le cadre arrive à l'écran :
 * la fiche client s'affiche tout de suite, la carte suit. `version` change à chaque modification
 * du découpage : la réponse est mise en cache par le navigateur entre deux versions.
 */
export function MapPreview({ clientId, version }: { clientId: string; version: string }) {
  const t = useTranslations("Super.clients.map");
  const tMap = useTranslations("Admin.map");
  const frame = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [state, setState] = useState<{ version: string; data: Ready | null; failed: boolean }>();

  useEffect(() => {
    const el = frame.current;
    if (!el || visible) return;
    const observer = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setVisible(true),
      { rootMargin: "300px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const url = `/api/super/clients/${encodeURIComponent(clientId)}/map?v=${encodeURIComponent(version)}`;
    fetch(url, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: MapTopology) => setState({ version, data: decode(data), failed: false }))
      .catch(() => {
        if (!controller.signal.aborted) setState({ version, data: null, failed: true });
      });
    return () => controller.abort();
  }, [visible, clientId, version]);

  const current = state?.version === version ? state : undefined;
  return (
    <div
      ref={frame}
      className="rounded-2xl border bg-surface border-black/10 p-4 dark:border-white/10"
    >
      {!current ? (
        <Placeholder text={t("loading")} />
      ) : current.failed || !current.data ? (
        <Placeholder text={t("failed")} />
      ) : current.data.zones.length === 0 ? (
        <Placeholder text={tMap("empty")} />
      ) : (
        <div className="flex flex-col gap-2">
          <AdminMap zones={current.data.zones} sectors={current.data.sectors} readOnly />
          {current.data.withoutShape > 0 && (
            <p className="text-xs text-foreground/50">
              {tMap("withoutShape", {
                count: current.data.withoutShape,
                total: current.data.total,
              })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
