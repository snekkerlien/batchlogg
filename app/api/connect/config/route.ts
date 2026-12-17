import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Public sign-in settings for Batchlogg Connect. The anon key is already public in the web app.
export function GET() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return NextResponse.json({ error: "Batchlogg Connect is not configured" }, { status: 503 });
  }
  return NextResponse.json({ apiVersion: 1, supabaseUrl, supabaseAnonKey });
}
