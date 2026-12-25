import { NextRequest, NextResponse } from "next/server";
import { normalizeMembershipRole } from "@/lib/auth/permissions";
import { isUuid } from "@/lib/connect/readings";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function parseAbv(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;

  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) return undefined;
  return parsed;
}

type ServiceRole = ReturnType<typeof supabaseServer>["serviceRole"];

/** Anyone can look at the kegs, for example from a QR code. Only keg managers can change them. */
async function getKegAccess() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { serviceRole, signedIn: false, canManage: false };

  const { data: profile, error } = await serviceRole
    .from("profiles")
    .select("can_manage_kegs, membership_status")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw error;
  const role = normalizeMembershipRole(profile?.membership_status);
  return {
    serviceRole,
    signedIn: true,
    canManage: profile?.can_manage_kegs === true || role === "admin" || role === "developer",
  };
}

function failed(message: string, error: unknown) {
  console.error(message, error);
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (id !== null && !isUuid(id)) return NextResponse.json({ keg: null, canManage: false });

  let access: Awaited<ReturnType<typeof getKegAccess>>;
  try {
    access = await getKegAccess();
  } catch (error) {
    return failed("Could not verify keg access", error);
  }
  const { serviceRole, canManage } = access;

  if (id !== null) {
    const { data, error } = await serviceRole.from("kegs").select("*").eq("id", id).maybeSingle();
    if (error) return failed("Could not load the keg", error);
    return NextResponse.json({ keg: data ?? null, canManage });
  }

  const { data, error } = await serviceRole
    .from("kegs")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) return failed("Could not load kegs", error);
  return NextResponse.json({ kegs: data ?? [], canManage });
}

export async function POST(request: NextRequest) {
  let serviceRole: ServiceRole;
  try {
    const access = await getKegAccess();
    if (!access.canManage) {
      return access.signedIn
        ? NextResponse.json({ error: "Only keg managers can change kegs" }, { status: 403 })
        : NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    serviceRole = access.serviceRole;
  } catch (error) {
    return failed("Could not verify keg access", error);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const action = body?.action ?? "update";

  if (action === "create") {
  // Fetch existing keg names to determine next number
  const { data: existingKegs, error: fetchError } = await serviceRole
    .from("kegs")
    .select("name");

  if (fetchError) {
    return failed("Could not create the keg", fetchError);
  }

  // Extract numbers from names like "Keg 1", "Keg 2", etc.
  let nextNumber = 1;

  if (existingKegs && existingKegs.length > 0) {
    const numbers = existingKegs
      .map(k => parseInt(String(k.name).replace(/[^0-9]/g, ""), 10))
      .filter(n => !isNaN(n));

    if (numbers.length > 0) {
      nextNumber = Math.max(...numbers) + 1;
    }
  }

  const { data, error } = await serviceRole
    .from("kegs")
    .insert([
      {
        name: `Keg ${nextNumber}`,
        brew_name: "",
        abv: null,
        brew_date: null,
        notes: "",
      },
    ])
    .select()
    .single();

  if (error) {
    return failed("Could not create the keg", error);
  }

  return NextResponse.json({ keg: data });
}


  if (action === "update") {
    if (!isUuid(body.id)) {
      return NextResponse.json({ error: "Missing keg id" }, { status: 400 });
    }

    const abv = parseAbv(body.abv);
    if (body.abv !== undefined && abv === undefined) {
      return NextResponse.json(
        { error: "ABV must be a number between 0 and 100" },
        { status: 400 }
      );
    }

    if (
      body.brew_date !== undefined &&
      body.brew_date !== null &&
      body.brew_date !== "" &&
      !isValidDate(body.brew_date)
    ) {
      return NextResponse.json({ error: "Date must be a valid date" }, { status: 400 });
    }

    const { data, error } = await serviceRole
      .from("kegs")
      .update({
        name: typeof body.name === "string" ? body.name : undefined,
        brew_name: typeof body.brew_name === "string" ? body.brew_name : undefined,
        abv,
        brew_date:
          body.brew_date === null || body.brew_date === ""
            ? null
            : typeof body.brew_date === "string"
              ? body.brew_date
              : undefined,
        notes: typeof body.notes === "string" ? body.notes : undefined,
      })
      .eq("id", body.id)
      .select()
      .single();

    if (error) {
      return failed("Could not save the keg", error);
    }

    return NextResponse.json({ keg: data });
  }

  if (action === "delete") {
    const ids = Array.isArray(body?.ids) ? body.ids.filter(isUuid) : [];

    if (ids.length === 0) {
      return NextResponse.json({ error: "No keg ids supplied" }, { status: 400 });
    }

    const { error } = await serviceRole.from("kegs").delete().in("id", ids);

    if (error) {
      return failed("Could not delete the kegs", error);
    }

    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
