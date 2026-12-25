import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { type ReplayBatch, type ReplayData, thinRows } from "@/lib/brewing/replay";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { loadLabelUrls, loadRecipeLabelUrl } from "@/lib/taproom/tapList";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 1000;
// More than a graph can show, and enough for a year of hourly readings.
const MAX_ROWS = 10_000;
const GRAPH_ROWS = 600;
const MAX_SPLITS = 5;

const BATCH_COLUMNS =
  "type, status, startdato, created_at, og, fg, abv, volume_l, secondary_startdate, secondary_additions, secondary_notes, conditioning_startdate, conditioning_notes, dry_hops, dry_hop_startdate, dry_hops_added, cold_crash, split_at, split_parent_batch_id, packaged_at, finished_date, packaged_volume_l, packaging_method, finished_notes, tasting_notes, rating";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function numberOrNull(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

type Portion = { id: string; until: string | null };

// Rows saved for a batch, and before the split for the batches it came from. Oldest first.
async function loadRows<Row extends object>(
  client: SupabaseClient,
  table: string,
  columns: string,
  portions: Portion[],
  { time = "created_at", limit = PAGE_SIZE }: { time?: string; limit?: number } = {}
): Promise<Row[]> {
  const lists = await Promise.all(
    portions.map(async ({ id, until }) => {
      const rows: Row[] = [];
      for (let from = 0; from < limit; from += PAGE_SIZE) {
        let query = client.from(table).select(columns).eq("batch_id", id);
        if (until) query = query.lt(time, until);
        const { data, error } = await query
          .order(time)
          .order("id")
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        rows.push(...((data ?? []) as unknown as Row[]));
        if ((data ?? []).length < PAGE_SIZE) break;
      }
      return rows;
    })
  );
  const timeOf = (row: Row) => Date.parse(String((row as Record<string, unknown>)[time]));
  return lists.flat().sort((left, right) => timeOf(left) - timeOf(right));
}

// Everything the replay of a batch shows, for people who can see the batch.
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  if (!isUuid(params.id)) return json({ error: "Batch not found" }, 404);
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ error: "Authentication required" }, 401);
  const access = await getAccessibleBatches(serviceRole, user.id, [params.id]);
  if ("error" in access) {
    return access.status === 500
      ? json({ error: "Could not load the replay" }, 503)
      : json({ error: "Batch not found" }, 404);
  }

  try {
    const { data: row, error } = await serviceRole
      .from("batches")
      .select(`name, user_id, recipe_id, ${BATCH_COLUMNS}`)
      .eq("id", params.id)
      .single();
    if (error) throw error;
    const { name, user_id: ownerId, recipe_id: ownRecipeId, ...fields } = row as unknown as ReplayBatch & {
      name: string | null; user_id: string; recipe_id: string | null;
    };
    const isOwner = ownerId === user.id;

    // A portion of a split batch shares its history with the batch it came from.
    const portions: Portion[] = [{ id: params.id, until: null }];
    let parentId = fields.split_parent_batch_id;
    let until = fields.created_at;
    let recipeId = ownRecipeId;
    while (parentId && portions.length <= MAX_SPLITS && !portions.some(({ id }) => id === parentId)) {
      const { data: parent, error: parentError } = await serviceRole
        .from("batches")
        .select("created_at, split_at, split_parent_batch_id, recipe_id")
        .eq("id", parentId)
        .eq("user_id", ownerId)
        .maybeSingle();
      if (parentError) throw parentError;
      if (!parent) break;
      const splitAt: string = parent.split_at ?? until;
      portions.push({ id: parentId, until: splitAt < until ? splitAt : until });
      until = parent.created_at;
      parentId = parent.split_parent_batch_id;
      recipeId ??= parent.recipe_id;
    }

    type NoteRow = { id: string; note: string | null; image_url: string | null; created_at: string };
    type ReadingRow = { sg: unknown; temperature_c: unknown; source: string | null; created_at: string };
    type TemperatureRow = { temperature_c: unknown; created_at: string };
    type SharedRow = { id: string; activity_type: string; content: string; created_at: string };
    type EntryRow = { id: string; entry_type: string; notes: string | null; occurred_at: string };
    type TastingRow = { id: string; notes: string | null; tasted_at: string };
    const [canViewGraph, ownerHasPremium, readings, temperatures, notes, shared, conditioning, tastings, timelapses, labelUrls] =
      await Promise.all([
        hasPremiumAccess(serviceRole, user.id),
        hasPremiumAccess(serviceRole, ownerId),
        loadRows<ReadingRow>(serviceRole, "sg_readings", "sg, temperature_c, source, created_at", portions, { limit: MAX_ROWS }),
        loadRows<TemperatureRow>(serviceRole, "batch_temperatures", "temperature_c, created_at", portions, { limit: MAX_ROWS }),
        // Asked for as the user, so the same notes are shown as in the rest of Batchlogg.
        loadRows<NoteRow>(supabase, "batch_notes", "id, note, image_url, created_at", portions),
        loadRows<SharedRow>(serviceRole, "batch_activity", "id, activity_type, content, created_at", portions),
        loadRows<EntryRow>(supabase, "batch_conditioning_entries", "id, entry_type, notes, occurred_at", portions, { time: "occurred_at" }),
        isOwner
          ? loadRows<TastingRow>(serviceRole, "batch_aging_tastings", "id, notes, tasted_at", [portions[0]], { time: "tasted_at" })
          : [],
        serviceRole.from("brewcam_timelapses").select("batch_id").in("batch_id", portions.map(({ id }) => id)),
        loadLabelUrls(serviceRole, portions.map(({ id }) => id)),
      ]);
    if (timelapses.error) throw timelapses.error;
    const labelledPortion = portions.find(({ id }) => labelUrls[id]);
    const labelUrl = labelledPortion
      ? labelUrls[labelledPortion.id]
      : recipeId ? await loadRecipeLabelUrl(serviceRole, recipeId, ownerId) : null;

    // Splitting can copy readings to the portions, so the same reading is only used once.
    const seen = new Set<string>();
    const allReadings = readings.flatMap((reading) => {
      const sg = numberOrNull(reading.sg);
      const key = `${sg}|${Date.parse(reading.created_at)}`;
      if (sg === null || seen.has(key)) return [];
      seen.add(key);
      return [{
        sg,
        temperatureC: numberOrNull(reading.temperature_c),
        at: reading.created_at,
        manual: reading.source === null || reading.source === "manual",
      }];
    });
    const seenNotes = new Set<string>();
    const data: ReplayData = {
      batch: {
        ...fields,
        og: numberOrNull(fields.og),
        fg: numberOrNull(fields.fg),
        abv: numberOrNull(fields.abv),
        volume_l: numberOrNull(fields.volume_l),
        packaged_volume_l: numberOrNull(fields.packaged_volume_l),
        rating: numberOrNull(fields.rating),
        // Written when finishing the batch, and only shown to the owner elsewhere too.
        finished_notes: isOwner ? fields.finished_notes : null,
        tasting_notes: isOwner ? fields.tasting_notes : null,
      },
      readings: thinRows(allReadings, GRAPH_ROWS, (reading) => reading.manual),
      temperatures: thinRows(
        temperatures.flatMap((temperature) => {
          const temperatureC = numberOrNull(temperature.temperature_c);
          return temperatureC === null ? [] : [{ temperatureC, at: temperature.created_at }];
        }),
        GRAPH_ROWS
      ),
      notes: notes
        .filter((note) => {
          const key = `${note.created_at}|${note.note}|${note.image_url}`;
          return !seenNotes.has(key) && seenNotes.add(key);
        })
        .map((note) => ({ id: note.id, note: note.note, imageUrl: note.image_url, at: note.created_at })),
      shared: ownerHasPremium
        ? shared
            .filter((item) => item.activity_type === "shared_note" || item.activity_type === "tasting_note")
            .map((item) => ({
              id: item.id, tasting: item.activity_type === "tasting_note", text: item.content, at: item.created_at,
            }))
        : [],
      conditioning: conditioning.map((entry) => ({
        id: entry.id, type: entry.entry_type, notes: entry.notes, at: entry.occurred_at,
      })),
      tastings: tastings.map((tasting) => ({ id: tasting.id, notes: tasting.notes, at: tasting.tasted_at })),
    };
    return json({
      name,
      data,
      canViewGraph,
      isOwner,
      labelUrl,
      timelapses: portions.filter(({ id }) => timelapses.data.some((row) => row.batch_id === id)),
    });
  } catch (error) {
    console.error("Could not load a batch replay", error);
    return json({ error: "Could not load the replay" }, 503);
  }
}
