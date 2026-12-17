import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hasProAccess } from "@/lib/auth/plan";
import {
  hashConnectToken,
  isConnectSessionExpired,
  isConnectToken,
  readBearerToken,
} from "@/lib/connect/tokens";

const LAST_USED_REFRESH_MS = 5 * 60 * 1000;

export interface ConnectAuth {
  userId: string;
  sessionId: string;
  computerName: string;
}

function json(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

// Connect requests carry no cookies, so the middleware ban check does not run for them.
export async function checkConnectAccess(
  serviceRole: SupabaseClient,
  userId: string
): Promise<NextResponse | null> {
  const now = new Date().toISOString();
  const { data: bans, error: banError } = await serviceRole
    .from("user_restrictions")
    .select("user_id")
    .eq("user_id", userId)
    .eq("restriction_type", "ban")
    .is("revoked_at", null)
    .lte("starts_at", now)
    .or(`ends_at.is.null,ends_at.gt.${now}`)
    .limit(1);
  if (banError) {
    console.error("Could not check Connect account restrictions", banError);
    return json("Could not verify account restrictions. Please try again.", 503);
  }
  if ((bans ?? []).length > 0) return json("Your account is banned.", 403);

  try {
    if (!(await hasProAccess(serviceRole, userId))) {
      return json("Batchlogg Connect requires Pro.", 403);
    }
  } catch (error) {
    console.error("Could not verify Connect Pro access", error);
    return json("Could not verify Pro access", 500);
  }
  return null;
}

export async function authenticateConnectRequest(
  serviceRole: SupabaseClient,
  request: Request,
  { requireAccess = true }: { requireAccess?: boolean } = {}
): Promise<{ auth: ConnectAuth } | { response: NextResponse }> {
  const token = readBearerToken(request);
  if (!isConnectToken(token)) {
    return { response: json("Sign in to Batchlogg Connect again.", 401) };
  }

  const { data: session, error } = await serviceRole
    .from("connect_sessions")
    .select("id, user_id, computer_name, last_used_at, revoked_at")
    .eq("token_hash", hashConnectToken(token))
    .maybeSingle();
  if (error) {
    console.error("Could not load Connect session", error);
    return { response: json("Could not verify Connect session", 503) };
  }
  if (!session || session.revoked_at || isConnectSessionExpired(session.last_used_at)) {
    return { response: json("Sign in to Batchlogg Connect again.", 401) };
  }

  if (requireAccess) {
    const denied = await checkConnectAccess(serviceRole, session.user_id);
    if (denied) return { response: denied };
  }

  if (Date.now() - Date.parse(session.last_used_at) > LAST_USED_REFRESH_MS) {
    const { error: touchError } = await serviceRole
      .from("connect_sessions")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", session.id);
    if (touchError) console.error("Could not update Connect session use", touchError);
  }

  return {
    auth: {
      userId: session.user_id,
      sessionId: session.id,
      computerName: session.computer_name,
    },
  };
}
