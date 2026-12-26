"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import { submitRefundRequest } from "@/app/actions/feedback";
import { formatStripeAmount } from "@/lib/billing/formatStripeAmount";
import type { RefundPayment } from "@/lib/billing/refundPayments";
import { CHECKOUT_READY } from "@/lib/billing/purchases";
import { REFUND_STATUS_LABELS, type RefundRequestStatus } from "@/lib/billing/refundStatus";
import { FREE_RECIPE_LIMIT } from "@/lib/recipes/constants";
import { useFeatureVisibility } from "@/lib/features/useFeatureVisibility";
import { supabaseBrowser } from "@/lib/supabase/supabaseBrowser";
import { translateBillingError } from "@/lib/i18n/apiErrors";
import { useTranslation } from "@/lib/i18n/useTranslation";

type BillingProfile = {
  account_tier: "free" | "premium" | "pro";
  has_premium_access: boolean;
  has_pro_access: boolean;
  premium_grant_source: string | null;
  stripe_subscription_status: string | null;
};

type RefundRequest = {
  id: string;
  status: RefundRequestStatus;
  created_at: string;
  payment: { amount: number; currency: string; paid_at: string; refunded_amount: number } | null;
};

export default function PremiumPage() {
  const { t, language, locale } = useTranslation();
  const { payments } = useFeatureVisibility();
  const [profile, setProfile] = useState<BillingProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [refundRequestOpen, setRefundRequestOpen] = useState(false);
  const [refundReason, setRefundReason] = useState("");
  const [refundRequestSending, setRefundRequestSending] = useState(false);
  const [refundRequestStatus, setRefundRequestStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [refundRequests, setRefundRequests] = useState<RefundRequest[]>([]);
  const [refundRequestLoadError, setRefundRequestLoadError] = useState("");
  const [refundPayments, setRefundPayments] = useState<RefundPayment[]>([]);
  const [selectedRefundPayment, setSelectedRefundPayment] = useState("");
  const [refundPaymentsLoading, setRefundPaymentsLoading] = useState(false);
  const [refundPaymentsError, setRefundPaymentsError] = useState("");
  const refundPaymentLoadId = useRef(0);

  useEffect(() => {
    let active = true;
    async function loadPlan() {
      const {
        data: { session },
      } = await supabaseBrowser.auth.getSession();
      if (!session) {
        if (active) setLoading(false);
        return;
      }
      const response = await fetch("/api/profile", {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(t("Could not load your membership plan"));
      }
      const data = await response.json();
      if (active) {
        setProfile({
          account_tier:
            data.account_tier === "premium" || data.account_tier === "pro"
              ? data.account_tier
              : "free",
          has_premium_access: data.has_premium_access === true,
          has_pro_access: data.has_pro_access === true,
          premium_grant_source: data.premium_grant_source ?? null,
          stripe_subscription_status: data.stripe_subscription_status ?? null,
        });
      }

      try {
        const refundsResponse = await fetch("/api/billing/refunds", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
        });
        if (!refundsResponse.ok) {
          throw new Error(t("Could not load refund request status. Please reload."));
        }
        const refundsData = await refundsResponse.json() as { requests: RefundRequest[] };
        if (active) setRefundRequests(refundsData.requests);
      } catch (error) {
        console.error("Could not load refund request statuses", error);
        if (active) setRefundRequestLoadError(t("Could not load refund request status. Please reload."));
      }
    }
    loadPlan()
      .catch((error) => {
        console.error("Could not load membership plan", error);
        if (active) setMessage(t("Could not load your membership plan. Please reload."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  async function openBillingEndpoint(
    endpoint: "checkout" | "portal" | "cancel",
    plan: "premium" | "pro" = "premium"
  ) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/billing/${endpoint}`, {
        method: "POST",
        credentials: "include",
        ...(endpoint === "checkout"
          ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ plan }) }
          : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("Could not open billing"));
      if (result.upgraded) {
        window.location.assign("/premium?checkout=success");
        return;
      }
      window.location.assign(result.url);
    } catch (error) {
      console.error(`Could not open billing ${endpoint}`, error);
      setMessage(error instanceof Error ? error.message : t("Could not open billing"));
      setBusy(false);
    }
  }

  async function sendRefundRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRefundRequestSending(true);
    setRefundRequestStatus(null);
    try {
      const formData = new FormData();
      formData.set("message", refundReason.trim());
      formData.set("payment_id", selectedRefundPayment);
      const result = await submitRefundRequest(formData);
      if ("error" in result) {
        setRefundRequestStatus({
          ok: false,
          text: result.error === "duplicate"
            ? t("A refund request already exists for this payment. Contact us through Settings if you need help.")
            : t("This payment cannot currently be requested. Refresh the form or contact us through Settings."),
        });
        return;
      }
      setRefundRequests((current) => [result.request, ...current]);
      try {
        const response = await fetch("/api/billing/refunds", { credentials: "include", cache: "no-store" });
        if (!response.ok) throw new Error("Could not refresh refund request status");
        const data = await response.json() as { requests: RefundRequest[] };
        setRefundRequests(data.requests);
      } catch (error) {
        console.error("Could not refresh refund request status", error);
        setRefundRequestLoadError(t("Could not load refund request status. Please reload."));
      }
      setRefundReason("");
      setSelectedRefundPayment("");
      setRefundRequestOpen(false);
      setRefundRequestStatus({
        ok: true,
        text: result.syncFailed
          ? t("Your refund request was saved, but its payment status could not be checked. Contact us through Settings.")
          : result.notificationSent
          ? t("Your refund request was saved for review.")
          : t("Your refund request was saved, but the staff email notification could not be sent."),
      });
    } catch (error) {
      console.error("Could not submit Premium refund request", error);
      setRefundRequestStatus({
        ok: false,
        text: t("Could not send your refund request. Please try again."),
      });
    } finally {
      setRefundRequestSending(false);
    }
  }

  async function openRefundRequest() {
    const loadId = ++refundPaymentLoadId.current;
    setRefundRequestStatus(null);
    setRefundRequestOpen(true);
    setRefundPayments([]);
    setSelectedRefundPayment("");
    setRefundPaymentsError("");
    setRefundPaymentsLoading(true);
    try {
      const response = await fetch("/api/billing/refund-payments", {
        credentials: "include",
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Could not load refund payments");
      const data = await response.json() as { payments: RefundPayment[] };
      if (loadId === refundPaymentLoadId.current) setRefundPayments(data.payments);
    } catch (error) {
      console.error("Could not load payments for refund request", error);
      if (loadId === refundPaymentLoadId.current) {
        setRefundPaymentsError(t("Could not load your payments. Close the form and try again."));
      }
    } finally {
      if (loadId === refundPaymentLoadId.current) setRefundPaymentsLoading(false);
    }
  }

  return (
    <main className="min-h-screen px-2 py-12 text-white sm:px-6">
      <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-zinc-950/85 p-3 pt-16 shadow-2xl backdrop-blur-md sm:p-8 sm:pt-16">
        <div className="absolute left-4 top-2 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute right-4 top-2 z-40 sm:top-4">
          <MenuOverlay current="premium" />
        </div>
        <section
          className="relative isolate overflow-hidden rounded-2xl border border-green-300/20 px-5 py-10 shadow-inner shadow-white/5 sm:px-10 sm:py-14"
          style={{
            background:
              "linear-gradient(135deg, color-mix(in srgb, var(--user-accent) 22%, #09090b) 0%, color-mix(in srgb, var(--user-accent) 10%, #09090b) 52%, #09090b 100%)",
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0"
            style={{
              background:
                "linear-gradient(115deg, rgb(255 255 255 / 10%) 0%, rgb(255 255 255 / 3%) 18%, transparent 38%, rgb(0 0 0 / 14%) 100%)",
            }}
          />
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 z-0 h-72 w-72 rounded-full bg-green-400/[0.04] blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/3 z-0 h-64 w-64 rounded-full bg-green-400/[0.02] blur-3xl" />
          <div className="relative z-10 mx-auto max-w-3xl text-center">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-green-200/20 bg-black/20 px-3 py-1 text-xs font-semibold uppercase tracking-[0.2em] text-green-100/80">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-green-300 shadow-[0_0_12px_rgba(134,239,172,0.9)]" />
              {t("Brew more. Keep learning.")}
            </p>
            <PageHeading
              siteName={false}
              title={t("Make every batch count.")}
              subtitle={t("More room to brew, clearer insights, and better tools for planning what comes next.")}
            />
            {profile ? (
              <>
                <div className="mx-auto mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-4 py-2 text-sm text-white/70">
                  <span>{t("Your current plan")}</span>
                  <span className="font-semibold text-green-100">
                    {profile.has_pro_access
                      ? t("Pro access")
                      : profile.has_premium_access
                        ? t("Premium access")
                        : t("Free")}
                  </span>
                </div>
                {payments && (profile.has_pro_access ||
                  (profile.has_premium_access && profile.premium_grant_source === "manual")) && (
                    <p className="mx-auto mt-2 max-w-xl text-sm text-white/65">
                      {profile.has_pro_access
                        ? t("You have Pro, which includes everything in Premium and Batchlogg Connect.")
                        : t("Your Premium access has been sponsored by Batchlogg!")}
                    </p>
                  )}
              </>
            ) : !loading ? (
              <p className="mx-auto mt-5 text-sm text-white/70">
                <Link className="font-semibold text-green-200 underline underline-offset-4" href="/auth/signup">{t("Create an account")}</Link>
                {" "}{t("or")}{" "}
                <Link className="font-semibold text-green-200 underline underline-offset-4" href="/auth/login">{t("log in")}</Link>
                {" "}{t("to manage your plan.")}
              </p>
            ) : null}
          </div>

          {!payments && (
            <p className="relative z-10 mx-auto mt-8 max-w-2xl rounded-2xl border border-green-200/20 bg-black/55 p-5 text-center leading-7 text-white/85 sm:p-7">
              {t("Everything is free for now. Every member can use all Premium and Pro features. We will tell you well before that changes.")}
            </p>
          )}

          {payments && profile?.has_premium_access !== true && (
            <div className="relative z-10 mx-auto mt-8 grid max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black/55 shadow-xl shadow-black/20 backdrop-blur-md md:grid-cols-[1fr_auto]">
              <div className="p-5 sm:p-7">
                <p className="text-sm font-medium text-green-100/70">{t("Premium membership")}</p>
                {CHECKOUT_READY ? (
                  <p className="mt-1 text-4xl font-bold tracking-tight text-white">
                    $4.99 <span className="text-base font-medium text-white/60">{t("USD / month")}</span>
                  </p>
                ) : (
                  <p className="mt-1 text-2xl font-bold tracking-tight text-white">{t("Coming soon")}</p>
                )}
                <p className="mt-3 max-w-xl text-sm leading-6 text-white/65">
                  {t("Support an independent, community-driven project. Member feedback helps shape what we build next.")}
                </p>
                <p className="mt-3 text-xs leading-5 text-white/50">
                  {CHECKOUT_READY
                    ? t("The price includes VAT.")
                    : t("Paid plans are not open for purchase yet. The full price, including VAT, will be shown here first.")}
                </p>
              </div>
              {CHECKOUT_READY && (
              <div className="flex items-center justify-center border-t border-white/10 p-5 md:border-l md:border-t-0 md:px-7">
                {profile && !profile.has_premium_access && !loading ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openBillingEndpoint("checkout")}
                    className="min-h-12 w-full rounded-xl border border-green-200/30 bg-green-500 px-6 py-3 font-bold text-zinc-950 shadow-lg shadow-green-950/30 transition hover:bg-green-400 disabled:cursor-wait disabled:opacity-50 md:w-auto"
                  >
                    {busy ? t("Opening checkout…") : t("Upgrade to Premium")}
                  </button>
                ) : !profile && !loading ? (
                  <Link
                    href="/auth/signup"
                    className="inline-flex min-h-12 items-center justify-center rounded-xl border border-green-200/30 bg-green-500 px-6 py-3 font-bold text-zinc-950 shadow-lg shadow-green-950/30 transition hover:bg-green-400"
                  >
                    {t("Get started")}
                  </Link>
                ) : null}
              </div>
              )}
            </div>
          )}

          {payments && profile?.has_pro_access !== true && (
            <div className="relative z-10 mx-auto mt-4 grid max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-black/55 shadow-xl shadow-black/20 backdrop-blur-md md:grid-cols-[1fr_auto]">
              <div className="p-5 sm:p-7">
                <p className="text-sm font-medium text-green-100/70">{t("Pro membership")}</p>
                {CHECKOUT_READY ? (
                  <p className="mt-1 text-4xl font-bold tracking-tight text-white">
                    $11.99 <span className="text-base font-medium text-white/60">{t("USD / month")}</span>
                  </p>
                ) : (
                  <p className="mt-1 text-2xl font-bold tracking-tight text-white">{t("Coming soon")}</p>
                )}
                <p className="mt-3 max-w-xl text-sm leading-6 text-white/65">
                  {t("Everything in Premium, plus Batchlogg Connect: automatic hydrometer readings from Tilt, iSpindel and GravityMon, and live BrewCam video on your batches.")}
                </p>
                <p className="mt-3 text-xs leading-5 text-white/50">
                  {!CHECKOUT_READY
                    ? t("Paid plans are not open for purchase yet. The full price, including VAT, will be shown here first.")
                    : profile?.account_tier === "premium" && profile.premium_grant_source === "stripe"
                    ? t("Your Premium subscription switches to Pro right away. You pay the prorated difference for the rest of this billing period today.")
                    : t("The price includes VAT.")}
                </p>
              </div>
              {CHECKOUT_READY && (
              <div className="flex items-center justify-center border-t border-white/10 p-5 md:border-l md:border-t-0 md:px-7">
                {profile && !loading && !(profile.account_tier === "premium" && profile.premium_grant_source !== "stripe") ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void openBillingEndpoint("checkout", "pro")}
                    className="min-h-12 w-full rounded-xl border border-green-200/30 bg-green-500 px-6 py-3 font-bold text-zinc-950 shadow-lg shadow-green-950/30 transition hover:bg-green-400 disabled:cursor-wait disabled:opacity-50 md:w-auto"
                  >
                    {busy ? t("Opening checkout…") : t("Upgrade to Pro")}
                  </button>
                ) : profile && !loading ? (
                  <p className="max-w-48 text-center text-sm text-white/65">
                    {t("Contact us through Settings to upgrade to Pro.")}
                  </p>
                ) : !profile && !loading ? (
                  <Link
                    href="/auth/signup"
                    className="inline-flex min-h-12 items-center justify-center rounded-xl border border-green-200/30 bg-green-500 px-6 py-3 font-bold text-zinc-950 shadow-lg shadow-green-950/30 transition hover:bg-green-400"
                  >
                    {t("Get started")}
                  </Link>
                ) : null}
              </div>
              )}
            </div>
          )}
        </section>

        {(profile?.account_tier === "premium" || profile?.account_tier === "pro") && profile.premium_grant_source === "stripe" && (
          <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-6">
            <button
              type="button"
              disabled={busy}
              onClick={() => void openBillingEndpoint("portal")}
              className="min-h-12 rounded-xl border border-white/20 bg-white/10 px-5 py-3 font-semibold hover:bg-white/20 disabled:opacity-50"
            >
              {busy ? t("Opening billing…") : t("Manage subscription")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void openBillingEndpoint("cancel")}
              className="min-h-12 rounded-xl border border-red-400/40 bg-red-950/40 px-5 py-3 font-semibold text-red-100 hover:bg-red-900/50 disabled:opacity-50"
            >
              {busy ? t("Opening cancellation…") : t("Cancel subscription")}
            </button>
            <p className="max-w-md text-center text-sm text-white/60">
              {t("You’ll review and confirm cancellation securely with Stripe. Cancellation timing depends on your subscription and Stripe settings.")}
            </p>
          </div>
        )}
        {refundRequests.length > 0 && (
          <section aria-labelledby="refund-status-heading" className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-6">
            <h2 id="refund-status-heading" className="text-center text-lg font-semibold">
              {t("Refund requests")}
            </h2>
            <ul className="mt-4 space-y-3">
              {refundRequests.map((request) => (
                <li
                  key={request.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 p-4"
                >
                  <span className="font-medium">
                    {t("Refund request")}
                    {request.payment && (
                      <span className="ml-2 text-sm font-normal text-white/60">
                        {formatStripeAmount(request.payment.amount, request.payment.currency, language)}{" · "}
                        {new Date(request.payment.paid_at).toLocaleDateString(locale)}
                        {request.payment.refunded_amount > 0 && (
                          <>{" · "}{t("Already refunded: {amount}").replace("{amount}", formatStripeAmount(request.payment.refunded_amount, request.payment.currency, language))}</>
                        )}
                      </span>
                    )}
                  </span>
                  <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm">
                    {t(REFUND_STATUS_LABELS[request.status])}
                  </span>
                  <time className="text-sm text-white/50">
                    {new Date(request.created_at).toLocaleDateString(locale)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        )}
        {refundRequestLoadError && (
          <p role="alert" className="mt-4 text-center text-sm text-red-300">
            {refundRequestLoadError}
          </p>
        )}
        {profile?.stripe_subscription_status && (
          <div className="mt-4 flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-6">
            {!refundRequestOpen ? (
              <button
                type="button"
                onClick={() => void openRefundRequest()}
                className="min-h-12 rounded-xl border border-white/20 bg-white/10 px-5 py-3 font-semibold hover:bg-white/20"
              >
                {t("Request a refund")}
              </button>
            ) : (
              <form onSubmit={sendRefundRequest} className="flex w-full max-w-md flex-col gap-3">
                <h2 className="text-center text-lg font-semibold">{t("Refund request")}</h2>
                <p className="text-center text-sm text-white/60">
                  {t("Submitting a request does not automatically issue a refund or cancel your subscription. Cancel separately to stop future renewals.")}
                </p>
                <p className="text-center text-sm text-white/60">
                  {t("Refund requests are reviewed case by case. Applicable consumer rights are not affected.")}
                </p>
                {refundPaymentsLoading ? (
                  <p role="status" className="text-sm text-white/70">{t("Loading your payments…")}</p>
                ) : refundPaymentsError ? (
                  <p role="alert" className="text-sm text-red-400">{refundPaymentsError}</p>
                ) : refundPayments.length === 0 ? (
                  <p className="text-sm text-white/70">
                    {t("No paid subscription payments were found. If a payment is missing, contact us through Settings.")}
                    {" "}<Link href="/settings" className="text-green-200 underline">{t("Settings")}</Link>
                  </p>
                ) : (
                  <>
                    <label htmlFor="refund-payment" className="text-sm font-medium">
                      {t("Which payment are you requesting a refund for?")}
                    </label>
                    <select
                      id="refund-payment"
                      value={selectedRefundPayment}
                      onChange={(event) => setSelectedRefundPayment(event.target.value)}
                      required
                      disabled={refundRequestSending}
                      className="rounded-lg border border-white/20 bg-zinc-900 p-3"
                    >
                      <option value="">{t("Choose a payment")}</option>
                      {refundPayments.map((payment) => (
                        <option key={payment.id} value={payment.id} disabled={!payment.selectable || payment.existingRequest}>
                          {new Date(payment.paidAt * 1000).toLocaleDateString(locale)}{" · "}
                          {formatStripeAmount(payment.amount, payment.currency, language)}{" · "}
                          {payment.id.slice(-8)}
                          {payment.existingRequest
                            ? ` · ${t("Request already submitted")}`
                            : payment.pendingAmount > 0
                              ? ` · ${t("Refund processing")}`
                              : !payment.selectable
                                ? ` · ${t("Unavailable for request")}`
                                : payment.refundedAmount > 0
                                  ? ` · ${t("Already refunded: {amount}").replace("{amount}", formatStripeAmount(payment.refundedAmount, payment.currency, language))}`
                                  : ""}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-white/60">
                      {t("If a payment is missing or unavailable, contact us through Settings.")}
                      {" "}<Link href="/settings" className="text-green-200 underline">{t("Settings")}</Link>
                    </p>
                  </>
                )}
                <label htmlFor="refund-reason" className="text-sm font-medium">
                  {t("Tell us why you’re requesting a refund.")}
                </label>
                <textarea
                  id="refund-reason"
                  value={refundReason}
                  onChange={(event) => setRefundReason(event.target.value)}
                  required
                  minLength={3}
                  maxLength={2000}
                  rows={4}
                  className="rounded-lg border border-white/20 bg-black/40 p-3"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={refundRequestSending || refundPaymentsLoading || !!refundPaymentsError || !selectedRefundPayment}
                    className="min-h-11 flex-1 rounded-xl border border-green-200/30 bg-green-500 px-4 py-2 font-semibold text-zinc-950 disabled:opacity-50"
                  >
                    {refundRequestSending ? t("Sending…") : t("Send refund request")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      refundPaymentLoadId.current += 1;
                      setRefundRequestOpen(false);
                    }}
                    disabled={refundRequestSending}
                    className="min-h-11 rounded-xl border border-white/20 bg-white/10 px-4 py-2 font-semibold disabled:opacity-50"
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </form>
            )}
            {refundRequestStatus && (
              <p
                role={refundRequestStatus.ok ? "status" : "alert"}
                className={`text-center text-sm ${refundRequestStatus.ok ? "text-green-300" : "text-red-400"}`}
              >
                {refundRequestStatus.text}
              </p>
            )}
          </div>
        )}
        {message && <p role="alert" className="mt-4 rounded-xl border border-amber-300/20 bg-amber-300/5 p-4 text-center text-sm text-amber-100">{translateBillingError(message, t)}</p>}

        <div className="mt-6 text-center text-sm text-white/65">
          {t("Questions about Premium, cancellation, or refunds?")}{" "}
          <Link href="/faq#premium" className="font-semibold text-green-200 underline underline-offset-4">
            {t("Visit the Premium FAQ")}
          </Link>
        </div>

        <section aria-labelledby="premium-features-heading" className="py-10 sm:py-12">
          <div className="mb-6 flex flex-col gap-2 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-green-200/70">{t("Built for your next brew day")}</p>
            <h2 id="premium-features-heading" className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {t("What Premium unlocks")}
            </h2>
            <p className="mx-auto max-w-2xl text-sm leading-6 text-white/60">
              {t("Spend less time working around limits and more time making better batches.")}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-green-300/20 bg-green-300/10 text-sm font-bold text-green-200">01</span>
              <h3 className="text-lg font-semibold text-white">{t("Room for more brewing")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("Get space for up to 20 vessels, ten times the Free limit of 2. Keep more batches moving without clearing a vessel just to make room for your next brew.")}
              </p>
            </section>
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-blue-300/20 bg-blue-300/10 text-sm font-bold text-blue-200">02</span>
              <h3 className="text-lg font-semibold text-white">{t("Plan and track with confidence")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("Plan with the full calendar and iCalendar export. Free includes the upcoming seven days. Get restock suggestions for low inventory, view gravity graphs and current ABV, and collaborate with shared vessels, notes, and activity history.")}
              </p>
            </section>
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-amber-300/20 bg-amber-300/10 text-sm font-bold text-amber-200">03</span>
              <h3 className="text-lg font-semibold text-white">{t("Understand your brewing progress")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("See average ABV, attenuation, brew time, and packaged yield across batches. Compare outcomes with recipe targets, then explore monthly trends and totals by brew type to see how your process is changing.")}
              </p>
            </section>
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-purple-300/20 bg-purple-300/10 text-sm font-bold text-purple-200">04</span>
              <h3 className="text-lg font-semibold text-white">{t("Unlimited recipes, with history")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("Save as many recipes as you need.")} {t("Free includes up to")} {FREE_RECIPE_LIMIT}. {t("Keep snapshots as recipes change and compare earlier versions.")}
              </p>
            </section>
            <section className="premium-feature-card relative isolate overflow-hidden rounded-2xl border border-pink-300/20 bg-gradient-to-br from-pink-300/[0.08] via-white/[0.04] to-white/[0.02] p-5 transition hover:border-pink-300/40 sm:col-span-2 sm:flex sm:items-center sm:gap-8 sm:p-7">
              <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-20 -z-10 h-56 w-56 rounded-full bg-pink-300/[0.08] blur-3xl" />
              <div className="shrink-0">
                <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-pink-300/20 bg-pink-300/10 text-sm font-bold text-pink-200">05</span>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-pink-200/70">{t("Make it yours")}</p>
              </div>
              <div className="mt-4 sm:mt-0">
                <h3 className="text-lg font-semibold text-white">{t("Put your recipe in the spotlight")}</h3>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-white/65">
                  {t("Feature one of your public recipes on your profile, so visitors can find a brew you’re proud to share. The profile banner is available on Free too. Premium adds the featured recipe and animated GIFs as your profile picture.")}
                </p>
              </div>
            </section>
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-green-300/20 bg-green-300/10 text-sm font-bold text-green-200">06</span>
              <h3 className="text-lg font-semibold text-white">{t("Customize your menu")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("Choose the six shortcuts at the top of your menu, so the tools you use most are always one tap away.")}
              </p>
            </section>
            <section className="premium-feature-card rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 transition hover:border-green-300/25">
              <span className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-blue-300/20 bg-blue-300/10 text-sm font-bold text-blue-200">07</span>
              <h3 className="text-lg font-semibold text-white">{t("Shop with a plan")}</h3>
              <p className="mt-2 text-sm leading-6 text-white/65">
                {t("Plan as many brews as you like, where Free includes one at a time. Build shopping lists from recipes, and add what you buy to your inventory by checking it off.")}
              </p>
            </section>
          </div>
        </section>
      </div>
    </main>
  );
}
