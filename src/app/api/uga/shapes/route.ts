import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";

// Contours de toutes les zones du client de l'utilisateur (≈ 750 Ko pour les UGA IQVIA), chargés
// à la demande par la vue « France » des cartes. Mis en cache par le navigateur pendant une heure :
// le client figure dans l'URL, pour qu'une connexion « en tant que » vers un autre client ne
// reprenne pas la carte du précédent.
export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return new NextResponse(null, { status: 401 });
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { clientId: true, status: true },
  });
  const clientId = user?.status === "ACTIVE" ? user.clientId : null;
  if (!clientId) return new NextResponse(null, { status: 403 });
  if (request.nextUrl.searchParams.get("client") !== clientId) {
    return new NextResponse(null, { status: 400 });
  }

  const bricks = await db.brick.findMany({
    where: { clientId, NOT: { shape: { equals: Prisma.AnyNull } } },
    select: { code: true, territory: true, shape: true },
    orderBy: { code: "asc" },
  });
  return NextResponse.json(
    { zones: bricks.map((b) => ({ code: b.code, sector: b.territory, geometry: b.shape })) },
    { headers: { "Cache-Control": "private, max-age=3600" } },
  );
}
