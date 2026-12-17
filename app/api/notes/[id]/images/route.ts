import { NextRequest, NextResponse } from "next/server";
import {
  createNoteImagePath,
  createNoteImageUrl,
  ensurePrivateNoteImageBucket,
  isValidNoteImageSignature,
  MAX_NOTE_IMAGE_SIZE,
  NOTE_IMAGE_BUCKET,
  noteImageExtension,
  sanitizeNoteImageName,
} from "@/lib/notes/noteImages";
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
    console.error("Could not verify note ownership for image access", error);
    return { response: NextResponse.json({ error: "Could not load note images" }, { status: 500 }) };
  }
  if (!note) {
    return { response: NextResponse.json({ error: "Note not found" }, { status: 404 }) };
  }
  return { user, serviceRole, note };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getOwnedNote(params.id);
  if ("response" in access) return access.response;

  const { data: images, error } = await access.serviceRole
    .from("user_note_images")
    .select("id, object_path, file_name, content_type, size_bytes, created_at")
    .eq("note_id", access.note.id)
    .eq("user_id", access.user.id)
    .order("created_at", { ascending: true });
  if (error) {
    console.error("Could not load note images", error);
    return NextResponse.json({ error: "Could not load note images" }, { status: 500 });
  }
  try {
    const results = await Promise.all((images ?? []).map(async (image) => ({
      id: image.id,
      fileName: image.file_name,
      contentType: image.content_type,
      sizeBytes: image.size_bytes,
      createdAt: image.created_at,
      url: await createNoteImageUrl(access.serviceRole, image.object_path),
    })));
    return NextResponse.json({ images: results }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Could not load note images" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getOwnedNote(params.id);
  if ("response" in access) return access.response;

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

  const objectPath = createNoteImagePath(access.user.id, access.note.id, extension);
  try {
    await ensurePrivateNoteImageBucket(access.serviceRole);
    const { error: uploadError } = await access.serviceRole.storage
      .from(NOTE_IMAGE_BUCKET)
      .upload(objectPath, entry, { contentType: entry.type, upsert: false });
    if (uploadError) throw uploadError;

    const { data: image, error: insertError } = await access.serviceRole
      .from("user_note_images")
      .insert({
        note_id: access.note.id,
        user_id: access.user.id,
        object_path: objectPath,
        file_name: sanitizeNoteImageName(entry.name, extension),
        content_type: entry.type,
        size_bytes: entry.size,
      })
      .select("id, object_path, file_name, content_type, size_bytes, created_at")
      .single();
    if (insertError) {
      const { error: cleanupError } = await access.serviceRole.storage
        .from(NOTE_IMAGE_BUCKET)
        .remove([objectPath]);
      if (cleanupError) console.error("Could not clean up an incomplete note image upload", cleanupError);
      console.error("Could not save note image metadata", insertError);
      return NextResponse.json({ error: "Could not save image" }, { status: 500 });
    }

    return NextResponse.json({
      image: {
        id: image.id,
        fileName: image.file_name,
        contentType: image.content_type,
        sizeBytes: image.size_bytes,
        createdAt: image.created_at,
        url: await createNoteImageUrl(access.serviceRole, image.object_path),
      },
    }, { status: 201 });
  } catch (error) {
    console.error("Could not upload note image", error);
    return NextResponse.json({ error: "Could not upload image" }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const access = await getOwnedNote(params.id);
  if ("response" in access) return access.response;
  const imageId = request.nextUrl.searchParams.get("imageId") ?? "";
  if (!UUID_PATTERN.test(imageId)) {
    return NextResponse.json({ error: "Invalid image identifier" }, { status: 400 });
  }

  const { data: image, error: imageError } = await access.serviceRole
    .from("user_note_images")
    .select("id, object_path")
    .eq("id", imageId)
    .eq("note_id", access.note.id)
    .eq("user_id", access.user.id)
    .maybeSingle();
  if (imageError) {
    console.error("Could not load note image for deletion", imageError);
    return NextResponse.json({ error: "Could not delete image" }, { status: 500 });
  }
  if (!image) return NextResponse.json({ error: "Image not found" }, { status: 404 });

  const { error: deleteError } = await access.serviceRole
    .from("user_note_images")
    .delete()
    .eq("id", image.id);
  if (deleteError) {
    console.error("Could not delete note image metadata", deleteError);
    return NextResponse.json({ error: "Could not delete image" }, { status: 500 });
  }
  const { error: storageError } = await access.serviceRole.storage
    .from(NOTE_IMAGE_BUCKET)
    .remove([image.object_path]);
  if (storageError) {
    console.error("Note image metadata was deleted but storage cleanup failed", storageError);
    return NextResponse.json({
      deleted: true,
      warning: "The image was removed from the note, but its stored file could not be deleted.",
    });
  }
  return NextResponse.json({ deleted: true });
}
