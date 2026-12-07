import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { isFreeCalendarEventDateAllowed } from "@/lib/calendar/eventAccess";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EventInput = {
  eventDate: string;
  title: string;
  description: string | null;
};

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseEventInput(body: unknown): EventInput | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const input = body as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description =
    typeof input.description === "string" ? input.description.trim() : "";
  if (
    !isValidDate(input.eventDate) ||
    title.length < 1 ||
    title.length > 120 ||
    description.length > 1000
  ) {
    return null;
  }
  return {
    eventDate: input.eventDate,
    title,
    description: description || null,
  };
}

async function readJson(request: NextRequest) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function getUserAndPlan(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return {
      response: NextResponse.json({ error: "Authentication required" }, { status: 401 }),
    };
  }

  try {
    const isPremium = await hasPremiumAccess(serviceRole, user.id);
    return { user, serviceRole, isPremium };
  } catch (error) {
    console.error("Could not verify calendar event access", error);
    return {
      response: NextResponse.json(
        { error: "Could not verify calendar event access" },
        { status: 500 }
      ),
    };
  }
}

function canUseEventDate(eventDate: string, isPremium: boolean) {
  return (
    isPremium ||
    isFreeCalendarEventDateAllowed(eventDate, new Date().toISOString().slice(0, 10))
  );
}

export async function POST(request: NextRequest) {
  const access = await getUserAndPlan(request);
  if ("response" in access) return access.response;

  const input = parseEventInput(await readJson(request));
  if (!input) {
    return NextResponse.json(
      { error: "Enter a title up to 120 characters, a valid date, and details up to 1000 characters" },
      { status: 400 }
    );
  }
  if (!canUseEventDate(input.eventDate, access.isPremium)) {
    return NextResponse.json(
      { error: "Free calendar events are limited to the upcoming seven days." },
      { status: 403 }
    );
  }

  const { data, error } = await access.serviceRole
    .from("calendar_events")
    .insert({
      user_id: access.user.id,
      event_date: input.eventDate,
      title: input.title,
      description: input.description,
    })
    .select("id")
    .single();
  if (error) {
    console.error("Could not create calendar event", error);
    return NextResponse.json({ error: "Could not create calendar event" }, { status: 500 });
  }

  return NextResponse.json({ id: data.id }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const access = await getUserAndPlan(request);
  if ("response" in access) return access.response;

  const body = await readJson(request);
  const input = parseEventInput(body);
  const id =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).id
      : null;
  if (!input || typeof id !== "string" || !UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "A valid event ID and event details are required" }, { status: 400 });
  }
  if (!canUseEventDate(input.eventDate, access.isPremium)) {
    return NextResponse.json(
      { error: "Free calendar events are limited to the upcoming seven days." },
      { status: 403 }
    );
  }

  const { data, error } = await access.serviceRole
    .from("calendar_events")
    .update({
      event_date: input.eventDate,
      title: input.title,
      description: input.description,
    })
    .eq("id", id)
    .eq("user_id", access.user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not update calendar event", error);
    return NextResponse.json({ error: "Could not update calendar event" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Calendar event not found" }, { status: 404 });

  return NextResponse.json({ success: true });
}

export async function DELETE(request: NextRequest) {
  const access = await getUserAndPlan(request);
  if ("response" in access) return access.response;

  const id = request.nextUrl.searchParams.get("id");
  if (!id || !UUID_PATTERN.test(id)) {
    return NextResponse.json({ error: "A valid event ID is required" }, { status: 400 });
  }

  const { data, error } = await access.serviceRole
    .from("calendar_events")
    .delete()
    .eq("id", id)
    .eq("user_id", access.user.id)
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("Could not delete calendar event", error);
    return NextResponse.json({ error: "Could not delete calendar event" }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: "Calendar event not found" }, { status: 404 });

  return NextResponse.json({ success: true });
}
