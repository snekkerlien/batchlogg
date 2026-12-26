"use server";

import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { deleteUserData } from "@/lib/supabase/deleteUserData";
import { hasPremiumAccess } from "@/lib/auth/plan";
import { AVATAR_BUCKET, getOwnAvatarFile, isAnimatedPicture } from "@/lib/profile/avatar";
import { isAccentColor } from "@/lib/theme/accentColor";

export async function saveThemeAccentColor(color: string) {
  if (!isAccentColor(color)) {
    throw new Error("Invalid accent color");
  }

  const { supabase } = supabaseServer();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error("Authentication required to save the accent color");
  }

  const { data, error } = await supabase
    .from("profiles")
    .update({ theme_accent_color: color })
    .eq("id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(`Could not save accent color: ${error.message}`);
  }
  if (!data) {
    throw new Error("Could not find the profile to save the accent color");
  }
}

/** Null when nobody is signed in. Animated pictures are for Premium and Pro. */
export async function saveAvatarUrl(newUrl: string): Promise<{ url: string } | { error: string } | null> {
  const { supabase, serviceRole } = await supabaseServer();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const file = getOwnAvatarFile(newUrl, user.id);
  if (!file) throw new Error("Invalid profile picture");

  const { data: picture, error: pictureError } = await serviceRole.storage.from(AVATAR_BUCKET).download(file);
  if (pictureError) throw new Error(`Could not read the profile picture: ${pictureError.message}`);
  if (isAnimatedPicture(new Uint8Array(await picture.arrayBuffer())) && !(await hasPremiumAccess(serviceRole, user.id))) {
    await removeAvatarFile(serviceRole, newUrl, user.id);
    return { error: "Animated profile pictures are part of Premium and Pro." };
  }

  const { data: oldProfile, error: profileError } = await serviceRole
    .from("profiles")
    .select("avatar_url")
    .eq("id", user.id)
    .single();
  if (profileError) throw new Error(`Could not load the profile: ${profileError.message}`);

  const { error: updateError } = await serviceRole
    .from("profiles")
    .update({ avatar_url: newUrl })
    .eq("id", user.id);
  if (updateError) throw new Error(`Could not save the profile picture: ${updateError.message}`);

  if (oldProfile.avatar_url !== newUrl) {
    await removeAvatarFile(serviceRole, oldProfile.avatar_url, user.id);
  }
  return { url: newUrl };
}

/** Only ever removes a picture the user uploaded, whatever address their profile holds. */
async function removeAvatarFile(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  avatarUrl: unknown,
  userId: string
) {
  const file = getOwnAvatarFile(avatarUrl, userId);
  if (!file) return;
  const { error } = await serviceRole.storage.from(AVATAR_BUCKET).remove([file]);
  if (error) console.error("Could not remove an old profile picture", error);
}


/* ============================================================
   DELETE AVATAR (tilbakestill til default)
   ============================================================ */
export async function deleteAvatar() {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (!user || userError) throw new Error("Authentication required");

  const { data: profile, error: profileError } = await serviceRole
    .from("profiles")
    .select("avatar_url")
    .eq("id", user.id)
    .single();
  if (profileError) throw new Error(`Could not load the profile: ${profileError.message}`);

  const { error: updateError } = await serviceRole
    .from("profiles")
    .update({ avatar_url: null })
    .eq("id", user.id);
  if (updateError) throw new Error(`Could not remove the profile picture: ${updateError.message}`);
  await removeAvatarFile(serviceRole, profile.avatar_url, user.id);
}

/* ============================================================
   DELETE ACCOUNT (inkl. sletting av alt innhold + avatar + auth)
   ============================================================ */
export async function deleteAccount() {
  const { supabase, serviceRole } = await supabaseServer();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error("Authentication required to delete account");
  }

  await deleteUserData(serviceRole, user.id);

  const { error: deleteError } = await serviceRole.auth.admin.deleteUser(user.id);
  if (deleteError) {
    throw new Error(`Could not delete Auth user: ${deleteError.message}`);
  }
}
