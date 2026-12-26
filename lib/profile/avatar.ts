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

/** Whether a picture moves. It looks at the file itself, since its name and type can be anything. */
export function isAnimatedPicture(file: Uint8Array) {
  const text = (start: number, length: number) => String.fromCharCode(...file.subarray(start, start + length));
  // Most GIFs move, and one that doesn't can be saved as another kind of picture.
  if (text(0, 4) === "GIF8") return true;
  if (text(0, 4) === "RIFF" && text(8, 8) === "WEBPVP8X") return (file[20] & 0b10) !== 0;
  if (text(1, 3) === "PNG") {
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    // An animated PNG says so before its first picture.
    for (let at = 8; at + 8 <= file.length; at += view.getUint32(at) + 12) {
      const kind = text(at + 4, 4);
      if (kind === "acTL") return true;
      if (kind === "IDAT") return false;
    }
  }
  return false;
}
