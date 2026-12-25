import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getAccessibleBatches } from "@/lib/brewing/sgBatchAccess";
import { isCalendarDate, parseAddedDryHops, parseDryHops } from "@/lib/brewing/dryHopSchedule";
import { convertIngredientAmount } from "@/lib/inventory/convertIngredientAmount";
import { parseDryHopStock } from "@/lib/inventory/dryHopStock";
import { ACTIVE_BATCH_STATUSES } from "@/lib/connect/batches";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// { startDate } sets the day dry hopping starts, or clears it when null.
// { hopKey, added } checks one addition off, or unchecks it.
export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid batch ID" }, { status: 400 });
  }
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const input = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
  const { startDate, hopKey, added } = input;
  const isCheck = "hopKey" in input;
  if (isCheck) {
    if (typeof hopKey !== "string" || typeof added !== "boolean") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }
  } else if (startDate !== null && !isCalendarDate(startDate)) {
    return NextResponse.json({ error: "Choose a valid start date." }, { status: 400 });
  }

  const access = await getAccessibleBatches(serviceRole, user.id, [params.id]);
  if ("error" in access) {
    return access.status === 500
      ? NextResponse.json({ error: "Could not save the dry-hop schedule" }, { status: 500 })
      : NextResponse.json({ error: "Batch not found" }, { status: 404 });
  }

  const { data: batch, error: batchError } = await serviceRole
    .from("batches")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (batchError) {
    console.error("Could not load batch for dry hopping", batchError);
    return NextResponse.json({ error: "Could not save the dry-hop schedule" }, { status: 500 });
  }
  if (!batch) return NextResponse.json({ error: "Batch not found" }, { status: 404 });

  const hops = parseDryHops(batch.type, batch.dry_hops);
  if (isCheck || startDate !== null) {
    if (!ACTIVE_BATCH_STATUSES.includes(batch.status)) {
      return NextResponse.json(
        { error: "Dry hopping can only be planned for an active batch." },
        { status: 409 }
      );
    }
    if (hops.length === 0) {
      return NextResponse.json({ error: "This batch has no dry hops." }, { status: 409 });
    }
    if (!isCheck && batch.startdato && String(startDate) < String(batch.startdato).slice(0, 10)) {
      return NextResponse.json(
        { error: "Dry hopping cannot start before the batch." },
        { status: 400 }
      );
    }
  }

  let changes: Record<string, unknown> = { dry_hop_startdate: startDate };
  if (isCheck) {
    if (!hops.some((hop) => hop.key === hopKey)) {
      return NextResponse.json(
        { error: "The dry hops have changed. Reload the page and try again." },
        { status: 409 }
      );
    }
    const reserved = parseDryHopStock(batch.dry_hop_stock)?.[String(hopKey)];
    if (reserved) {
      const { data: item, error: itemError } = await serviceRole
        .from("inventory_items")
        .select("unit")
        .eq("id", reserved.itemId)
        .eq("user_id", batch.user_id)
        .maybeSingle();
      const amount = hops.find((hop) => hop.key === hopKey)?.amount ?? null;
      const { data: saved, error: saveError } = itemError
        ? { data: null, error: itemError }
        : await serviceRole.rpc("set_dry_hop_added", {
            p_batch_id: params.id,
            p_hop_key: hopKey,
            p_added: added,
            p_amount: item && amount !== null ? convertIngredientAmount(amount, "g", item.unit) : null,
          });
      if (saveError) {
        console.error("Could not save a dry hop and its stock", saveError);
        return NextResponse.json({ error: "Could not save the dry-hop schedule" }, { status: 500 });
      }
      return NextResponse.json(saved);
    }
    // Checks for hops that are no longer in the batch are dropped.
    const previous = parseAddedDryHops(batch.dry_hops_added);
    const dryHopsAdded: Record<string, string> = {};
    for (const { key } of hops) {
      if (key === hopKey) {
        if (added) dryHopsAdded[key] = previous[key] ?? new Date().toISOString();
      } else if (previous[key]) {
        dryHopsAdded[key] = previous[key];
      }
    }
    changes = { dry_hops_added: dryHopsAdded };
  }

  const { error } = await serviceRole
    .from("batches")
    .update(changes)
    .eq("id", params.id);
  if (error) {
    console.error("Could not save dry hopping", error);
    return ["42703", "PGRST204"].includes(error.code ?? "")
      ? NextResponse.json(
          { error: "Apply the dry-hop database migrations to plan dry hopping." },
          { status: 503 }
        )
      : NextResponse.json({ error: "Could not save the dry-hop schedule" }, { status: 500 });
  }
  return NextResponse.json(changes);
}
