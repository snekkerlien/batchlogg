import { NextResponse } from "next/server";
import { premiumGateResponse } from "@/lib/auth/plan";
import { matchProducts, type WantedItem } from "@/lib/shop/matchProducts";
import { loadCatalogue, readWantedItem } from "@/lib/shop/request";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ITEMS = 300;
const MAX_BODY = 100_000;

/** Finds products for a shopping list. The shop is never told what is on it. */
export async function POST(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;

  let body: unknown = null;
  try {
    const text = await request.text();
    if (text.length <= MAX_BODY) body = JSON.parse(text);
  } catch {
    // Answered below.
  }
  const listed: unknown = (body as { items?: unknown } | null)?.items;
  const items = Array.isArray(listed) && listed.length <= MAX_ITEMS ? listed.map(readWantedItem) : [];
  if (!items.length || items.includes(null)) {
    return NextResponse.json({ error: "One or more shopping-list items are invalid" }, { status: 400 });
  }

  try {
    const matches = matchProducts(items as WantedItem[], await loadCatalogue());
    return NextResponse.json({ matches }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not read the shop's products", error);
    return NextResponse.json({ error: "Could not reach the shop. Try again in a little while." }, { status: 503 });
  }
}
