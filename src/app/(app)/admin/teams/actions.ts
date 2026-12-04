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
  await requireClientAdmin();
  const { raw, parsed } = read(formData);
  if (!parsed.success) return { error: "required", values: raw };
  try {
    await db.team.create({ data: parsed.data });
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
  await requireClientAdmin();
  const { raw, parsed } = read(formData);
  if (!parsed.success) return { error: "required", values: raw };
  try {
    await db.team.update({ where: { name }, data: parsed.data });
  } catch (e) {
    return { error: taken(e) ? "nameTaken" : "failed", values: raw };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Une équipe encore attribuée à des utilisateurs ne se supprime pas. */
export async function deleteTeam(name: string): Promise<TeamFormState> {
  await requireClientAdmin();
  if (await db.user.count({ where: { team: name } })) return { error: "hasUsers" };
  try {
    await db.team.delete({ where: { name } });
  } catch {
    return { error: "failed" };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}
