import type { SupabaseClient } from "@supabase/supabase-js";
import { listActiveBatches, type ActiveBatch } from "@/lib/connect/batches";
import { raptDeviceName, raptReadingId, raptTemperatureId } from "@/lib/connect/raptStream";

export type DeviceSource = "connect" | "rapt" | "camera";

export interface BrewingDevice {
  id: string;
  source: DeviceSource;
  externalId: string;
  name: string;
  kind: string;
  gravity: number | null;
  temperatureC: number | null;
  targetTemperatureC: number | null;
  lastSeenAt: string;
  // Whether a camera is being shared now. Always false for other devices.
  sharing: boolean;
  // The PC that last sent a reading. Null for RAPT, which does not use one.
  computerName: string | null;
  batchId: string | null;
  batchName: string | null;
  hidden: boolean;
  // The batch can only be changed on the PC, because its Connect version is too old.
  managedByComputer: boolean;
}

const CONNECT_COLUMNS =
  "id, external_id, name, kind, latest_sg, latest_temperature_c, target_temperature_c, last_seen_at, last_session_id, hidden, managed_by_computer";
const RAPT_COLUMNS =
  "id, external_id, name, batch_id, gravity, temperature_c, target_temperature_c, last_received_at";
// A device's latest reading is saved with the batch right away unless it is older than this.
const RECENT_READING_MS = 60 * 60 * 1000;

const toNumber = (value: unknown) => (value === null || value === undefined ? null : Number(value));

function fromConnect(row: any, computerName: string | null, batch: ActiveBatch | undefined): BrewingDevice {
  return {
    id: row.id,
    source: "connect",
    externalId: row.external_id,
    name: row.name,
    kind: row.kind,
    gravity: toNumber(row.latest_sg),
    temperatureC: toNumber(row.latest_temperature_c),
    targetTemperatureC: toNumber(row.target_temperature_c),
    lastSeenAt: row.last_seen_at,
    sharing: false,
    computerName,
    batchId: batch?.id ?? null,
    batchName: batch?.name ?? null,
    hidden: row.hidden,
    managedByComputer: row.managed_by_computer,
  };
}

function fromRapt(row: any, batch: ActiveBatch | undefined): BrewingDevice {
  return {
    id: row.id,
    source: "rapt",
    externalId: row.external_id,
    name: raptDeviceName(row.name, row.external_id),
    // Only hydrometers report gravity.
    kind: row.gravity === null ? "rapt_controller" : "rapt_pill",
    gravity: toNumber(row.gravity),
    temperatureC: toNumber(row.temperature_c),
    targetTemperatureC: toNumber(row.target_temperature_c),
    lastSeenAt: row.last_received_at,
    sharing: false,
    computerName: null,
    batchId: batch?.id ?? null,
    batchName: batch?.name ?? null,
    hidden: false,
    managedByComputer: false,
  };
}

function fromCamera(row: any, sharing: boolean, batch: ActiveBatch | undefined): BrewingDevice {
  return {
    id: row.id,
    source: "camera",
    externalId: row.camera_key,
    name: row.name,
    kind: "camera",
    gravity: null,
    temperatureC: null,
    targetTemperatureC: null,
    lastSeenAt: row.last_shared_at,
    sharing,
    computerName: row.computer_name,
    batchId: batch?.id ?? null,
    batchName: batch?.name ?? null,
    hidden: false,
    managedByComputer: false,
  };
}

// Cameras that are shared now, and those that return to a batch the next time they are shared. Problems
// with cameras never keep the other devices from loading.
async function loadCameras(serviceRole: SupabaseClient, userId: string) {
  const [cameras, sessions] = await Promise.all([
    serviceRole
      .from("brewcam_cameras")
      .select("id, camera_key, name, computer_name, batch_id, last_shared_at")
      .eq("user_id", userId)
      .order("last_shared_at", { ascending: false })
      .limit(100),
    serviceRole
      .from("brewcam_sessions")
      .select("camera_id")
      .eq("user_id", userId)
      .not("camera_id", "is", null)
      .is("ended_at", null)
      .gt("expires_at", new Date().toISOString()),
  ]);
  if (cameras.error || sessions.error) {
    console.error("Could not load BrewCam cameras", cameras.error ?? sessions.error);
    return [];
  }
  const shared = new Set((sessions.data ?? []).map((session) => session.camera_id));
  return (cameras.data ?? [])
    .map((row) => ({ row, sharing: shared.has(row.id) }))
    .filter(({ row, sharing }) => sharing || row.batch_id !== null);
}

// The user's devices and the batches they can be connected to. Null when they could not be loaded.
// A device connected to a batch the user can no longer reach is shown as not connected.
export async function loadUserDevices(
  serviceRole: SupabaseClient,
  userId: string
): Promise<{ devices: BrewingDevice[]; batches: ActiveBatch[] } | null> {
  const [connect, rapt, batches, cameras] = await Promise.all([
    serviceRole
      .from("connect_devices")
      .select(CONNECT_COLUMNS)
      .eq("user_id", userId)
      .order("last_seen_at", { ascending: false })
      .limit(200),
    serviceRole
      .from("rapt_devices")
      .select(RAPT_COLUMNS)
      .eq("user_id", userId)
      .order("last_received_at", { ascending: false }),
    listActiveBatches(serviceRole, userId),
    loadCameras(serviceRole, userId),
  ]);
  if (connect.error || rapt.error || !batches) {
    console.error("Could not load brewing devices", connect.error ?? rapt.error);
    return null;
  }
  const rows = connect.data ?? [];
  const sessionIds = [...new Set(rows.map((row) => row.last_session_id).filter(Boolean))];
  const [links, sessions] = await Promise.all([
    rows.length
      ? serviceRole
          .from("connect_device_links")
          .select("device_id, batch_id")
          .in("device_id", rows.map((row) => row.id))
          .is("ended_at", null)
      : { data: [], error: null },
    sessionIds.length
      ? serviceRole.from("connect_sessions").select("id, computer_name").in("id", sessionIds)
      : { data: [], error: null },
  ]);
  if (links.error || sessions.error) {
    console.error("Could not load brewing device links", links.error ?? sessions.error);
    return null;
  }
  const batchById = new Map(batches.map((batch) => [batch.id, batch]));
  const batchIdByDevice = new Map((links.data ?? []).map((link) => [link.device_id, link.batch_id]));
  const computers = new Map((sessions.data ?? []).map((session) => [session.id, session.computer_name]));
  return {
    batches,
    devices: [
      ...rows.map((row) =>
        fromConnect(
          row,
          computers.get(row.last_session_id) ?? null,
          batchById.get(batchIdByDevice.get(row.id))
        )
      ),
      ...(rapt.data ?? []).map((row) => fromRapt(row, batchById.get(row.batch_id))),
      ...cameras.map(({ row, sharing }) => fromCamera(row, sharing, batchById.get(row.batch_id))),
    ],
  };
}

// Devices other brewers have connected to a shared batch. Null when they could not be loaded.
export async function loadOtherBatchDevices(
  serviceRole: SupabaseClient,
  userId: string,
  batch: ActiveBatch
): Promise<BrewingDevice[] | null> {
  const [links, rapt] = await Promise.all([
    serviceRole
      .from("connect_device_links")
      .select("device_id")
      .eq("batch_id", batch.id)
      .is("ended_at", null),
    serviceRole.from("rapt_devices").select(RAPT_COLUMNS).eq("batch_id", batch.id).neq("user_id", userId),
  ]);
  const ids = (links.data ?? []).map((link) => link.device_id);
  const connect = ids.length
    ? await serviceRole.from("connect_devices").select(CONNECT_COLUMNS).in("id", ids).neq("user_id", userId)
    : { data: [], error: null };
  const error = links.error ?? rapt.error ?? connect.error;
  if (error) {
    console.error("Could not load devices for a shared batch", error);
    return null;
  }
  return [
    ...(connect.data ?? []).map((row) => fromConnect(row, null, batch)),
    ...(rapt.data ?? []).map((row) => fromRapt(row, batch)),
  ];
}

// Saves the device's latest reading with the batch it was just connected to, so the brewer does not
// have to wait for the next one. A reading already saved with another batch stays there.
export async function saveLatestReading(
  serviceRole: SupabaseClient,
  source: DeviceSource,
  deviceId: string,
  batchId: string
) {
  const { data, error } =
    source === "connect"
      ? await serviceRole
          .from("connect_devices")
          .select("id, external_id, name, sg:latest_sg, temperature_c:latest_temperature_c, at:last_seen_at, reading_id:latest_reading_id")
          .eq("id", deviceId)
          .maybeSingle()
      : await serviceRole
          .from("rapt_devices")
          .select("id, external_id, name, sg:gravity, temperature_c, at:last_received_at")
          .eq("id", deviceId)
          .maybeSingle();
  if (error) return console.error("Could not load the latest device reading", error);
  if (!data || Date.now() - Date.parse(data.at) > RECENT_READING_MS) return;
  if (data.sg === null) {
    if (data.temperature_c === null) return;
    const { error: temperatureError } = await serviceRole.from("batch_temperatures").upsert(
      {
        id: raptTemperatureId(data.id, batchId, Date.parse(data.at)),
        batch_id: batchId,
        device_name: raptDeviceName(data.name, data.external_id),
        temperature_c: data.temperature_c,
        created_at: data.at,
      },
      { onConflict: "id", ignoreDuplicates: true }
    );
    if (temperatureError) console.error("Could not save the latest device temperature", temperatureError);
    return;
  }
  const readingId = "reading_id" in data ? data.reading_id : raptReadingId(data.id, Date.parse(data.at));
  if (!readingId) return;
  const { error: saveError } = await serviceRole.from("sg_readings").upsert(
    {
      batch_id: batchId,
      sg: data.sg,
      temperature_c: data.temperature_c,
      source: "connect",
      ...(source === "connect" ? { connect_device_id: data.id } : {}),
      client_reading_id: readingId,
      created_at: data.at,
    },
    { onConflict: "client_reading_id", ignoreDuplicates: true }
  );
  if (saveError) console.error("Could not save the latest device reading", saveError);
}
