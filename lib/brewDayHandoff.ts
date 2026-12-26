import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { loadBrewDayStock, type BrewDayStock } from "@/lib/brewDayStock";
import {
  brewDayImportNote,
  brewDaySummaryNote,
  IMPORTABLE_BREW_DAY_TYPES,
  type ImportableBrewDayType,
} from "@/lib/brewDays";
import { noteImageExtension } from "@/lib/notes/noteImages";

export const ACTIVE_BATCH_STATUSES = ["Aktiv", "Sekundær", "secondary", "Conditioning"];
const MIGRATION_ERROR_CODES = new Set(["42703", "PGRST204"]);
const BATCH_ACTIVITY_TYPES: Record<ImportableBrewDayType, string> = {
  note: "shared_note",
  tasting_note: "tasting_note",
  measurement: "batch_note",
  photo: "photo",
};

export class HandoffError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

type HandoffEvent = {
  id: string;
  host_id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  batch_id: string | null;
  recipe_id?: string | null;
};

export type BrewDayHandoff = {
  /** The planned brew that is finished when a batch is started from this Brew Day. */
  plan: { id: string; vesselId: string | null } | null;
  /** What was taken from the host's inventory when the Brew Day started. */
  stock: BrewDayStock | null;
  vessels: { id: string; number: number; occupied: boolean }[];
  batch: {
    id: string;
    name: string | null;
    active: boolean;
    vesselId: string | null;
    vesselNumber: number | null;
  } | null;
  pendingImports: number;
  importedAt: string | null;
  crew: { user_id: string; username: string; shared: boolean }[];
  canShareVessel: boolean;
  migrationRequired: boolean;
};

async function hostVessels(serviceRole: SupabaseClient, hostId: string) {
  const { data: vessels, error } = await serviceRole
    .from("kar")
    .select("id")
    .eq("user_id", hostId)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Could not load vessels: ${error.message}`);
  const ids = (vessels ?? []).map((vessel) => vessel.id as string);
  const { data: activeBatches, error: activeError } = ids.length
    ? await serviceRole
        .from("batches")
        .select("aktivt_kar")
        .in("aktivt_kar", ids)
        .in("status", ACTIVE_BATCH_STATUSES)
    : { data: [], error: null };
  if (activeError) throw new Error(`Could not load vessel occupancy: ${activeError.message}`);
  const occupied = new Set((activeBatches ?? []).map((batch) => batch.aktivt_kar));
  return ids.map((id, index) => ({ id, number: index + 1, occupied: occupied.has(id) }));
}

async function linkedHostBatch(serviceRole: SupabaseClient, event: HandoffEvent) {
  if (!event.batch_id) return null;
  const { data, error } = await serviceRole
    .from("batches")
    .select("id, name, status, aktivt_kar")
    .eq("id", event.batch_id)
    .eq("user_id", event.host_id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the linked batch: ${error.message}`);
  return data;
}

// The day depends on the time zone, so the days around it count too.
export async function brewDayPlan(serviceRole: SupabaseClient, event: HandoffEvent, startedPlanId?: string | null) {
  if (event.batch_id || !event.recipe_id) return null;
  const start = Date.parse(event.starts_at);
  const day = (offset: number) => new Date(start + offset * 86_400_000).toISOString().slice(0, 10);
  const plans = serviceRole
    .from("planned_brews")
    .select("id, kar_id, planned_date")
    .eq("user_id", event.host_id)
    .eq("recipe_id", event.recipe_id);
  // Once the ingredients are taken it stays the same brew, also when it is moved to another day.
  const { data, error } = await (startedPlanId
    ? plans.eq("id", startedPlanId)
    : plans.gte("planned_date", day(-1)).lte("planned_date", day(1)));
  if (error) throw new Error(`Could not load the planned brew: ${error.message}`);
  const plan = data?.find((row) => row.planned_date === day(0)) ?? data?.[0];
  return plan ? { id: plan.id as string, vesselId: plan.kar_id as string | null } : null;
}

async function acceptedCrew(serviceRole: SupabaseClient, eventId: string) {
  const { data, error } = await serviceRole
    .from("brew_day_participants")
    .select("user_id")
    .eq("event_id", eventId)
    .eq("status", "accepted");
  if (error) throw new Error(`Could not load the Brew Day crew: ${error.message}`);
  const ids = (data ?? []).map((row) => row.user_id as string);
  const { data: profiles, error: profilesError } = ids.length
    ? await serviceRole.from("profiles").select("id, username").in("id", ids)
    : { data: [], error: null };
  if (profilesError) throw new Error(`Could not load crew names: ${profilesError.message}`);
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.username as string]));
  return ids.map((id) => ({ user_id: id, username: names.get(id) ?? "Member" }));
}

export async function loadBrewDayHandoff(
  serviceRole: SupabaseClient,
  event: HandoffEvent
): Promise<BrewDayHandoff> {
  const stock = await loadBrewDayStock(serviceRole, event.id);
  const [plan, vessels, batch, crew, canShareVessel] = await Promise.all([
    brewDayPlan(serviceRole, event, stock?.status === "taken" ? stock.planId : null),
    hostVessels(serviceRole, event.host_id),
    linkedHostBatch(serviceRole, event),
    acceptedCrew(serviceRole, event.id),
    hasPremiumAccess(serviceRole, event.host_id),
  ]);

  const [pending, imported] = await Promise.all([
    serviceRole
      .from("brew_day_activity")
      .select("id", { count: "exact", head: true })
      .eq("event_id", event.id)
      .is("imported_at", null)
      .in("activity_type", [...IMPORTABLE_BREW_DAY_TYPES]),
    serviceRole.from("brew_day_events").select("imported_at").eq("id", event.id).maybeSingle(),
  ]);
  const migrationError = [pending.error, imported.error].find((error) => error);
  if (migrationError && !MIGRATION_ERROR_CODES.has(migrationError.code ?? "")) {
    throw new Error(`Could not load Brew Day import status: ${migrationError.message}`);
  }

  const vesselId = batch?.aktivt_kar ?? null;
  const hostOwnsVessel = vesselId !== null && vessels.some((vessel) => vessel.id === vesselId);
  const { data: contributors, error: contributorsError } = hostOwnsVessel
    ? await serviceRole.from("kar_contributors").select("user_id").eq("kar_id", vesselId)
    : { data: [], error: null };
  if (contributorsError) throw new Error(`Could not load vessel contributors: ${contributorsError.message}`);
  const shared = new Set((contributors ?? []).map((row) => row.user_id));

  return {
    plan,
    stock,
    vessels,
    batch: batch
      ? {
          id: batch.id,
          name: batch.name,
          active: ACTIVE_BATCH_STATUSES.includes(batch.status),
          vesselId,
          vesselNumber: vessels.find((vessel) => vessel.id === vesselId)?.number ?? null,
        }
      : null,
    pendingImports: migrationError ? 0 : pending.count ?? 0,
    importedAt: migrationError ? null : imported.data?.imported_at ?? null,
    crew: crew.map((member) => ({ ...member, shared: shared.has(member.user_id) })),
    canShareVessel,
    migrationRequired: Boolean(migrationError),
  };
}

type ClaimedActivity = {
  id: string;
  actor_id: string;
  activity_type: ImportableBrewDayType;
  content: string | null;
  object_path: string | null;
  content_type: string | null;
  created_at: string;
};

/** Copies not-yet-imported Brew Day notes, measurements, tasting notes and photos into the linked batch. */
export async function importBrewDayToBatch(serviceRole: SupabaseClient, event: HandoffEvent) {
  const batch = await linkedHostBatch(serviceRole, event);
  if (!batch) throw new HandoffError("Link one of your batches before importing the Brew Day.", 409);

  const claimedAt = new Date().toISOString();
  const { data: claimedEvent, error: claimEventError } = await serviceRole
    .from("brew_day_events")
    .update({ imported_at: claimedAt })
    .eq("id", event.id)
    .is("imported_at", null)
    .select("id")
    .maybeSingle();
  if (claimEventError) {
    if (MIGRATION_ERROR_CODES.has(claimEventError.code ?? "")) {
      throw new HandoffError("Apply the Brew Day batch handoff database migration first.", 503);
    }
    throw new Error(`Could not start the Brew Day import: ${claimEventError.message}`);
  }
  const firstImport = Boolean(claimedEvent);

  const { data: claimedRows, error: claimError } = await serviceRole
    .from("brew_day_activity")
    .update({ imported_at: claimedAt })
    .eq("event_id", event.id)
    .is("imported_at", null)
    .in("activity_type", [...IMPORTABLE_BREW_DAY_TYPES])
    .select("id, actor_id, activity_type, content, object_path, content_type, created_at");
  if (claimError) {
    await releaseClaims(serviceRole, event.id, firstImport, []);
    throw new Error(`Could not claim Brew Day items to import: ${claimError.message}`);
  }
  const claimed = ((claimedRows ?? []) as ClaimedActivity[])
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  if (!claimed.length && !firstImport) return { imported: 0, batchId: batch.id };

  const uploadedPaths: string[] = [];
  const timeline: Record<string, unknown>[] = [];
  try {
    const crew = await acceptedCrew(serviceRole, event.id);
    const actorIds = [...new Set([event.host_id, ...claimed.map((item) => item.actor_id)])];
    const { data: profiles, error: profilesError } = await serviceRole
      .from("profiles")
      .select("id, username")
      .in("id", actorIds);
    if (profilesError) throw new Error(`Could not load Brew Day authors: ${profilesError.message}`);
    const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.username as string]));

    const notes: Record<string, unknown>[] = [];
    if (firstImport) {
      const crewNames = [names.get(event.host_id) ?? "Host", ...crew.map((member) => member.username)];
      notes.push({
        batch_id: batch.id,
        user_id: event.host_id,
        note: brewDaySummaryNote(event.title, crewNames, event.starts_at, event.ends_at),
        image_url: null,
        note_type: "text",
        created_at: event.starts_at,
      });
    }

    for (const item of claimed) {
      const username = names.get(item.actor_id) ?? "Member";
      const text = brewDayImportNote(item.activity_type, username, item.content);
      let imageUrl: string | null = null;
      if (item.activity_type === "photo" && item.object_path) {
        imageUrl = await copyPhotoToBatch(serviceRole, item, batch.id, uploadedPaths);
      }
      notes.push({
        batch_id: batch.id,
        user_id: event.host_id,
        note: text,
        image_url: imageUrl,
        note_type: imageUrl ? "image" : "text",
        created_at: item.created_at,
      });
      timeline.push({
        batch_id: batch.id,
        actor_id: item.actor_id,
        activity_type: BATCH_ACTIVITY_TYPES[item.activity_type],
        content: item.activity_type === "photo" ? "📸" : (item.content ?? "").slice(0, 2000) || "💬",
        created_at: item.created_at,
      });
    }

    const { error: notesError } = await serviceRole.from("batch_notes").insert(notes);
    if (notesError) throw new Error(`Could not save imported batch notes: ${notesError.message}`);
  } catch (error) {
    if (uploadedPaths.length) {
      const { error: cleanupError } = await serviceRole.storage.from("batch-images").remove(uploadedPaths);
      if (cleanupError) console.error("Could not clean up imported Brew Day photos", cleanupError);
    }
    await releaseClaims(serviceRole, event.id, firstImport, claimed.map((item) => item.id));
    throw error;
  }

  const { error: timelineError } = timeline.length
    ? await serviceRole.from("batch_activity").insert(timeline)
    : { error: null };
  if (timelineError) console.error("Imported Brew Day, but the batch timeline could not be updated", timelineError);

  return { imported: claimed.length, batchId: batch.id, timelineWarning: Boolean(timelineError) };
}

async function copyPhotoToBatch(
  serviceRole: SupabaseClient,
  item: ClaimedActivity,
  batchId: string,
  uploadedPaths: string[]
) {
  const { data: file, error: downloadError } = await serviceRole.storage
    .from("user-note-images")
    .download(item.object_path!);
  if (downloadError || !file) {
    throw new Error(`Could not read a Brew Day photo: ${downloadError?.message ?? "missing file"}`);
  }
  const contentType = item.content_type || file.type || "image/jpeg";
  const extension = noteImageExtension(contentType) ?? "jpg";
  const path = `${batchId}/${Date.now()}-brew-day-${randomUUID()}.${extension}`;
  const { error: uploadError } = await serviceRole.storage
    .from("batch-images")
    .upload(path, file, { contentType, upsert: false });
  if (uploadError) throw new Error(`Could not copy a Brew Day photo: ${uploadError.message}`);
  uploadedPaths.push(path);
  return serviceRole.storage.from("batch-images").getPublicUrl(path).data.publicUrl;
}

async function releaseClaims(
  serviceRole: SupabaseClient,
  eventId: string,
  releaseEvent: boolean,
  activityIds: string[]
) {
  const [eventRelease, activityRelease] = await Promise.all([
    releaseEvent
      ? serviceRole.from("brew_day_events").update({ imported_at: null }).eq("id", eventId)
      : Promise.resolve({ error: null }),
    activityIds.length
      ? serviceRole.from("brew_day_activity").update({ imported_at: null }).in("id", activityIds)
      : Promise.resolve({ error: null }),
  ]);
  const error = eventRelease.error || activityRelease.error;
  if (error) console.error("Could not release Brew Day import claims", error);
}

/** Adds every accepted Brew Day crew member as a contributor on the vessel holding the linked batch. */
export async function shareVesselWithCrew(serviceRole: SupabaseClient, event: HandoffEvent) {
  const batch = await linkedHostBatch(serviceRole, event);
  if (!batch?.aktivt_kar || !ACTIVE_BATCH_STATUSES.includes(batch.status)) {
    throw new HandoffError("Start or link an active batch in one of your vessels first.", 409);
  }
  const { data: vessel, error: vesselError } = await serviceRole
    .from("kar")
    .select("id")
    .eq("id", batch.aktivt_kar)
    .eq("user_id", event.host_id)
    .maybeSingle();
  if (vesselError) throw new Error(`Could not verify the vessel: ${vesselError.message}`);
  if (!vessel) throw new HandoffError("Only your own vessel can be shared with the crew.", 409);
  if (!(await hasPremiumAccess(serviceRole, event.host_id))) {
    throw new HandoffError("Vessel collaboration is a Premium feature.", 403);
  }

  const crew = await acceptedCrew(serviceRole, event.id);
  if (!crew.length) throw new HandoffError("Nobody has joined the crew yet.", 409);

  // Accepting the host's invite is the crew member's consent; only blocked users are left out.
  const { data: blocks, error: blocksError } = await serviceRole
    .from("community_blocks")
    .select("blocker_id, blocked_id")
    .or(`blocker_id.eq.${event.host_id},blocked_id.eq.${event.host_id}`);
  if (blocksError) throw new Error(`Could not verify crew blocks: ${blocksError.message}`);
  const blockedIds = new Set((blocks ?? []).map((row) =>
    row.blocker_id === event.host_id ? row.blocked_id : row.blocker_id
  ));
  const eligible = crew.filter((member) => !blockedIds.has(member.user_id));
  const skipped = crew.filter((member) => !eligible.includes(member)).map((member) => member.username);
  if (!eligible.length) {
    return { added: [] as string[], skipped, vesselId: vessel.id };
  }

  const { data: inserted, error: insertError } = await serviceRole
    .from("kar_contributors")
    .upsert(
      eligible.map((member) => ({ kar_id: vessel.id, user_id: member.user_id })),
      { onConflict: "kar_id,user_id", ignoreDuplicates: true }
    )
    .select("user_id");
  if (insertError) throw new Error(`Could not share the vessel: ${insertError.message}`);

  const addedIds = new Set((inserted ?? []).map((row) => row.user_id));
  const added = eligible.filter((member) => addedIds.has(member.user_id));
  if (added.length) {
    const { error: activityError } = await serviceRole.from("kar_activity").insert(
      added.map((member) => ({
        kar_id: vessel.id,
        actor_id: event.host_id,
        activity_type: "contributor_added",
        content: `Added ${member.username} as a vessel contributor`,
      }))
    );
    if (activityError) console.error("Shared the vessel, but its activity could not be recorded", activityError);
  }
  return { added: added.map((member) => member.username), skipped, vesselId: vessel.id };
}
