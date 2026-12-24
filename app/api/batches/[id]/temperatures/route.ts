import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { MANUAL_TEMPERATURE_SOURCE } from "@/lib/brewing/temperatures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
type RouteContext = { params: { id: string } };

async function authorize(batchId: string) {
  if (!UUID_PATTERN.test(batchId)) {
    return { response: NextResponse.json({ error: "Invalid batch ID" }, { status: 400 }) };
  }
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  const access = await getAccessibleBatches(serviceRole, user.id, [batchId]);
  if ("error" in access) {
    return { response: NextResponse.json({ error: access.error }, { status: access.status }) };
  }
  return { serviceRole };
}

// Temperatures logged without gravity, by hand or by a device that does not measure it.
export async function GET(_request: Request, { params }: RouteContext) {
  const auth = await authorize(params.id);
  if ("response" in auth) return auth.response;
  const { serviceRole } = auth;

  // Newest first, so the oldest are the ones left out of a very long history.
  const rows: { id: string; device_name: string; temperature_c: number | string; created_at: string }[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const { data, error } = await serviceRole
      .from("batch_temperatures")
      .select("id, device_name, temperature_c, created_at")
      .eq("batch_id", params.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) {
      console.error("Could not load the temperature history", error);
      return NextResponse.json({ error: "Could not load the temperature history" }, { status: 500 });
    }
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) break;
  }
  return NextResponse.json({
    temperatures: rows.reverse().map((row) => ({
      id: row.id,
      device: row.device_name === MANUAL_TEMPERATURE_SOURCE ? null : row.device_name,
      temperatureC: Number(row.temperature_c),
      at: row.created_at,
    })),
  });
}

// Deletes one temperature, or all from one device.
export async function DELETE(request: Request, { params }: RouteContext) {
  const body: unknown = await request.json().catch(() => null);
  const { id, device } = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const byId = typeof id === "string" && UUID_PATTERN.test(id);
  if (!byId && (id !== undefined || typeof device !== "string" || !device)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const auth = await authorize(params.id);
  if ("response" in auth) return auth.response;

  const { error } = await auth.serviceRole
    .from("batch_temperatures")
    .delete()
    .eq("batch_id", params.id)
    .eq(byId ? "id" : "device_name", (byId ? id : device) as string);
  if (error) {
    console.error("Could not delete the temperature", error);
    return NextResponse.json({ error: "Could not delete the temperature" }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}
