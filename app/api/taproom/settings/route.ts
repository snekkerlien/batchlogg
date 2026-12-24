import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { parseGlassSize } from "@/lib/taproom/pours";
import { authorizeTaproomRequest, SETTINGS_COLUMNS, toTaproomSettings } from "@/lib/taproom/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Saves only the settings that are sent. new_link replaces the tap list link, so the old one stops working.
export async function PATCH(request: Request) {
  const access = await authorizeTaproomRequest();
  if ("response" in access) return access.response;
  const { serviceRole, user } = access;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const changes: Record<string, unknown> = {};
  if ("glass_size_l" in body) {
    const size = parseGlassSize(body.glass_size_l);
    if (size === null) return NextResponse.json({ error: "Choose a valid glass size" }, { status: 400 });
    changes.glass_size_l = size;
  }
  if ("tap_list_name" in body) {
    const name = typeof body.tap_list_name === "string" ? body.tap_list_name.trim() : "";
    if (name.length > 60) return NextResponse.json({ error: "Enter a name up to 60 characters" }, { status: 400 });
    changes.tap_list_name = name || null;
  }
  for (const key of ["tap_list_enabled", "guests_can_pour"] as const) {
    if (!(key in body)) continue;
    if (typeof body[key] !== "boolean") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    changes[key] = body[key];
  }

  if (body.new_link === true || changes.tap_list_enabled === true) {
    const { data, error } = await serviceRole
      .from("taproom_settings")
      .select("tap_list_token")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      console.error("Could not load Taproom settings", error);
      return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
    }
    if (body.new_link === true || !data?.tap_list_token) {
      changes.tap_list_token = randomBytes(32).toString("base64url");
    }
  }
  if (Object.keys(changes).length === 0) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const { data, error } = await serviceRole
    .from("taproom_settings")
    .upsert({ user_id: user.id, ...changes, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
    .select(SETTINGS_COLUMNS)
    .single();
  if (error || !data) {
    console.error("Could not save Taproom settings", error);
    return NextResponse.json({ error: "Could not save the taproom" }, { status: 500 });
  }
  return NextResponse.json({ settings: toTaproomSettings(data) });
}
