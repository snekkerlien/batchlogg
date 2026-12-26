import { NextResponse } from "next/server";
import { premiumGateResponse } from "@/lib/auth/plan";
import { checkStock, type CartLine } from "@/lib/shop/catalogue";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LINES = 300;
const MAX_BODY = 30_000;

function readLine(value: unknown): CartLine | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, quantity } = value as Record<string, unknown>;
  if (typeof id !== "string" || !/^\d{1,20}$/.test(id)) return null;
  if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 999 * MAX_LINES) return null;
  return { id, quantity };
}

/** How many of each product the shop can deliver right now, up to the number asked for. */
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
  const listed: unknown = (body as { lines?: unknown } | null)?.lines;
  const lines = Array.isArray(listed) && listed.length <= MAX_LINES ? listed.map(readLine) : [];
  if (!lines.length || lines.includes(null)) {
    return NextResponse.json({ error: "One or more shopping-list items are invalid" }, { status: 400 });
  }
  try {
    return NextResponse.json({ stock: await checkStock(lines as CartLine[]) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not check the shop's stock", error);
    return NextResponse.json({ error: "Could not reach the shop. Try again in a little while." }, { status: 503 });
  }
}
