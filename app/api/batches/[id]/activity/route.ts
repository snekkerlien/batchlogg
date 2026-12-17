import { NextResponse } from "next/server";
import { premiumGateResponse } from "@/lib/auth/plan";
import { canAccessBatch } from "@/lib/brewing/batchAccess";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIGRATION_ERROR_CODES = new Set(["42P01", "42703", "PGRST204", "PGRST205"]);
type RouteContext = { params: { id: string } };

async function getAccessibleBatch(
  batchId: string,
  userId: string,
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"]
) {
  const { data: batch, error } = await serviceRole
    .from("batches")
    .select("id, user_id, aktivt_kar")
    .eq("id", batchId)
    .maybeSingle();
  if (error) {
    console.error("Could not load batch for activity access", error);
    return {
      response: NextResponse.json({ error: "Could not verify batch access" }, { status: 500 }),
    };
  }
  if (!batch) {
    return {
      response: NextResponse.json({ error: "Batch not found" }, { status: 404 }),
    };
  }

  let vesselOwnerId: string | null = null;
  let isVesselContributor = false;
  if (batch.aktivt_kar) {
    const { data: vessel, error: vesselError } = await serviceRole
      .from("kar")
      .select("user_id")
      .eq("id", batch.aktivt_kar)
      .maybeSingle();
    if (vesselError) {
      console.error("Could not verify batch vessel access", vesselError);
      return {
        response: NextResponse.json({ error: "Could not verify batch access" }, { status: 500 }),
      };
    }
    vesselOwnerId = vessel?.user_id ?? null;

    if (userId !== batch.user_id && userId !== vesselOwnerId) {
      const { data: contributor, error: contributorError } = await serviceRole
        .from("kar_contributors")
        .select("kar_id")
        .eq("kar_id", batch.aktivt_kar)
        .eq("user_id", userId)
        .maybeSingle();
      if (contributorError) {
        console.error("Could not verify batch contributor access", contributorError);
        return {
          response: NextResponse.json({ error: "Could not verify batch access" }, { status: 500 }),
        };
      }
      isVesselContributor = Boolean(contributor);
    }
  }

  if (
    !canAccessBatch({
      batchOwnerId: batch.user_id,
      vesselOwnerId,
      viewerId: userId,
      isVesselContributor,
    })
  ) {
    return {
      response: NextResponse.json({ error: "Batch not found" }, { status: 404 }),
    };
  }

  const ownerId = vesselOwnerId ?? batch.user_id;
  const denied = await premiumGateResponse(serviceRole, ownerId);
  if (denied) return { response: denied };
  return { batch };
}

export async function GET(_request: Request, { params }: RouteContext) {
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

  const access = await getAccessibleBatch(params.id, user.id, serviceRole);
  if ("response" in access) return access.response;

  const { data: activities, error } = await serviceRole
    .from("batch_activity")
    .select("id, actor_id, activity_type, content, created_at")
    .eq("batch_id", params.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("Could not load batch activity", error);
    return NextResponse.json(
      { error: "Could not load batch activity" },
      { status: MIGRATION_ERROR_CODES.has(error.code ?? "") ? 503 : 500 }
    );
  }

  const actorIds = [
    ...new Set(
      (activities ?? [])
        .map((activity) => activity.actor_id)
        .filter((actorId): actorId is string => Boolean(actorId))
    ),
  ];
  const { data: profiles, error: profilesError } = actorIds.length
    ? await serviceRole.from("profiles").select("id, username").in("id", actorIds)
    : { data: [], error: null };
  if (profilesError) {
    console.error("Could not load batch activity authors", profilesError);
    return NextResponse.json({ error: "Could not load batch activity" }, { status: 500 });
  }

  const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
  return NextResponse.json({
    activities: (activities ?? []).map((activity) => ({
      ...activity,
      username: activity.actor_id
        ? usernames.get(activity.actor_id) ?? "Member"
        : "Member",
    })),
  });
}

export async function POST(request: Request, { params }: RouteContext) {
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

  const access = await getAccessibleBatch(params.id, user.id, serviceRole);
  if ("response" in access) return access.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const record = body as Record<string, unknown>;
  const activityType = record.type;
  const content = typeof record.content === "string" ? record.content.trim() : "";
  if (
    (activityType !== "shared_note" && activityType !== "tasting_note") ||
    !content ||
    content.length > 2000
  ) {
    return NextResponse.json(
      { error: "Enter a note of up to 2,000 characters." },
      { status: 400 }
    );
  }

  const { data: activity, error } = await serviceRole
    .from("batch_activity")
    .insert({
      batch_id: params.id,
      actor_id: user.id,
      activity_type: activityType,
      content,
    })
    .select("id, actor_id, activity_type, content, created_at")
    .single();
  if (error) {
    console.error("Could not save batch activity", error);
    return NextResponse.json(
      { error: "Could not save batch activity" },
      { status: MIGRATION_ERROR_CODES.has(error.code ?? "") ? 503 : 500 }
    );
  }

  return NextResponse.json(
    {
      activity: {
        ...activity,
        username:
          typeof user.user_metadata.username === "string"
            ? user.user_metadata.username
            : "Member",
      },
    },
    { status: 201 }
  );
}
