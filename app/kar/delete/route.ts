export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { supabaseServer } from "../../../lib/supabase/supabaseServerFinal";

export async function POST(req: Request) {
  const form = await req.formData();
  const karId = form.get("kar_id")?.toString() ?? "";

  const { supabase } = supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(new URL("/auth/login", req.url));
  }

  const { data, error } = await supabase
    .from("kar")
    .delete()
    .eq("id", karId)
    .eq("user_id", user.id)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message ?? "Vessel not found or access denied" },
      { status: error ? 500 : 403 }
    );
  }

  return NextResponse.redirect(new URL("/dashboard", req.url));
}
