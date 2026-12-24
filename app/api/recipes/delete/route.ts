import { NextResponse } from "next/server";
import { supabaseServer } from "../../../../lib/supabase/supabaseServerFinal";
import { findLabelFiles, removeDeletedLabelFiles } from "@/lib/labels/labelDesigns";

export async function POST(req: Request) {
  const { id } = await req.json();

  const { supabase, serviceRole } = supabaseServer();

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const labelFiles = await findLabelFiles(serviceRole, "recipe", [id]);
  const { error } = await supabase
    .from("recipes")
    .delete()
    .eq("id", id)
    .eq("user_id", session.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await removeDeletedLabelFiles(serviceRole, "recipe", labelFiles);

  return NextResponse.json({ success: true });
}
