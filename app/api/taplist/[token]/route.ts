import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { loadTapList } from "@/lib/taproom/tapList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { token: string } }) {
  try {
    const tapList = await loadTapList(supabaseServer().serviceRole, params.token);
    return tapList
      ? NextResponse.json({ tapList })
      : NextResponse.json({ error: "Not found" }, { status: 404 });
  } catch (error) {
    console.error("Could not load a tap list", error);
    return NextResponse.json({ error: "Could not load the tap list" }, { status: 500 });
  }
}
