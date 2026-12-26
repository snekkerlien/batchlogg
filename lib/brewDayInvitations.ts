import type { SupabaseClient } from "@supabase/supabase-js";

/** Only friends can be invited to a Brew Day. */
export async function loadFriendIds(serviceRole: SupabaseClient, userId: string): Promise<Set<string>> {
  const { data, error } = await serviceRole
    .from("community_friendships")
    .select("user_a, user_b")
    .or(`user_a.eq.${userId},user_b.eq.${userId}`);
  if (error) throw new Error(`Could not load friends: ${error.message}`);
  return new Set((data ?? []).map((friendship) =>
    friendship.user_a === userId ? friendship.user_b : friendship.user_a
  ));
}

/** False when the invitations were saved but the notifications could not be sent. */
export async function notifyInvitees(
  serviceRole: SupabaseClient,
  eventId: string,
  hostId: string,
  inviteeIds: string[]
): Promise<boolean> {
  if (!inviteeIds.length) return true;
  const { error } = await serviceRole.from("community_notifications").insert(
    inviteeIds.map((recipientId) => ({
      recipient_id: recipientId,
      actor_id: hostId,
      type: "brew_day_invitation",
      target_id: eventId,
    }))
  );
  if (error) console.error("Brew Day invitations were saved but the notifications failed", error);
  return !error;
}
