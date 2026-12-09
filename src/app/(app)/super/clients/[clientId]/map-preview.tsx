"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { feature, merge } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import type { Geometry, MultiPolygon } from "geojson";
import type { AdminZone, MapTopology, SectorInfo } from "@/lib/admin-map";

// La carte (MapLibre, ~1 Mo de JavaScript) n'est chargée qu'à l'affichage de l'aperçu.
const loadMap = () => import("@/app/(app)/admin/map/admin-map");
const AdminMap = dynamic(() => loadMap().then((m) => m.AdminMap), {
  ssr: false,
  loading: () => <MapStarting />,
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

function Placeholder({ text, progress }: { text?: string; progress?: number }) {
  return (
    <div
      className={`${HEIGHT} flex flex-col items-center justify-center gap-3 rounded-xl bg-foreground/5 text-sm text-foreground/60`}
    >
      <span>{text ?? "…"}</span>
      {progress !== undefined && (
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-label={text}
          className="h-1.5 w-64 max-w-[70%] overflow-hidden rounded-full bg-foreground/10"
        >
          <div
            className="h-full rounded-full bg-[#2a78d6] transition-[width] duration-200 ease-out dark:bg-[#3987e5]"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** Affichage de la carte (code déjà téléchargé) : la barre reste pleine jusqu'au premier rendu. */
function MapStarting() {
  const t = useTranslations("Super.clients.map");
  return <Placeholder text={t("progress.build")} progress={100} />;
}

/** Étapes du chargement et part de la barre : préparation serveur, téléchargement, construction. */
type Phase = "prepare" | "download" | "build";
const SPAN: Record<Phase, [number, number]> = {
  prepare: [0, 30],
  download: [30, 88],
  build: [88, 100],
};

/** Lit la réponse morceau par morceau pour suivre le téléchargement (taille réelle en en-tête). */
async function readWithProgress(res: Response, onProgress: (ratio: number) => void) {
  const total = Number(res.headers.get("X-Raw-Length")) || 0;
  if (!res.body || !total) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let loaded = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    loaded += value.length;
    text += decoder.decode(value, { stream: true });
    onProgress(Math.min(1, loaded / total));
  }
  return text + decoder.decode();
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
  const [progress, setProgress] = useState<{ phase: Phase; ratio: number }>({
    phase: "prepare",
    ratio: 0.05,
  });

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
    // Pendant que le serveur prépare les données (durée inconnue), la barre avance doucement
    // sans jamais atteindre la fin de l'étape.
    let phase: Phase = "prepare";
    const creep = window.setInterval(() => {
      if (phase === "prepare") {
        setProgress((p) =>
          p.phase === "prepare"
            ? { ...p, ratio: p.ratio + (0.9 - p.ratio) * 0.08 }
            : { phase: "prepare", ratio: 0.05 },
        );
      }
    }, 150);
    // Code de la carte téléchargé en même temps que les données.
    const mapCode = loadMap();
    fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        phase = "download";
        setProgress({ phase, ratio: 0 });
        const text = await readWithProgress(res, (ratio) =>
          setProgress({ phase: "download", ratio }),
        );
        phase = "build";
        setProgress({ phase, ratio: 0.3 });
        // Laisse la barre s'afficher avant le calcul des contours (quelques dizaines de ms).
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        const data = decode(JSON.parse(text) as MapTopology);
        setProgress({ phase, ratio: 0.7 });
        await mapCode;
        if (!controller.signal.aborted) setState({ version, data, failed: false });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ version, data: null, failed: true });
      })
      .finally(() => window.clearInterval(creep));
    return () => {
      controller.abort();
      window.clearInterval(creep);
    };
  }, [visible, clientId, version]);

  const current = state?.version === version ? state : undefined;
  return (
    <div
      ref={frame}
      className="rounded-2xl border bg-surface border-black/10 p-4 dark:border-white/10"
    >
      {!current ? (
        <Placeholder
          text={t(`progress.${progress.phase}`, {
            percent: Math.round(progress.ratio * 100),
          })}
          progress={
            SPAN[progress.phase][0] +
            (SPAN[progress.phase][1] - SPAN[progress.phase][0]) * progress.ratio
          }
        />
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
