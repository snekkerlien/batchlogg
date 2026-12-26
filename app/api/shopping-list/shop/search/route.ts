import { NextResponse } from "next/server";
import { premiumGateResponse } from "@/lib/auth/plan";
import { searchProducts } from "@/lib/shop/matchProducts";
import { loadCatalogue, readWantedItem } from "@/lib/shop/request";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 2_000;
const MAX_QUERY = 100;

/** Searches the shop's products for one item on the list. The shop is never told what is searched for. */
export async function POST(request: Request) {
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const accessDenied = await premiumGateResponse(serviceRole, user.id);
  if (accessDenied) return accessDenied;

  let body: { item?: unknown; query?: unknown } | null = null;
  try {
    const text = await request.text();
    if (text.length <= MAX_BODY) body = JSON.parse(text);
  } catch {
    // Answered below.
  }
  const item = readWantedItem(body?.item);
  const query = body?.query;
  if (!item || typeof query !== "string" || !query.trim() || query.length > MAX_QUERY) {
    return NextResponse.json({ error: "One or more shopping-list items are invalid" }, { status: 400 });
  }

  try {
    const found = searchProducts(item, query, await loadCatalogue());
    return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not search the shop's products", error);
    return NextResponse.json({ error: "Could not reach the shop. Try again in a little while." }, { status: 503 });
  }
}
