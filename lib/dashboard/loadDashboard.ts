import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPlannedBrewEntries } from "@/lib/calendar/plannedBrews";
import { getMaxVessels } from "@/lib/vessels/limits";

/** Everything on the dashboard. `supabase` must be signed in as the user. */
export async function loadDashboard(supabase: SupabaseClient, serviceRole: SupabaseClient, userId: string) {
  const [profileResult, karResult, sharesResult, plannedBrews] = await Promise.all([
    serviceRole
      .from("profiles")
      .select("username, account_tier, membership_status, batch_reminders_enabled")
      .eq("id", userId)
      .maybeSingle(),
    serviceRole
      .from("kar")
      .select("id, nummer, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    supabase
      .from("kar_contributors")
      .select("kar_id")
      .eq("user_id", userId),
    loadPlannedBrewEntries(serviceRole, userId),
  ]);

  // The vessels are still useful without their reservations.
  if (plannedBrews.error) console.error("Could not load planned brews for the dashboard", plannedBrews.error);

  if (profileResult.error) {
    throw new Error(profileResult.error.message);
  }

  if (karResult.error) {
    throw new Error(karResult.error.message);
  }
  const ownedVesselIds = (karResult.data ?? []).map((vessel) => vessel.id);
  const { data: ownedContributors, error: ownedContributorsError } =
    ownedVesselIds.length > 0
      ? await serviceRole
          .from("kar_contributors")
          .select("kar_id")
          .in("kar_id", ownedVesselIds)
      : { data: [], error: null };
  if (ownedContributorsError) {
    throw new Error(ownedContributorsError.message);
  }
  if (sharesResult.error) {
    throw new Error(sharesResult.error.message);
  }

  const vessels = karResult.data ?? [];
  const ownedSharedIds = new Set(
    (ownedContributors ?? []).map((contributor) => contributor.kar_id)
  );
  const sharedIds = [
    ...new Set((sharesResult.data ?? []).map((share) => share.kar_id)),
  ];
  const { data: sharedVessels, error: sharedVesselsError } =
    sharedIds.length > 0
      ? await supabase
          .from("kar")
          .select("id, nummer, created_at, user_id")
          .in("id", sharedIds)
          .order("created_at", { ascending: true })
      : { data: [], error: null };

  if (sharedVesselsError) {
    throw new Error(sharedVesselsError.message);
  }

  // Others only see that a vessel is reserved and when, not what the owner is going to brew.
  const { data: sharedPlans, error: sharedPlansError } =
    sharedIds.length > 0
      ? await serviceRole
          .from("planned_brews")
          .select("kar_id, user_id, planned_date")
          .in("kar_id", (sharedVessels ?? []).map((vessel) => vessel.id))
          .order("planned_date")
      : { data: [], error: null };
  if (sharedPlansError) console.error("Could not load reservations of shared vessels", sharedPlansError);

  const allVessels = [...vessels, ...(sharedVessels ?? [])];
  const vesselIds = allVessels.map((vessel) => vessel.id);
  let batchByVessel = new Map<
    string,
    { id: string; status: string; type: string | null; name: string | null }
  >();

  if (vesselIds.length > 0) {
    const { data: batches, error: batchesError } = await supabase
      .from("batches")
      .select("id, aktivt_kar, status, type, name, startdato")
      .in("aktivt_kar", vesselIds)
      .in("status", ["Aktiv", "Sekundær", "secondary", "Conditioning"])
      .order("startdato", { ascending: false });

    if (batchesError) {
      throw new Error(batchesError.message);
    }

    batchByVessel = new Map();
    for (const batch of batches ?? []) {
      if (batch.aktivt_kar && !batchByVessel.has(batch.aktivt_kar)) {
        batchByVessel.set(batch.aktivt_kar, {
          id: batch.id,
          status: batch.status,
          type: batch.type,
          name: batch.name,
        });
      }
    }
  }

  const ownerIds = [
    ...new Set((sharedVessels ?? []).map((vessel) => vessel.user_id)),
  ];
  const { data: owners, error: ownersError } =
    ownerIds.length > 0
      ? await serviceRole
          .from("profiles")
          .select("id, username")
          .in("id", ownerIds)
      : { data: [], error: null };

  if (ownersError) {
    throw new Error(ownersError.message);
  }
  const ownerNames = new Map((owners ?? []).map((owner) => [owner.id, owner.username]));

  const activeBatchIds = [
    ...new Set([...batchByVessel.values()].map((batch) => batch.id)),
  ];
  const [readingResults, remindersResult] = await Promise.all([
    // One by one, so a batch with thousands of readings can't push out the others.
    Promise.all(
      activeBatchIds.map((batchId) =>
        serviceRole
          .from("sg_readings")
          .select("batch_id, sg, created_at")
          .eq("batch_id", batchId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle()
      )
    ),
    activeBatchIds.length > 0 &&
    profileResult.data?.batch_reminders_enabled !== false
      ? serviceRole
          .from("batch_reminders")
          .select("batch_id, type, message, remind_at")
          .eq("user_id", userId)
          .in("batch_id", activeBatchIds)
          .is("read_at", null)
          .order("remind_at", { ascending: true })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const readingError = readingResults.find(({ error }) => error)?.error;
  if (readingError) {
    throw new Error(readingError.message);
  }
  if (remindersResult.error) {
    throw new Error(remindersResult.error.message);
  }

  const latestReadingByBatch = new Map<
    string,
    { sg: number | string; created_at: string }
  >();
  for (const { data: reading } of readingResults) {
    if (reading) {
      latestReadingByBatch.set(reading.batch_id, {
        sg: reading.sg,
        created_at: reading.created_at,
      });
    }
  }

  const nextReminderByBatch = new Map<
    string,
    { type: "manual" | "sg_check"; message: string; remind_at: string }
  >();
  for (const reminder of remindersResult.data ?? []) {
    if (reminder.batch_id && !nextReminderByBatch.has(reminder.batch_id)) {
      nextReminderByBatch.set(reminder.batch_id, {
        type: reminder.type,
        message: reminder.message,
        remind_at: reminder.remind_at,
      });
    }
  }

  return {
    username: profileResult.data?.username ?? "Unknown",
    maxVessels: await getMaxVessels(
      serviceRole,
      profileResult.data?.account_tier,
      profileResult.data?.membership_status
    ),
    kar: vessels.map((vessel, index) => {
      const batch = batchByVessel.get(vessel.id);
      const reservation = plannedBrews.entries.find((plan) => plan.vesselId === vessel.id);
      return {
        id: vessel.id,
        nummer: index + 1,
        created_at: vessel.created_at,
        status:
          batch?.status === "Conditioning"
            ? "Conditioning"
            : batch?.status === "Sekundær" || batch?.status === "secondary"
              ? "Sekundær"
              : batch
                ? "Aktiv"
                : "Ledig",
        batchName: batch?.name ?? null,
        batchType: batch?.type ?? null,
        activeBatchId: batch?.id ?? null,
        latestReading: batch
          ? latestReadingByBatch.get(batch.id) ?? null
          : null,
        nextReminder: batch
          ? nextReminderByBatch.get(batch.id) ?? null
          : null,
        // The first brew planned in this vessel.
        reservation: reservation ? { date: reservation.date, name: reservation.name } : null,
        isShared: ownedSharedIds.has(vessel.id),
      };
    }),
    sharedKar: (sharedVessels ?? []).map((vessel) => {
      const batch = batchByVessel.get(vessel.id);
      const reservation = sharedPlans?.find((plan) => plan.kar_id === vessel.id && plan.user_id === vessel.user_id);
      return {
        id: vessel.id,
        nummer: vessel.nummer,
        created_at: vessel.created_at,
        status:
          batch?.status === "Conditioning"
            ? "Conditioning"
            : batch?.status === "Sekundær" || batch?.status === "secondary"
              ? "Sekundær"
              : batch
                ? "Aktiv"
                : "Ledig",
        batchName: batch?.name ?? null,
        batchType: batch?.type ?? null,
        activeBatchId: batch?.id ?? null,
        latestReading: batch
          ? latestReadingByBatch.get(batch.id) ?? null
          : null,
        nextReminder: batch
          ? nextReminderByBatch.get(batch.id) ?? null
          : null,
        reservation: reservation ? { date: reservation.planned_date } : null,
        ownerUsername: ownerNames.get(vessel.user_id) ?? "Another user",
        isShared: true,
      };
    }),
  };
}
