import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { pgOptions, TRANSACTION_OPTIONS } from "@/lib/pg-options";

// Un seul client Prisma par process (évite d'ouvrir des connexions à chaque rechargement en dev).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    adapter: new PrismaPg(pgOptions()),
    transactionOptions: TRANSACTION_OPTIONS,
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = db;
