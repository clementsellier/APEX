import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { progressResponse } from "@/lib/import-stream";
import { routeUser } from "@/lib/route-auth";
import { runUgaImport } from "@/lib/uga/run-import";

// Import de la carte du client de l'admin connecté (analyse, ou import avec apply=1),
// avec l'avancement diffusé au fur et à mesure (voir progressResponse).
export async function POST(request: NextRequest) {
  const admin = await routeUser("CLIENT_ADMIN");
  if (!admin?.clientId) return new NextResponse(null, { status: 403 });
  const clientId = admin.clientId;
  const formData = await request.formData();
  return progressResponse(async (report) => {
    const result = await runUgaImport(clientId, formData, report);
    if (result.ok && result.applied !== undefined) revalidatePath("/", "layout");
    return result;
  });
}
