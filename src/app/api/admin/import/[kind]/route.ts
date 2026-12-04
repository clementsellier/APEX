import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { progressResponse } from "@/lib/import-stream";
import { isImportKind } from "@/lib/imports";
import { runDataImport } from "@/lib/imports/run";
import { routeUser } from "@/lib/route-auth";

// Imports de l'onglet Données (PDS, qualifications, activité équipe, utilisateurs, plans) pour le
// client de l'admin connecté, avec l'avancement diffusé au fur et à mesure.
export async function POST(request: NextRequest, ctx: RouteContext<"/api/admin/import/[kind]">) {
  const admin = await routeUser("CLIENT_ADMIN");
  if (!admin?.clientId) return new NextResponse(null, { status: 403 });
  const { kind } = await ctx.params;
  if (!isImportKind(kind)) return new NextResponse(null, { status: 404 });
  const owner = { id: admin.id, clientId: admin.clientId };
  const formData = await request.formData();
  return progressResponse(async (report) => {
    const result = await runDataImport(kind, owner, formData, report);
    if (result.ok && result.applied !== undefined) revalidatePath("/", "layout");
    return result;
  });
}
