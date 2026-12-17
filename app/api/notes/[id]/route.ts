import { NextRequest, NextResponse } from "next/server";
import { parseMessageMentions } from "@/lib/community/mentions";
import { getNoteReferenceIds } from "@/lib/notes/references";
import { NOTE_IMAGE_BUCKET } from "@/lib/notes/noteImages";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getOwnedNote(noteId: string) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return { response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  if (!UUID_PATTERN.test(noteId)) {
    return { response: NextResponse.json({ error: "Invalid note identifier" }, { status: 400 }) };
  }
  const { data: note, error } = await serviceRole
    .from("user_notes")
    .select("id")
    .eq("id", noteId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) {
    console.error("Could not verify note ownership", error);
    return { response: NextResponse.json({ error: "Could not load note" }, { status: 500 }) };
  }
  if (!note) {
    return { response: NextResponse.json({ error: "Note not found" }, { status: 404 }) };
  }
  return { user, serviceRole, note };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getOwnedNote(params.id);
  if ("response" in access) return access.response;

  let body: {
    title?: unknown;
    content?: unknown;
    isFavorite?: unknown;
    isPinned?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const update: Record<string, string | boolean | string[]> = {};
  if (body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 160) {
      return NextResponse.json({ error: "Enter a title up to 160 characters" }, { status: 400 });
    }
    update.title = body.title.trim();
  }
  if (body.content !== undefined) {
    if (typeof body.content !== "string" || body.content.length > 100_000) {
      return NextResponse.json({ error: "Note text must be under 100,000 characters" }, { status: 400 });
    }
    const parsedMentions = parseMessageMentions(body.content);
    const references = getNoteReferenceIds(parsedMentions);
    if (parsedMentions.some((mention) => mention.type === "recipe" || mention.type === "batch")) {
      const [recipesResult, batchesResult] = await Promise.all([
        references.recipeIds.length
          ? access.serviceRole.from("recipes").select("id").in("id", references.recipeIds).eq("user_id", access.user.id)
          : Promise.resolve({ data: [], error: null }),
        references.batchIds.length
          ? access.serviceRole.from("batches").select("id").in("id", references.batchIds).eq("user_id", access.user.id)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (recipesResult.error || batchesResult.error) {
        console.error("Could not validate note references", recipesResult.error || batchesResult.error);
        return NextResponse.json({ error: "Could not validate note references" }, { status: 500 });
      }
      if (
        recipesResult.data.length !== references.recipeIds.length ||
        batchesResult.data.length !== references.batchIds.length
      ) {
        return NextResponse.json({ error: "Notes can only reference your own recipes and batches" }, { status: 400 });
      }
    }
    update.content = body.content;
    update.referenced_recipes = references.recipeIds;
    update.referenced_batches = references.batchIds;
  }
  if (body.isFavorite !== undefined) {
    if (typeof body.isFavorite !== "boolean") {
      return NextResponse.json({ error: "Favorite must be true or false" }, { status: 400 });
    }
    update.is_favorite = body.isFavorite;
  }
  if (body.isPinned !== undefined) {
    if (typeof body.isPinned !== "boolean") {
      return NextResponse.json({ error: "Pinned must be true or false" }, { status: 400 });
    }
    update.is_pinned = body.isPinned;
  }
  if (!Object.keys(update).length) {
    return NextResponse.json({ error: "No note changes provided" }, { status: 400 });
  }

  const { data: note, error } = await access.serviceRole
    .from("user_notes")
    .update(update)
    .eq("id", access.note.id)
    .eq("user_id", access.user.id)
    .select("id, title, content, is_favorite, is_pinned, created_at, updated_at")
    .single();
  if (error) {
    console.error("Could not update user note", error);
    return NextResponse.json({ error: "Could not update note" }, { status: 500 });
  }
  return NextResponse.json({ note });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getOwnedNote(params.id);
  if ("response" in access) return access.response;

  const { data: images, error: imagesError } = await access.serviceRole
    .from("user_note_images")
    .select("object_path")
    .eq("note_id", access.note.id)
    .eq("user_id", access.user.id);
  if (imagesError) {
    console.error("Could not load note images before deletion", imagesError);
    return NextResponse.json({ error: "Could not delete note" }, { status: 500 });
  }

  const { error: deleteError } = await access.serviceRole
    .from("user_notes")
    .delete()
    .eq("id", access.note.id)
    .eq("user_id", access.user.id);
  if (deleteError) {
    console.error("Could not delete user note", deleteError);
    return NextResponse.json({ error: "Could not delete note" }, { status: 500 });
  }

  const paths = (images ?? []).map((image) => image.object_path);
  if (paths.length) {
    const { error: storageError } = await access.serviceRole.storage
      .from(NOTE_IMAGE_BUCKET)
      .remove(paths);
    if (storageError) {
      console.error("Note was deleted but its images could not be removed from storage", storageError);
      return NextResponse.json({
        deleted: true,
        warning: "The note was deleted, but some stored images could not be removed.",
      });
    }
  }
  return NextResponse.json({ deleted: true });
}
