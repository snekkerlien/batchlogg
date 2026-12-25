import { TAPROOM_ERROR_KEYS } from "@/lib/i18n/apiErrors";

// Sent along with the page, so guests don't have to download a whole language for a few lines.
export const TAP_LIST_TEXTS = [
  "On tap",
  "This tap list is no longer shared.",
  "Nothing is on tap right now.",
  "Tap",
  "Nearly empty",
  "About 1 glass left",
  "About {count} glasses left",
  "Choose glass size",
  "Cancel",
  "I took a glass",
  "Cheers! {amount} L of {beer} logged.",
  "Undo",
  ...Object.values(TAPROOM_ERROR_KEYS),
];
