import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  createNoteImageUrl,
  ensurePrivateNoteImageBucket,
  isValidNoteImageSignature,
  MAX_NOTE_IMAGE_SIZE,
  noteImageExtension,
  sanitizeNoteImageName,
} from "@/lib/notes/noteImages";
import { isBrewDayLive } from "@/lib/brewDays";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_PATH_PREFIX = "brew-days";
type RouteContext = { params: { id: string } };

async function getAccess(eventId: string, requireAccepted: boolean) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }

  const { data: event, error: eventError } = await serviceRole
    .from("brew_day_events")
    .select("id, host_id, starts_at, ends_at")
    .eq("id", eventId)
    .maybeSingle();
  if (eventError) {
    console.error("Could not load Brew Day activity access", eventError);
    return { response: NextResponse.json({ error: "Could not verify event access" }, { status: 500 }) };
  }
  if (!event) {
    return { response: NextResponse.json({ error: "Brew Day not found" }, { status: 404 }) };
  }

  const { data: participant, error: participantError } = await serviceRole
    .from("brew_day_participants")
    .select("status")
    .eq("event_id", eventId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (participantError) {
    console.error("Could not verify Brew Day participant", participantError);
    return { response: NextResponse.json({ error: "Could not verify event access" }, { status: 500 }) };
  }
  if (
    !participant ||
    participant.status === "declined" ||
    (requireAccepted && participant.status !== "accepted" && participant.status !== "host")
  ) {
    return { response: NextResponse.json({ error: "Brew Day not found" }, { status: 404 }) };
  }
  return { user, event, participant, serviceRole };
}

export async function GET(_request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const access = await getAccess(params.id, false);
  if ("response" in access) return access.response;

  const { data: activities, error } = await access.serviceRole
    .from("brew_day_activity")
    .select("id, actor_id, activity_type, content, object_path, created_at")
    .eq("event_id", params.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    console.error("Could not load Brew Day activity", error);
    return NextResponse.json({ error: "Could not load Brew Day activity" }, { status: 500 });
  }

  const actorIds = [...new Set((activities ?? []).map((activity) => activity.actor_id))];
  const { data: profiles, error: profilesError } = actorIds.length
    ? await access.serviceRole.from("profiles").select("id, username, avatar_url").in("id", actorIds)
    : { data: [], error: null };
  if (profilesError) {
    console.error("Could not load Brew Day activity authors", profilesError);
    return NextResponse.json({ error: "Could not load Brew Day activity" }, { status: 500 });
  }
  const usernames = new Map((profiles ?? []).map((profile) => [profile.id, profile.username]));
  const avatars = new Map((profiles ?? []).map((profile) => [profile.id, profile.avatar_url as string | null]));

  try {
    const result = await Promise.all((activities ?? []).map(async (activity) => ({
      id: activity.id,
      actor_id: activity.actor_id,
      username: usernames.get(activity.actor_id) ?? "Member",
      avatar_url: avatars.get(activity.actor_id) ?? null,
      activity_type: activity.activity_type,
      content: activity.content,
      created_at: activity.created_at,
      image_url: activity.object_path
        ? await createNoteImageUrl(access.serviceRole, activity.object_path)
        : null,
    })));
    return NextResponse.json({ activities: result }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (urlError) {
    console.error("Could not create Brew Day photo URLs", urlError);
    return NextResponse.json({ error: "Could not load Brew Day photos" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ error: "Invalid Brew Day ID" }, { status: 400 });
  }
  const access = await getAccess(params.id, true);
  if ("response" in access) return access.response;
  if (!isBrewDayLive(access.event.starts_at, access.event.ends_at)) {
    return NextResponse.json(
      { error: "The shared workspace is open from the start of the Brew Day until the host ends it." },
      { status: 409 }
    );
  }

  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json({ error: "Invalid image upload" }, { status: 400 });
    }
    const entry = formData.get("file");
    if (!(entry instanceof File)) {
      return NextResponse.json({ error: "Choose an image to upload" }, { status: 400 });
    }
    const extension = noteImageExtension(entry.type);
    if (!extension) {
      return NextResponse.json({ error: "Images must be JPEG, PNG, or WebP" }, { status: 400 });
    }
    if (entry.size === 0 || entry.size > MAX_NOTE_IMAGE_SIZE) {
      return NextResponse.json({ error: "Images must be smaller than 5 MB" }, { status: 400 });
    }
    const header = new Uint8Array(await entry.slice(0, 12).arrayBuffer());
    if (!isValidNoteImageSignature(entry.type, header)) {
      return NextResponse.json({ error: "The selected file is not a valid image" }, { status: 400 });
    }

    const objectPath = `${PHOTO_PATH_PREFIX}/${params.id}/${access.user.id}/${randomUUID()}.${extension}`;
    try {
      await ensurePrivateNoteImageBucket(access.serviceRole);
      const { error: uploadError } = await access.serviceRole.storage
        .from("user-note-images")
        .upload(objectPath, entry, { contentType: entry.type, upsert: false });
      if (uploadError) throw uploadError;

      const { data: activity, error: insertError } = await access.serviceRole
        .from("brew_day_activity")
        .insert({
          event_id: params.id,
          actor_id: access.user.id,
          activity_type: "photo",
          content: sanitizeNoteImageName(entry.name, extension),
          object_path: objectPath,
          content_type: entry.type,
          size_bytes: entry.size,
        })
        .select("id, actor_id, activity_type, content, object_path, created_at")
        .single();
      if (insertError) {
        const { error: cleanupError } = await access.serviceRole.storage
          .from("user-note-images")
          .remove([objectPath]);
        if (cleanupError) console.error("Could not clean up incomplete Brew Day photo", cleanupError);
        console.error("Could not save Brew Day photo metadata", insertError);
        return NextResponse.json({ error: "Could not save Brew Day photo" }, { status: 500 });
      }

      const { data: profile, error: profileError } = await access.serviceRole
        .from("profiles")
        .select("username, avatar_url")
        .eq("id", access.user.id)
        .maybeSingle();
      if (profileError) {
        console.error("Could not load Brew Day photo author", profileError);
        return NextResponse.json({ error: "Photo was saved but the author could not be loaded" }, { status: 500 });
      }

      return NextResponse.json({
        activity: {
          ...activity,
          username: profile?.username ?? "Member",
          avatar_url: profile?.avatar_url ?? null,
          image_url: await createNoteImageUrl(access.serviceRole, objectPath),
        },
      }, { status: 201 });
    } catch (uploadError) {
      console.error("Could not upload Brew Day photo", uploadError);
      return NextResponse.json({ error: "Could not upload Brew Day photo" }, { status: 500 });
    }
  }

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
  const type = record.type;
  const content = typeof record.content === "string" ? record.content.trim() : "";
  if (
    (type !== "note" && type !== "tasting_note" && type !== "measurement") ||
    !content ||
    content.length > 2000
  ) {
    return NextResponse.json(
      { error: "Enter a note, tasting note, or measurement up to 2,000 characters." },
      { status: 400 }
    );
  }

  const { data: activity, error } = await access.serviceRole
    .from("brew_day_activity")
    .insert({
      event_id: params.id,
      actor_id: access.user.id,
      activity_type: type,
      content,
      object_path: null,
      content_type: null,
      size_bytes: null,
    })
    .select("id, actor_id, activity_type, content, created_at")
    .single();
  if (error) {
    console.error("Could not save Brew Day update", error);
    return NextResponse.json({ error: "Could not save Brew Day update" }, { status: 500 });
  }

  const { data: profile, error: profileError } = await access.serviceRole
    .from("profiles")
    .select("username, avatar_url")
    .eq("id", access.user.id)
    .maybeSingle();
  if (profileError) {
    console.error("Could not load Brew Day update author", profileError);
    return NextResponse.json({ error: "Update was saved but its author could not be loaded" }, { status: 500 });
  }
  return NextResponse.json({
    activity: {
      ...activity,
      username: profile?.username ?? "Member",
          avatar_url: profile?.avatar_url ?? null,
      image_url: null,
    },
  }, { status: 201 });
}
