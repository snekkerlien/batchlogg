import { NextRequest, NextResponse } from "next/server";
import { validatePublicMentions } from "@/lib/community/mentions";
import { FINISH_NOTE_ID, tastingInputError } from "@/lib/brewing/tastings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "id, tasted_at, notes, created_at";
type RouteContext = { params: { id: string } };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

/** Tasting notes belong to the batch owner, and nobody else can read or change them here. */
async function getOwnBatch(batchId: string) {
  if (!UUID_PATTERN.test(batchId)) return { response: fail("Invalid batch ID", 400) };
  const { supabase, serviceRole } = supabaseServer();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { response: fail("Authentication required", 401) };

  const { data: batch, error } = await serviceRole
    .from("batches")
    .select("id, tasting_notes, finished_date")
    .eq("id", batchId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("Could not load batch for tasting notes", error);
    return { response: fail("Could not load tasting notes.", 500) };
  }
  if (!batch) return { response: fail("Batch not found", 404) };
  return { user, batch, serviceRole };
}

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const access = await getOwnBatch(params.id);
  if ("response" in access) return access.response;
  const { user, batch, serviceRole } = access;

  const { data: tastings, error } = await serviceRole
    .from("batch_aging_tastings")
    .select(COLUMNS)
    .eq("batch_id", batch.id)
    .eq("user_id", user.id)
    .order("tasted_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) {
    console.error("Could not load tasting notes", error);
    return fail("Could not load tasting notes.", 500);
  }
  return NextResponse.json(
    { tastings, finishNote: batch.tasting_notes, finishedDate: batch.finished_date },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  const access = await getOwnBatch(params.id);
  if ("response" in access) return access.response;
  const { user, batch, serviceRole } = access;

  const { tastedAt, notes } = await readBody(request);
  const problem = tastingInputError(tastedAt, notes);
  if (problem) return fail(problem, 400);

  const { data: tasting, error } = await serviceRole
    .from("batch_aging_tastings")
    .insert({ batch_id: batch.id, user_id: user.id, tasted_at: tastedAt, notes: String(notes).trim() })
    .select(COLUMNS)
    .single();
  if (error) {
    console.error("Could not save tasting note", error);
    return error.code === "23502"
      ? fail("Apply the tasting notes database migration to add notes here.", 503)
      : fail("Could not save tasting notes.", 500);
  }
  return NextResponse.json({ tasting }, { status: 201 });
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const access = await getOwnBatch(params.id);
  if ("response" in access) return access.response;
  const { user, batch, serviceRole } = access;

  const { id, tastedAt, notes } = await readBody(request);

  // The note written when finishing the batch is stored on the batch, and may be shared with its result.
  if (id === FINISH_NOTE_ID) {
    if (!batch.tasting_notes) return fail("Tasting note not found.", 404);
    const text = typeof notes === "string" ? notes.trim() : "";
    if (!text) return fail("Write something in the tasting note.", 400);
    if (!(await validatePublicMentions(serviceRole, user.id, text))) {
      return fail("Only your own currently public recipes and batches can be tagged.", 400);
    }
    const { error } = await serviceRole
      .from("batches")
      .update({ tasting_notes: text })
      .eq("id", batch.id)
      .eq("user_id", user.id);
    if (error) {
      console.error("Could not change finishing tasting note", error);
      return fail("Could not save tasting notes.", 500);
    }
    return NextResponse.json({ finishNote: text });
  }

  if (typeof id !== "string" || !UUID_PATTERN.test(id)) return fail("Tasting note not found.", 404);
  const problem = tastingInputError(tastedAt, notes);
  if (problem) return fail(problem, 400);
  const { data: tasting, error } = await serviceRole
    .from("batch_aging_tastings")
    .update({ tasted_at: tastedAt, notes: String(notes).trim() })
    .eq("id", id)
    .eq("batch_id", batch.id)
    .eq("user_id", user.id)
    .select(COLUMNS)
    .maybeSingle();
  if (error) {
    console.error("Could not change tasting note", error);
    return fail("Could not save tasting notes.", 500);
  }
  if (!tasting) return fail("Tasting note not found.", 404);
  return NextResponse.json({ tasting });
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const access = await getOwnBatch(params.id);
  if ("response" in access) return access.response;
  const { user, batch, serviceRole } = access;

  const { id } = await readBody(request);
  if (id !== FINISH_NOTE_ID && (typeof id !== "string" || !UUID_PATTERN.test(id))) {
    return fail("Tasting note not found.", 404);
  }
  const { error } = id === FINISH_NOTE_ID
    ? await serviceRole
        .from("batches")
        .update({ tasting_notes: null })
        .eq("id", batch.id)
        .eq("user_id", user.id)
    : await serviceRole
        .from("batch_aging_tastings")
        .delete()
        .eq("id", id)
        .eq("batch_id", batch.id)
        .eq("user_id", user.id);
  if (error) {
    console.error("Could not delete tasting note", error);
    return fail("Could not delete the tasting note.", 500);
  }
  return NextResponse.json({ success: true });
}
