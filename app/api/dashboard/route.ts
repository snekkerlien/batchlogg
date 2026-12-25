import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { loadDashboard } from "@/lib/dashboard/loadDashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("Authorization") ?? "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : "";

  if (!token) {
    return NextResponse.json({ error: "Missing token" }, { status: 401 });
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    }
  );

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser(token);

  if (authError) {
    return NextResponse.json(
      { error: authError.message },
      { status: authError.status === 401 ? 401 : 500 }
    );
  }

  if (!user) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }

  const { serviceRole } = supabaseServer();
  try {
    return NextResponse.json(await loadDashboard(supabase, serviceRole, user.id), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Could not load the dashboard", error);
    return NextResponse.json({ error: "Could not load the dashboard" }, { status: 500 });
  }
}
