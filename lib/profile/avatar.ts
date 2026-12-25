export const AVATAR_BUCKET = "avatars";
export const MAX_AVATAR_SIZE = 5 * 1024 * 1024;
export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * The file name of a profile picture the user uploaded, or null for anything else.
 * Files are named "<user id>-<something>", which is how we know whose picture it is.
 */
export function getOwnAvatarFile(
  avatarUrl: unknown,
  userId: string,
  projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
) {
  if (typeof avatarUrl !== "string" || !userId) return null;
  try {
    const url = new URL(avatarUrl);
    const prefix = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
    if (url.origin !== new URL(projectUrl).origin || !url.pathname.startsWith(prefix)) return null;
    const file = decodeURIComponent(url.pathname.slice(prefix.length));
    return file.startsWith(`${userId}-`) && !/[\\/]/.test(file) ? file : null;
  } catch {
    return null;
  }
}
