import { NextResponse } from "next/server";
import { checkConnectAccess } from "@/lib/connect/auth";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export async function authenticateBrewCamViewer() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return {
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }

  const denied = await checkConnectAccess(serviceRole, user.id);
  if (denied) return { response: denied };
  return { user, serviceRole };
}
