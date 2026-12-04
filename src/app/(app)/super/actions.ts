"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/dal";
import { generateTempPassword } from "@/lib/admin-users";
import { runUgaImport, type ImportResult } from "@/lib/uga/run-import";
import { Prisma } from "@/generated/prisma/client";

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const clientSchema = z.object({
  name: z.string().trim().min(1).max(200),
  country: text(100),
  addressLine1: text(200),
  addressLine2: text(200),
  postalCode: text(20),
  city: text(100),
  status: z.enum(["ACTIVE", "INACTIVE"]),
});
const CLIENT_ID = /^[A-Z0-9_-]{1,20}$/;

export type ClientField = keyof z.infer<typeof clientSchema> | "id";
export type ClientFormState = {
  ok?: boolean;
  errors?: Partial<Record<ClientField | "form", "required" | "idFormat" | "idTaken" | "failed">>;
  values?: Record<string, string>;
};

/** Création (clientId null) ou modification d'un client. L'identifiant n'est jamais modifié. */
export async function saveClient(
  clientId: string | null,
  _prev: ClientFormState,
  formData: FormData,
): Promise<ClientFormState> {
  await requireRole("SUPER_ADMIN");
  const raw = Object.fromEntries(
    [...Object.keys(clientSchema.shape), "id"].map((k) => [k, String(formData.get(k) ?? "")]),
  );
  const errors: ClientFormState["errors"] = {};
  const id = raw.id.trim().toUpperCase();
  if (!clientId && !CLIENT_ID.test(id)) errors.id = id ? "idFormat" : "required";
  const parsed = clientSchema.safeParse(raw);
  if (!parsed.success)
    for (const issue of parsed.error.issues) errors[issue.path[0] as ClientField] ??= "required";
  if (!parsed.success || Object.keys(errors).length) return { errors, values: raw };

  try {
    if (clientId) await db.client.update({ where: { id: clientId }, data: parsed.data });
    else await db.client.create({ data: { id, ...parsed.data } });
  } catch (e) {
    const taken = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
    return { errors: taken ? { id: "idTaken" } : { form: "failed" }, values: raw };
  }
  revalidatePath("/super", "layout");
  if (!clientId) redirect(`/super/clients/${id}`);
  return { ok: true };
}

export type AdminFormState = {
  error?: "required" | "invalidEmail" | "emailTaken" | "inactiveClient" | "failed";
  tempPassword?: string;
  email?: string;
};

const adminSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().pipe(z.email()),
});

/** Crée un admin client (mot de passe provisoire affiché une seule fois au super admin). */
export async function createClientAdmin(
  clientId: string,
  _prev: AdminFormState,
  formData: FormData,
): Promise<AdminFormState> {
  await requireRole("SUPER_ADMIN");
  const parsed = adminSchema.safeParse({
    firstName: formData.get("firstName") ?? "",
    lastName: formData.get("lastName") ?? "",
    email: formData.get("email") ?? "",
  });
  if (!parsed.success) {
    const emailIssue = parsed.error.issues.some(
      (i) => i.path[0] === "email" && formData.get("email"),
    );
    return { error: emailIssue ? "invalidEmail" : "required" };
  }
  const client = await db.client.findUnique({ where: { id: clientId }, select: { status: true } });
  if (!client) return { error: "failed" };
  if (client.status !== "ACTIVE") return { error: "inactiveClient" };

  const tempPassword = generateTempPassword();
  try {
    await db.user.create({
      data: {
        ...parsed.data,
        role: "CLIENT_ADMIN",
        clientId,
        passwordHash: await bcrypt.hash(tempPassword, 10),
      },
    });
  } catch (e) {
    const taken = e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
    return { error: taken ? "emailTaken" : "failed" };
  }
  revalidatePath(`/super/clients/${clientId}`);
  return { tempPassword, email: parsed.data.email };
}

/**
 * Carte et sectorisation d'un client, chargées par le super admin (même analyse puis import que
 * l'onglet Carte de l'admin client). Le client est lié côté serveur (`bind`), le rôle revérifié ici.
 */
export async function importClientMap(clientId: string, formData: FormData): Promise<ImportResult> {
  await requireRole("SUPER_ADMIN");
  if (typeof clientId !== "string" || !CLIENT_ID.test(clientId))
    return { ok: false, error: "failed" };
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) return { ok: false, error: "failed" };
  const result = await runUgaImport(client.id, formData);
  if (result.ok && result.applied !== undefined) revalidatePath("/", "layout");
  return result;
}
