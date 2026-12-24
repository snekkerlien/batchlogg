import { NextResponse } from "next/server";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { guestGlassSizes, pourFromKeg, undoPour } from "@/lib/taproom/pours";
import { findTapListOwner } from "@/lib/taproom/tapList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: { token: string } };

/** Finds the owner of the tap list, when guests are allowed to log their own glasses. */
async function authorizeGuest(token: string) {
  const { serviceRole } = supabaseServer();
  try {
    const owner = await findTapListOwner(serviceRole, token);
    if (owner?.guestsCanPour) return { serviceRole, owner };
    return { response: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  } catch (error) {
    console.error("Could not check a tap list", error);
    return { response: NextResponse.json({ error: "Could not save the pour" }, { status: 500 }) };
  }
}

// Guests choose from a fixed list of glass sizes, so nobody can take an odd amount off the keg.
export async function POST(request: Request, { params }: RouteContext) {
  const guest = await authorizeGuest(params.token);
  if ("response" in guest) return guest.response;
  const body = await request.json().catch(() => null);
  if (!isUuid(body?.beer)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const { serviceRole, owner } = guest;
  if (!guestGlassSizes(owner.glassSize).includes(body.amount)) {
    return NextResponse.json({ error: "Choose a valid glass size" }, { status: 400 });
  }
  const result = await pourFromKeg(serviceRole, owner.userId, body.beer, body.amount, true);
  if (result.status === "ok") return NextResponse.json({ pourId: result.pourId }, { status: 201 });
  if (result.status === "limit") {
    return NextResponse.json({ error: "Too many glasses were logged. Please wait a few minutes." }, { status: 429 });
  }
  if (result.status === "empty") return NextResponse.json({ error: "This keg is empty" }, { status: 409 });
  if (result.status === "not_found") {
    return NextResponse.json({ error: "This keg is no longer on tap" }, { status: 404 });
  }
  return NextResponse.json({ error: "Could not save the pour" }, { status: 500 });
}

export async function DELETE(request: Request, { params }: RouteContext) {
  const guest = await authorizeGuest(params.token);
  if ("response" in guest) return guest.response;
  const pourId = new URL(request.url).searchParams.get("pour");
  if (!isUuid(pourId)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const result = await undoPour(guest.serviceRole, guest.owner.userId, pourId, true);
  if (result.status === "ok") return NextResponse.json({ ok: true });
  return result.status === "not_found"
    ? NextResponse.json({ error: "This pour can no longer be undone" }, { status: 404 })
    : NextResponse.json({ error: "Could not undo the pour" }, { status: 500 });
}
