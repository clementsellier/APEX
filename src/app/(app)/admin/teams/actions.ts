"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireClientAdmin } from "@/lib/dal";
import { Prisma } from "@/generated/prisma/client";

const teamSchema = z.object({
  name: z.string().trim().min(1).max(50),
  bu: z
    .string()
    .trim()
    .max(100)
    .transform((v) => v || null),
});

export type TeamError = "required" | "nameTaken" | "hasUsers" | "failed";
export type TeamFormState = {
  ok?: boolean;
  error?: TeamError;
  values?: { name: string; bu: string };
};

function read(formData: FormData) {
  const raw = { name: String(formData.get("name") ?? ""), bu: String(formData.get("bu") ?? "") };
  return { raw, parsed: teamSchema.safeParse(raw) };
}

const taken = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

export async function createTeam(_prev: TeamFormState, formData: FormData): Promise<TeamFormState> {
  const { clientId } = await requireClientAdmin();
  const { raw, parsed } = read(formData);
  if (!parsed.success) return { error: "required", values: raw };
  try {
    await db.team.create({ data: { ...parsed.data, clientId } });
  } catch (e) {
    return { error: taken(e) ? "nameTaken" : "failed", values: raw };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Renommer une équipe met à jour ses utilisateurs (clé étrangère en cascade). */
export async function updateTeam(
  name: string,
  _prev: TeamFormState,
  formData: FormData,
): Promise<TeamFormState> {
  const { clientId } = await requireClientAdmin();
  const { raw, parsed } = read(formData);
  if (!parsed.success) return { error: "required", values: raw };
  try {
    await db.team.update({ where: { clientId_name: { clientId, name } }, data: parsed.data });
  } catch (e) {
    return { error: taken(e) ? "nameTaken" : "failed", values: raw };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Une équipe encore attribuée à des utilisateurs ne se supprime pas. */
export async function deleteTeam(name: string): Promise<TeamFormState> {
  const { clientId } = await requireClientAdmin();
  if (await db.user.count({ where: { clientId, team: name } })) return { error: "hasUsers" };
  try {
    await db.team.delete({ where: { clientId_name: { clientId, name } } });
  } catch {
    return { error: "failed" };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const configSchema = z.object({
  qualifs: z
    .array(
      z.object({
        label: z.string().min(1).max(100),
        title: z.string().trim().max(60),
        visible: z.boolean(),
      }),
    )
    .max(200),
  kpis: z
    .array(
      z.object({
        key: z.string().min(1).max(20),
        title: z.string().trim().max(60),
        visible: z.boolean(),
      }),
    )
    .max(50),
});

export type TeamConfigInput = z.infer<typeof configSchema>;
export type TeamConfigState = { ok?: boolean; error?: "failed" };

/**
 * Enregistre la configuration d'une équipe : qualifications et KPI affichés, ordre (celui de la
 * liste) et libellés. `qualifs` vide = configuration des qualifications retirée (toutes affichées).
 */
export async function saveTeamConfig(
  team: string,
  input: TeamConfigInput,
): Promise<TeamConfigState> {
  const { clientId } = await requireClientAdmin();
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) return { error: "failed" };
  const { qualifs, kpis } = parsed.data;
  const [exists, known] = await Promise.all([
    db.team.findUnique({
      where: { clientId_name: { clientId, name: team } },
      select: { name: true },
    }),
    db.kpiDefinition.findMany({ select: { key: true } }),
  ]);
  if (!exists) return { error: "failed" };
  const kpiKeys = new Set(known.map((k) => k.key));
  if (kpis.some((k) => !kpiKeys.has(k.key))) return { error: "failed" };
  try {
    await db.$transaction([
      db.teamQualif.deleteMany({ where: { clientId, team } }),
      db.teamKpi.deleteMany({ where: { clientId, team } }),
      db.teamQualif.createMany({
        data: qualifs.map((q, position) => ({
          clientId,
          team,
          label: q.label,
          displayLabel: q.title && q.title !== q.label ? q.title : null,
          visible: q.visible,
          position,
        })),
        skipDuplicates: true,
      }),
      db.teamKpi.createMany({
        data: kpis.map((k, position) => ({
          clientId,
          team,
          kpiKey: k.key,
          label: k.title || null,
          visible: k.visible,
          position,
        })),
        skipDuplicates: true,
      }),
    ]);
  } catch {
    return { error: "failed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

// Champ vide = coût non renseigné (les plans de l'équipe ne sont alors pas chiffrés).
const optionalNumber = (max: number, int: boolean) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v.replace(",", "."))))
    .pipe(
      (int ? z.number().int() : z.number()).min(0).max(max).nullable(),
    );

const costsSchema = z.object({
  dayCost: optionalNumber(100_000, true),
  callsPerDay: optionalNumber(50, false).refine((v) => v === null || v > 0),
  evtAttCost: optionalNumber(100_000, true),
  aemailCost: optionalNumber(100_000, true),
});

export type TeamCostsState = { ok?: boolean; error?: "invalid" | "failed" };

/** Coûts de l'équipe, utilisés pour chiffrer ses plans (journée, rythme de visites, unités). */
export async function saveTeamCosts(
  team: string,
  _prev: TeamCostsState,
  formData: FormData,
): Promise<TeamCostsState> {
  const { clientId } = await requireClientAdmin();
  const parsed = costsSchema.safeParse({
    dayCost: String(formData.get("dayCost") ?? ""),
    callsPerDay: String(formData.get("callsPerDay") ?? ""),
    evtAttCost: String(formData.get("evtAttCost") ?? ""),
    aemailCost: String(formData.get("aemailCost") ?? ""),
  });
  if (!parsed.success) return { error: "invalid" };
  try {
    await db.team.update({ where: { clientId_name: { clientId, name: team } }, data: parsed.data });
  } catch {
    return { error: "failed" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
