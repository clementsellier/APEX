"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ImportProgressBar } from "@/components/import-progress-bar";
import { postWithProgress, type ImportProgress } from "@/lib/import-progress";
import type { ImportResult } from "@/lib/uga/run-import";
import { ZoneList } from "./zone-list";

type Property = { name: string; distinct: number; examples: string[] };
type Detected = { features: number; properties: Property[] };
type Mapping = { code: string; sector: string; department: string };

const NAMES = {
  code: /^(uga|brick|code|code_?zone|zone|zone_?code|id_?zone|cod_?brick)$/i,
  sector: /sect|territ/i,
  department: /^(dep|dept|departement|département|code_?dep|insee_?dep)$/i,
};

/** Lit les propriétés des zones dans le navigateur (sans envoyer le fichier) pour proposer un choix. */
async function detect(file: File): Promise<Detected | null> {
  try {
    const geo = JSON.parse(await file.text());
    if (geo?.type !== "FeatureCollection" || !Array.isArray(geo.features)) return null;
    const values = new Map<string, Set<string>>();
    for (const f of geo.features) {
      for (const [k, v] of Object.entries(f?.properties ?? {})) {
        if (v === null || typeof v === "object") continue;
        const set = values.get(k) ?? new Set<string>();
        set.add(String(v));
        values.set(k, set);
      }
    }
    return {
      features: geo.features.length,
      properties: [...values.entries()].map(([name, set]) => ({
        name,
        distinct: set.size,
        examples: [...set].slice(0, 3),
      })),
    };
  } catch {
    return null;
  }
}

/** Propose les propriétés les plus probables : nom connu, sinon une propriété unique par zone. */
function guess({ features, properties }: Detected): Mapping {
  const byName = (re: RegExp) => properties.find((p) => re.test(p.name))?.name ?? "";
  const unique = properties.find((p) => p.distinct === features)?.name ?? "";
  return {
    code: byName(NAMES.code) || unique,
    sector: byName(NAMES.sector),
    department: byName(NAMES.department),
  };
}

/**
 * Import du découpage territorial en deux temps : analyse (aperçu des changements), puis import.
 * Les fichiers restent dans le navigateur entre les deux étapes et sont renvoyés à l'import.
 * `endpoint` : par défaut, la carte du client de l'admin connecté ; le super admin passe la route
 * du client choisi. Une barre suit l'envoi des fichiers puis le traitement sur le serveur.
 */
export function UgaImport({
  endpoint = "/api/admin/map/import",
}: {
  endpoint?: string;
} = {}) {
  const t = useTranslations("Admin.map.import");
  const router = useRouter();
  const geo = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLInputElement>(null);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [geoError, setGeoError] = useState(false);
  const [mapping, setMapping] = useState<Mapping>({ code: "", sector: "", department: "" });
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [applying, setApplying] = useState(false);

  async function onGeo() {
    setResult(null);
    const file = geo.current?.files?.[0];
    if (!file) {
      setDetected(null);
      setGeoError(false);
      return;
    }
    const d = await detect(file);
    setDetected(d);
    setGeoError(!d);
    setMapping(d ? guess(d) : { code: "", sector: "", department: "" });
  }

  function send(apply: boolean) {
    const data = new FormData();
    const g = geo.current?.files?.[0];
    const l = list.current?.files?.[0];
    if (g) {
      data.set("geo", g);
      data.set("codeKey", mapping.code);
      data.set("sectorKey", mapping.sector);
      data.set("departmentKey", mapping.department);
      data.set("mode", mode);
    }
    if (l) data.set("list", l);
    if (apply) data.set("apply", "1");
    setBusy(true);
    setApplying(apply);
    setProgress({ step: "upload", done: 0 });
    postWithProgress<ImportResult>(endpoint, data, setProgress)
      .catch(() => ({ ok: false, error: "failed" }) as const)
      .then((r) => {
        setResult(r);
        if (r.ok && r.applied !== undefined) router.refresh();
      })
      .finally(() => {
        setBusy(false);
        setProgress(null);
      });
  }

  const plan = result?.ok ? result.plan : null;
  const withPlans = new Set(plan?.movedWithPlans);
  const applied = result?.ok && result.applied !== undefined;
  const update = (key: keyof Mapping) => (e: React.ChangeEvent<HTMLSelectElement>) => {
    setResult(null);
    setMapping((m) => ({ ...m, [key]: e.target.value }));
  };

  const fileClass =
    "text-sm file:mr-3 file:rounded-full file:border-0 file:bg-foreground/10 file:px-3 file:py-1.5 file:text-sm";
  const selectClass =
    "rounded-lg border border-black/15 bg-surface px-2.5 py-1.5 text-sm dark:border-white/20";

  return (
    <section className="flex flex-col gap-4 rounded-2xl border bg-surface border-black/10 p-5 dark:border-white/10">
      <div>
        <h2 className="font-medium">{t("title")}</h2>
        <p className="text-sm text-foreground/60">{t("intro")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">{t("geo")}</span>
          <input
            ref={geo}
            type="file"
            accept=".json,.geojson,application/geo+json,application/json"
            onChange={onGeo}
            className={fileClass}
          />
          <span className="text-xs text-foreground/50">{t("geoHint")}</span>
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">{t("list")}</span>
          <input
            ref={list}
            type="file"
            accept=".xlsx"
            onChange={() => setResult(null)}
            className={fileClass}
          />
          <span className="text-xs text-foreground/50">{t("listHint")}</span>
        </label>
      </div>

      {geoError && (
        <p
          role="alert"
          className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
        >
          {t("errors.geoInvalid")}
        </p>
      )}

      {detected && (
        <fieldset className="flex flex-col gap-3 rounded-xl bg-foreground/5 p-4">
          <legend className="sr-only">{t("mapping")}</legend>
          <p className="text-sm">
            <span className="font-medium">{t("mapping")}</span>{" "}
            <span className="text-foreground/60">
              {t("detected", { count: detected.features })}
            </span>
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["code", "sector", "department"] as const).map((key) => {
              const selected = detected.properties.find((p) => p.name === mapping[key]);
              return (
                <label key={key} className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">
                    {t(`fields.${key}`)}
                    {key === "code" && <span className="text-red-600"> *</span>}
                  </span>
                  <select value={mapping[key]} onChange={update(key)} className={selectClass}>
                    <option value="">{key === "code" ? t("choose") : t("none")}</option>
                    {detected.properties.map((p) => (
                      <option key={p.name} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <span className="truncate text-xs text-foreground/50">
                    {selected
                      ? t("examples", { values: selected.examples.join(", ") })
                      : t(`fieldHints.${key}`)}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">{t("mode")}</span>
            {(["merge", "replace"] as const).map((m) => (
              <label key={m} className="flex items-start gap-2">
                <input
                  type="radio"
                  name="mode"
                  value={m}
                  checked={mode === m}
                  onChange={() => {
                    setResult(null);
                    setMode(m);
                  }}
                  className="mt-1"
                />
                <span>
                  {t(`modes.${m}`)}
                  <span className="block text-xs text-foreground/50">{t(`modeHints.${m}`)}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {result && !result.ok && (
        <p
          role="alert"
          className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-400"
        >
          {t(`errors.${result.error}`)}
        </p>
      )}

      {plan && result?.ok && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-sm ${applied ? "bg-green-500/10" : "bg-foreground/5"}`}
        >
          <p className="font-medium">
            {applied ? t("applied", { count: result.applied! }) : t("preview")}
          </p>
          <ul className="mt-2 flex flex-col gap-1 text-foreground/80">
            <li>{t("total", { count: plan.total })}</li>
            {plan.shapes > 0 && <li>{t("shapes", { count: plan.shapes })}</li>}
            {result.skipped > 0 && <li>{t("skipped", { count: result.skipped })}</li>}
            <ZoneList
              summary={t("created", { count: plan.created.length })}
              columns={[t("zoneList.zone")]}
              rows={plan.created.map((c) => [c])}
              filename="zones-nouvelles.csv"
            />
            <ZoneList
              summary={t("moved", { count: plan.moved.length })}
              columns={[
                t("zoneList.zone"),
                t("zoneList.from"),
                t("zoneList.to"),
                t("zoneList.plans"),
              ]}
              // Les zones ciblées par des plans d'abord : ce sont celles à vérifier.
              rows={plan.moved
                .map((m) => [m.code, m.from, m.to, withPlans.has(m.code) ? "⚠" : ""])
                .sort((a, b) => (b[3] ? 1 : 0) - (a[3] ? 1 : 0))}
              filename="zones-changement-secteur.csv"
            />
            {mode === "replace" && (
              <ZoneList
                summary={t("removed", { count: plan.removed.length })}
                columns={[t("zoneList.zone")]}
                rows={plan.removed.map((c) => [c])}
                filename="zones-supprimees.csv"
              />
            )}
            {plan.withoutShape.length > 0 && (
              <ZoneList
                summary={t("withoutShape", { count: plan.withoutShape.length })}
                columns={[t("zoneList.zone")]}
                rows={plan.withoutShape.map((c) => [c])}
                filename="zones-sans-contour.csv"
              />
            )}
            {plan.sectors.length > 0 && (
              <ZoneList
                summary={t("sectors", { count: plan.sectors.length })}
                columns={[t("zoneList.sector"), t("zoneList.zones")]}
                rows={plan.sectors.map((s) => [s.code, s.count])}
                filename="secteurs.csv"
              />
            )}
            {plan.movedWithPlans.length > 0 && (
              <li className="mt-1 text-amber-800 dark:text-amber-300">
                ⚠ {t("movedWithPlans", { count: plan.movedWithPlans.length })}
              </li>
            )}
            {plan.kept.length > 0 && (
              <ZoneList
                warn
                summary={
                  <>
                    ⚠{" "}
                    {t("kept", {
                      count: plan.kept.length,
                      accounts: plan.kept.reduce((s, k) => s + k.accounts, 0),
                    })}
                  </>
                }
                columns={[t("zoneList.zone"), t("zoneList.accounts")]}
                rows={[...plan.kept]
                  .sort((a, b) => b.accounts - a.accounts)
                  .map((k) => [k.code, k.accounts])}
                filename="zones-gardees-sans-contour.csv"
              />
            )}
          </ul>
        </div>
      )}

      {busy && progress && (
        <ImportProgressBar progress={progress} mode={applying ? "apply" : "analyze"} />
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => send(false)}
          disabled={busy || geoError || (!!detected && !mapping.code)}
          className="rounded-full border border-black/15 px-4 py-2 text-sm transition hover:bg-foreground/5 disabled:opacity-50 dark:border-white/20"
        >
          {busy && !applying ? t("analyzing") : t("analyze")}
        </button>
        {plan && !applied && (
          <button
            type="button"
            onClick={() => send(true)}
            disabled={busy}
            className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition hover:opacity-90 disabled:opacity-50"
          >
            {busy ? t("importing") : t("apply")}
          </button>
        )}
      </div>
    </section>
  );
}
