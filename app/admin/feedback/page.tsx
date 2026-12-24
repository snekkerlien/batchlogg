import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { getMembershipRole, hasPermission } from "@/lib/auth/permissions";
import BackButton from "@/app/components/BackButton";
import MenuOverlay from "@/app/components/MenuOverlay";
import PageHeading from "@/app/components/PageHeading";
import {
  FEEDBACK_PRODUCT_LABELS,
  feedbackPath,
  parseFeedbackProduct,
} from "@/lib/admin/feedbackFilter";
import { formatStripeAmount } from "@/lib/billing/formatStripeAmount";

const CATEGORY_LABELS: Record<string, string> = {
  suggestion: "Suggestion",
  feedback: "Feedback",
  bug: "Bug report",
  refund_request: "Premium refund request",
};

const FILTERS = [
  { product: null, label: "All" },
  { product: "batchlogg", label: FEEDBACK_PRODUCT_LABELS.batchlogg },
  { product: "connect", label: FEEDBACK_PRODUCT_LABELS.connect },
] as const;

export default async function AdminFeedbackPage({
  searchParams,
}: {
  searchParams?: { error?: string; app?: string | string[] };
}) {
  const product = parseFeedbackProduct(searchParams?.app);
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  const role = authError ? "member" : await getMembershipRole(supabase, user);

console.log("SSR SUPABASE URL", process.env.NEXT_PUBLIC_SUPABASE_URL);


  if (!hasPermission(role, "manage_users")) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-white">
        <div className="rounded-xl border border-red-500/30 bg-black/60 p-8 text-center backdrop-blur-md">
          <h1 className="text-2xl font-bold text-red-300">Access denied</h1>
          <p className="mt-2 text-white/70">
            This page is only available to administrators.
          </p>
          <Link
            href="/"
            className="mt-6 inline-block rounded-lg border border-white/20 bg-white/10 px-4 py-2 font-semibold transition hover:bg-white/20"
          >
            Go to main site
          </Link>
        </div>
      </main>
    );
  }

  // Only what is shown counts as read.
  let markRead = serviceRole
    .from("feedback")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null)
    .neq("category", "ban_appeal");
  if (product) markRead = markRead.eq("product", product);
  const { error: markReadError } = await markRead;
  if (markReadError) {
    console.error("Could not mark feedback notifications as read", markReadError);
  }

  let itemsQuery = serviceRole
    .from("feedback")
    .select("*")
    .neq("category", "ban_appeal");
  if (product) itemsQuery = itemsQuery.eq("product", product);
  const { data: items, error } = await itemsQuery
    .order("created_at", { ascending: false })
    .limit(200);

  const refundIds = (items ?? [])
    .filter((item) => item.category === "refund_request")
    .map((item) => item.id);
  const { data: refundPayments, error: refundPaymentsError } = refundIds.length
    ? await serviceRole
        .from("refund_request_payments")
        .select("feedback_id, stripe_customer_id, stripe_subscription_id, stripe_invoice_id, stripe_invoice_payment_id, stripe_payment_intent_id, stripe_charge_id, amount_paid, currency, paid_at, livemode, stripe_refunded_amount, stripe_pending_amount, stripe_sync_issue")
        .in("feedback_id", refundIds)
    : { data: [], error: null };
  if (refundPaymentsError) console.error("Could not load refund payment details", refundPaymentsError);
  const paymentByFeedback = new Map((refundPayments ?? []).map((payment) => [payment.feedback_id, payment]));
  const { data: unsentEmails, error: unsentEmailsError } = refundIds.length
    ? await serviceRole.from("refund_status_notifications")
        .select("feedback_id, email_error")
        .in("feedback_id", refundIds)
        .is("email_sent_at", null)
    : { data: [], error: null };
  if (unsentEmailsError) console.error("Could not load refund email delivery status", unsentEmailsError);
  const requestsWithUnsentEmails = new Set((unsentEmails ?? []).map((row) => row.feedback_id));

  return (
    <main className="min-h-screen px-6 py-12 text-white">
      <div className="relative mx-auto max-w-4xl rounded-xl border border-white/10 bg-black/60 p-6 pt-16 backdrop-blur-md sm:p-10 sm:pt-16">
        <div className="absolute left-4 top-2 z-40 sm:top-4">
          <BackButton />
        </div>
        <div className="absolute right-4 top-2 z-40 sm:top-4">
          <MenuOverlay current="admin" />
        </div>

        <PageHeading
          title="Feedback"
          subtitle="Suggestions, feedback, bug reports, and refund requests sent in by members."
        />
        <div className="mb-6 flex justify-center">
          <Link
            href="/admin/roadmap?returnTo=%2Fadmin%2Ffeedback"
            className="inline-flex min-h-11 items-center rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-green-200 hover:bg-white/10"
          >
            Go to roadmap
          </Link>
        </div>

        <nav aria-label="Filter feedback by app" className="mb-6 flex flex-wrap justify-center gap-2">
          {FILTERS.map((filter) => (
            <Link
              key={filter.label}
              href={feedbackPath(filter.product)}
              prefetch={false}
              aria-current={filter.product === product ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                filter.product === product
                  ? "border-green-400/50 bg-green-500/20 text-green-200"
                  : "border-white/15 bg-white/5 text-white/75 hover:bg-white/10"
              }`}
            >
              {filter.label}
            </Link>
          ))}
        </nav>

        {markReadError && (
          <p role="alert" className="mb-5 rounded-lg border border-amber-400/30 bg-amber-900/20 p-3 text-sm text-amber-100">
            Feedback loaded, but its notification state could not be updated.
          </p>
        )}
        {refundPaymentsError && (
          <p role="alert" className="mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200">
            Could not load refund payment details. Do not refund until the payment is verified.
          </p>
        )}
        {unsentEmailsError && (
          <p role="alert" className="mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200">
            Could not load refund email delivery status.
          </p>
        )}

        {searchParams?.error && (
          <p role="alert" className="mb-5 rounded-lg border border-red-400/30 bg-red-900/20 p-3 text-sm text-red-200">
            {searchParams.error === "audit"
              ? "The change was made, but it could not be added to the audit log."
              : searchParams.error === "forbidden"
                ? "You do not have permission to manage feedback."
                : searchParams.error === "notfound"
                  ? "That feedback entry no longer exists."
                  : searchParams.error === "refund-email"
                    ? "The status was saved, but a status email could not be sent. Check email configuration and retry."
                    : searchParams.error === "stripe-status" || searchParams.error === "conflict"
                      ? "The refund status changed or is controlled by Stripe. Reload before making changes."
                  : "The feedback action could not be completed."}
          </p>
        )}

        {error ? (
          <p className="text-center text-red-300">
            Could not load feedback: {error.message}
          </p>
        ) : !items || items.length === 0 ? (
          <p className="text-center text-white/60">
            {product ? `No feedback about ${FEEDBACK_PRODUCT_LABELS[product]}.` : "No new feedback."}
          </p>
        ) : (
          <ul className="space-y-4">
            {items.map((item) => {
              const payment = paymentByFeedback.get(item.id);
              return (
              <li
                key={item.id}
                className="relative rounded-xl border border-white/10 bg-white/5 p-5"
              >
                {/* HEADER */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-full border border-green-400/30 bg-green-500/10 px-3 py-1 font-semibold text-green-300">
                      {CATEGORY_LABELS[item.category] ?? item.category}
                    </span>
                    {item.product && (
                      <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1 font-semibold text-white/85">
                        {FEEDBACK_PRODUCT_LABELS[parseFeedbackProduct(item.product) ?? "batchlogg"]}
                      </span>
                    )}
                  </div>

                  <time className="text-white/50">
                    {new Date(item.created_at).toLocaleString("en-GB")}
                  </time>
                </div>

                {/* MESSAGE */}
                <p className="mt-3 whitespace-pre-wrap">{item.message}</p>

                {/* FROM */}
                <p className="mt-3 text-sm text-white/50">
                  From{" "}
                  {item.user_id ? (
                    <Link
                      href={`/admin/users/${item.user_id}`}
                      className="text-white/80 underline"
                    >
                      {item.username ?? item.email ?? item.user_id}
                    </Link>
                  ) : (
                    "unknown"
                  )}
                  {item.email && item.username ? ` (${item.email})` : ""}
                </p>

                {item.category === "refund_request" && !refundPaymentsError && (
                  payment ? (
                      <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-4 text-sm">
                        <p className="font-semibold">Selected Stripe payment ({payment.livemode ? "live" : "test"})</p>
                        <dl className="mt-2 grid gap-1 break-all text-white/70">
                          <div><dt className="inline">Amount paid toward invoice: </dt><dd className="inline">{formatStripeAmount(payment.amount_paid, payment.currency, "en-GB")}</dd></div>
                          <div><dt className="inline">Succeeded refunds: </dt><dd className="inline">{formatStripeAmount(payment.stripe_refunded_amount, payment.currency, "en-GB")}</dd></div>
                          <div><dt className="inline">Pending refunds: </dt><dd className="inline">{formatStripeAmount(payment.stripe_pending_amount, payment.currency, "en-GB")}</dd></div>
                          <div><dt className="inline">Paid: </dt><dd className="inline">{new Date(payment.paid_at).toLocaleString("en-GB")}</dd></div>
                          <div><dt className="inline">Customer: </dt><dd className="inline">{payment.stripe_customer_id}</dd></div>
                          <div><dt className="inline">Subscription: </dt><dd className="inline">{payment.stripe_subscription_id}</dd></div>
                          <div><dt className="inline">Invoice: </dt><dd className="inline">{payment.stripe_invoice_id}</dd></div>
                          <div><dt className="inline">Invoice payment: </dt><dd className="inline">{payment.stripe_invoice_payment_id}</dd></div>
                          {payment.stripe_payment_intent_id && <div><dt className="inline">Payment intent: </dt><dd className="inline">{payment.stripe_payment_intent_id}</dd></div>}
                          {payment.stripe_charge_id && <div><dt className="inline">Charge: </dt><dd className="inline">{payment.stripe_charge_id}</dd></div>}
                        </dl>
                        <a
                          href={`https://dashboard.stripe.com${payment.livemode ? "" : "/test"}/payments/${encodeURIComponent(payment.stripe_payment_intent_id ?? payment.stripe_charge_id)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-3 inline-block font-semibold text-green-200 underline"
                        >
                          Open payment in Stripe
                        </a>
                        <p className="mt-2 text-xs text-white/60">
                          Check the charge and any existing refunds in Stripe before issuing a refund.
                        </p>
                        {payment.stripe_sync_issue && <p role="alert" className="mt-2 text-amber-200">{payment.stripe_sync_issue}</p>}
                      </div>
                  ) : (
                    <p className="mt-4 text-sm text-amber-200">
                      This older request has no selected payment. Verify the payment with the member before refunding.
                    </p>
                  )
                )}

                <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
                  {item.category === "refund_request" && ["processing", "partially_refunded", "refunded"].includes(item.status) && (
                    <p className="text-green-200">Stripe status: {item.status.replaceAll("_", " ")}. Updated automatically.</p>
                  )}
                  {item.category === "refund_request" && !["processing", "partially_refunded", "refunded"].includes(item.status) && (
                    <form
                      action="/api/admin/feedback/update"
                      method="POST"
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input type="hidden" name="id" value={item.id} />
                      <label htmlFor={`refund-status-${item.id}`} className="text-white/70">
                        Refund status
                      </label>
                      <select
                        id={`refund-status-${item.id}`}
                        name="status"
                        defaultValue={["pending", "approved", "denied"].includes(item.status) ? item.status : "pending"}
                        className="rounded-lg border border-white/20 bg-zinc-900 px-3 py-2"
                      >
                        <option value="pending">Pending</option>
                        <option value="approved">Approved</option>
                        <option value="denied">Denied</option>
                      </select>
                      <button className="rounded-lg border border-green-400/40 bg-green-500/10 px-3 py-2 font-semibold text-green-300 hover:bg-green-500/20">
                        Update
                      </button>
                      <span className="basis-full text-xs text-white/50">
                        Processing and refund outcomes are updated from Stripe.
                      </span>
                    </form>
                  )}
                  {item.category === "refund_request" && requestsWithUnsentEmails.has(item.id) && (
                    <form action="/api/admin/feedback/refund-email" method="POST">
                      <input type="hidden" name="id" value={item.id} />
                      <button className="rounded-lg border border-amber-400/40 bg-amber-500/10 px-3 py-2 font-semibold text-amber-200">
                        Retry unsent status emails
                      </button>
                    </form>
                  )}
                  {item.user_id && (
                    <Link
                      href={`/community/support?feedback_id=${encodeURIComponent(item.id)}`}
                      className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 font-semibold text-white/85 hover:bg-white/20"
                    >
                      Contact
                    </Link>
                  )}
                  <form action="/api/admin/feedback/add-to-roadmap" method="POST">
                    <input type="hidden" name="feedbackId" value={item.id} />
                    {product && <input type="hidden" name="app" value={product} />}
                    <button
                      className="rounded-lg border border-green-400/40 bg-green-500/10 px-3 py-2 font-semibold text-green-300 hover:bg-green-500/20"
                      title="Add this feedback to the roadmap"
                    >
                      Add to roadmap
                    </button>
                  </form>
                  <form action="/api/admin/feedback/delete" method="POST">
                    <input type="hidden" name="feedbackId" value={item.id} />
                    {product && <input type="hidden" name="app" value={product} />}
                    <button
                      className="rounded-lg border border-red-400/40 bg-red-500/10 px-3 py-2 font-semibold text-red-300 hover:bg-red-500/20"
                      title="Delete this feedback"
                    >
                      Delete
                    </button>
                  </form>
                </div>
              </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
