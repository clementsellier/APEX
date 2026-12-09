"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/dal";
import { MIN_PASSWORD } from "./constants";

export type AccountState = { ok?: boolean; error?: string };

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.email().trim().toLowerCase(),
  currentPassword: z.string().optional(),
});

/** Le compte connecté lui-même, jamais pendant une connexion « en tant que ». */
async function ownAccount() {
  const user = await getCurrentUser();
  if (user.impersonator) return null;
  return db.user.findUnique({
    where: { id: user.id },
    select: { id: true, email: true, passwordHash: true },
  });
}

async function checkPassword(hash: string | null, password: string | undefined) {
  return !!hash && !!password && (await bcrypt.compare(password, hash));
}

/** Nom, prénom et e-mail. Changer d'e-mail (l'identifiant de connexion) demande le mot de passe. */
export async function updateProfile(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "invalid" };
  const { currentPassword, ...data } = parsed.data;

  const account = await ownAccount();
  if (!account) return { error: "impersonating" };
  if (data.email !== account.email && !(await checkPassword(account.passwordHash, currentPassword)))
    return { error: "wrongPassword" };

  try {
    await db.user.update({ where: { id: account.id }, data });
  } catch {
    // E-mail déjà utilisé par un autre compte.
    return { error: "emailTaken" };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(MIN_PASSWORD).max(200),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"] });

/** Changement de mot de passe : l'ancien est demandé, le nouveau saisi deux fois. */
export async function changePassword(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const parsed = passwordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const confirmIssue = parsed.error.issues.some((i) => i.path[0] === "confirm");
    const tooShort = parsed.error.issues.some((i) => i.path[0] === "newPassword");
    return { error: tooShort ? "tooShort" : confirmIssue ? "mismatch" : "invalid" };
  }
  const { currentPassword, newPassword } = parsed.data;

  const account = await ownAccount();
  if (!account) return { error: "impersonating" };
  if (!(await checkPassword(account.passwordHash, currentPassword))) return { error: "wrongPassword" };
  if (newPassword === currentPassword) return { error: "same" };

  await db.user.update({
    where: { id: account.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 10) },
  });
  return { ok: true };
}
