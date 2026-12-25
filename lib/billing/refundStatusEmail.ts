import type { SupabaseClient } from "@supabase/supabase-js";
import { getMessage, loadLanguage } from "@/lib/i18n/messages";
import { isSiteLanguage } from "@/lib/i18n/language";
import { isRefundRequestStatus, REFUND_STATUS_LABELS } from "./refundStatus";

export async function sendPendingRefundStatusEmails(
  serviceRole: SupabaseClient,
  feedbackId: string
) {
  const { data: notifications, error } = await serviceRole
    .from("refund_status_notifications")
    .select("id, recipient_id, status")
    .eq("feedback_id", feedbackId)
    .is("email_sent_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`Could not load refund notification emails: ${error.message}`);

  let allSent = true;
  for (const notification of notifications ?? []) {
    try {
      if (process.env.EMAIL_NOTIFICATIONS_ENABLED !== "true") {
        throw new Error("Email notifications are disabled");
      }
      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.RESEND_FROM_EMAIL;
      if (!apiKey || !from) throw new Error("Email notifications are not configured");
      if (!isRefundRequestStatus(notification.status)) throw new Error("Invalid refund status");

      const [{ data: userData, error: userError }, { data: profile, error: profileError }] =
        await Promise.all([
          serviceRole.auth.admin.getUserById(notification.recipient_id),
          serviceRole.from("profiles").select("preferred_language")
            .eq("id", notification.recipient_id).maybeSingle(),
        ]);
      if (userError || profileError) throw new Error("Could not load refund notification recipient");
      if (!userData.user?.email) throw new Error("Refund notification recipient has no email address");
      const language = isSiteLanguage(profile?.preferred_language) ? profile.preferred_language : "en";
      await loadLanguage(language);
      const status = getMessage(language, REFUND_STATUS_LABELS[notification.status]);
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "https://batchlogg.com").replace(/\/+$/, "");
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": `refund-status/${notification.id}`,
        },
        body: JSON.stringify({
          from,
          to: [userData.user.email],
          subject: getMessage(language, "Your refund request status changed"),
          text: `${getMessage(language, "Your refund request status is now: {status}").replace("{status}", status)}\n\n${getMessage(language, "View your request on the Premium page:")} ${appUrl}/premium`,
        }),
      });
      if (!response.ok) throw new Error(`Email provider rejected the notification (${response.status})`);
      const { error: updateError } = await serviceRole
        .from("refund_status_notifications")
        .update({ email_sent_at: new Date().toISOString(), email_error: null })
        .eq("id", notification.id);
      if (updateError) throw new Error(`Could not record refund email delivery: ${updateError.message}`);
    } catch (sendError) {
      allSent = false;
      console.error("Could not send refund status email", sendError);
      const { error: updateError } = await serviceRole
        .from("refund_status_notifications")
        .update({ email_error: sendError instanceof Error ? sendError.message : "Email delivery failed" })
        .eq("id", notification.id);
      if (updateError) throw new Error(`Could not record refund email failure: ${updateError.message}`);
      break;
    }
  }
  return allSent;
}
