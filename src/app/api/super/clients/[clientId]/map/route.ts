import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { getMapTopology } from "@/lib/admin-map";

// Aperçu de la carte d'un client pour le super admin, chargé à la demande par la fiche client.
// L'URL porte la version du découpage (?v=…) : le navigateur garde la réponse en cache tant que
// la carte ne change pas, et la recharge dès qu'un import ou une sectorisation la modifie.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/super/clients/[clientId]/map">,
) {
  const session = await auth();
  if (!session?.user?.id) return new NextResponse(null, { status: 401 });
  // En connexion « en tant que », la session est celle de l'utilisateur cible : refusé.
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { role: true, status: true },
  });
  if (user?.role !== "SUPER_ADMIN" || user.status !== "ACTIVE") {
    return new NextResponse(null, { status: 403 });
  }

  const { clientId } = await ctx.params;
  const client = await db.client.findUnique({ where: { id: clientId }, select: { id: true } });
  if (!client) return new NextResponse(null, { status: 404 });

  const body = JSON.stringify(await getMapTopology(client.id));
  return new NextResponse(body, {
    headers: {
      "Content-Type": "application/json",
      // Taille réelle des données (la réponse est compressée) : barre de progression du téléchargement.
      "X-Raw-Length": String(Buffer.byteLength(body)),
      "Cache-Control": request.nextUrl.searchParams.has("v")
        ? "private, max-age=86400"
        : "private, no-cache",
    },
  });
}
