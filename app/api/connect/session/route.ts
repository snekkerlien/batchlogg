import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { canTestEquipment } from "@/lib/auth/permissions";
import { authenticateConnectRequest, checkConnectAccess } from "@/lib/connect/auth";
import { cleanComputerName } from "@/lib/connect/readings";
import { DEFAULT_ACCENT_COLOR, isAccentColor } from "@/lib/theme/accentColor";
import {
  MAX_CONNECT_SESSIONS,
  createConnectToken,
  readBearerToken,
} from "@/lib/connect/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function loadAccount(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string
) {
  const { data, error } = await serviceRole
    .from("profiles")
    .select("username, avatar_url, theme_accent_color, membership_status")
    .eq("id", userId)
    .maybeSingle();
  if (error) console.error("Could not load Connect account profile", error);
  return {
    username: typeof data?.username === "string" ? data.username : null,
    avatarUrl: typeof data?.avatar_url === "string" ? data.avatar_url : null,
    accentColor: isAccentColor(data?.theme_accent_color)
      ? data.theme_accent_color.toLowerCase()
      : DEFAULT_ACCENT_COLOR,
    equipmentTests: canTestEquipment(data?.membership_status),
  };
}

// Exchanges a Supabase access token from the Connect sign-in for a long-lived Connect token.
export async function POST(request: Request) {
  const { serviceRole } = supabaseServer();
  const accessToken = readBearerToken(request);
  if (!accessToken) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const {
    data: { user },
    error: userError,
  } = await serviceRole.auth.getUser(accessToken);
  if (userError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const computerName = cleanComputerName(
    typeof body === "object" && body !== null ? (body as Record<string, unknown>).computerName : null
  );

  const denied = await checkConnectAccess(serviceRole, user.id);
  if (denied) return denied;

  const { count, error: countError } = await serviceRole
    .from("connect_sessions")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("revoked_at", null);
  if (countError) {
    console.error("Could not count Connect sessions", countError);
    return NextResponse.json({ error: "Could not sign in to Batchlogg Connect" }, { status: 500 });
  }
  if ((count ?? 0) >= MAX_CONNECT_SESSIONS) {
    return NextResponse.json(
      { error: "Too many computers are signed in to Batchlogg Connect. Sign one out in Settings." },
      { status: 409 }
    );
  }

  const { token, hash } = createConnectToken();
  const { data: session, error: insertError } = await serviceRole
    .from("connect_sessions")
    .insert({ user_id: user.id, token_hash: hash, computer_name: computerName })
    .select("id")
    .single();
  if (insertError || !session) {
    console.error("Could not create Connect session", insertError);
    return NextResponse.json({ error: "Could not sign in to Batchlogg Connect" }, { status: 500 });
  }

  return NextResponse.json({
    token,
    sessionId: session.id,
    account: { email: user.email ?? null, ...(await loadAccount(serviceRole, user.id)) },
  });
}

export async function GET(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request);
  if ("response" in result) return result.response;

  const { data, error } = await serviceRole.auth.admin.getUserById(result.auth.userId);
  if (error) console.error("Could not load Connect account email", error);
  return NextResponse.json({
    sessionId: result.auth.sessionId,
    computerName: result.auth.computerName,
    account: {
      email: data?.user?.email ?? null,
      ...(await loadAccount(serviceRole, result.auth.userId)),
    },
  });
}

export async function DELETE(request: Request) {
  const { serviceRole } = supabaseServer();
  const result = await authenticateConnectRequest(serviceRole, request, { requireAccess: false });
  if ("response" in result) {
    return result.response.status === 401
      ? NextResponse.json({ success: true })
      : result.response;
  }

  const { error } = await serviceRole
    .from("connect_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", result.auth.sessionId);
  if (error) {
    console.error("Could not revoke Connect session", error);
    return NextResponse.json({ error: "Could not sign out of Batchlogg Connect" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
