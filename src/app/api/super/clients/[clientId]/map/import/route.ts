import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { progressResponse } from "@/lib/import-stream";
import { routeUser } from "@/lib/route-auth";
import { runUgaImport } from "@/lib/uga/run-import";

// Import de la carte d'un client par le super admin (même traitement que l'onglet Carte).
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/super/clients/[clientId]/map/import">,
) {
  const user = await routeUser("SUPER_ADMIN");
  // En connexion « en tant que », la session est celle de l'utilisateur cible : refusé.
  if (!user || user.impersonator) return new NextResponse(null, { status: 403 });
  const { clientId } = await ctx.params;
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) return new NextResponse(null, { status: 404 });
  const formData = await request.formData();
  return progressResponse(async (report) => {
    const result = await runUgaImport(client.id, formData, report);
    if (result.ok && result.applied !== undefined) revalidatePath("/", "layout");
    return result;
  });
}
