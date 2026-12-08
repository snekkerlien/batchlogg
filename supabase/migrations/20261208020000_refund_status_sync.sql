ALTER TABLE public.feedback DROP CONSTRAINT IF EXISTS feedback_refund_request_status_check;
ALTER TABLE public.feedback ADD CONSTRAINT feedback_refund_request_status_check
  CHECK (
    category <> 'refund_request'
    OR (
      status IS NOT NULL AND status IN (
        'pending', 'approved', 'denied', 'processing',
        'partially_refunded', 'refunded', 'refund_failed'
      )
    )
  );

ALTER TABLE public.refund_request_payments
  ADD COLUMN user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN stripe_refunded_amount bigint NOT NULL DEFAULT 0,
  ADD COLUMN stripe_pending_amount bigint NOT NULL DEFAULT 0,
  ADD COLUMN stripe_latest_refund_id text,
  ADD COLUMN stripe_latest_status text,
  ADD COLUMN stripe_last_event_created bigint,
  ADD COLUMN stripe_last_snapshot_started_at timestamptz,
  ADD COLUMN stripe_sync_issue text;
UPDATE public.refund_request_payments AS rp
SET user_id = f.user_id
FROM public.feedback AS f
WHERE f.id = rp.feedback_id;
CREATE INDEX refund_request_payments_user_idx ON public.refund_request_payments (user_id);
GRANT UPDATE ON public.refund_request_payments TO service_role;

CREATE TABLE public.refund_status_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  feedback_id uuid NOT NULL REFERENCES public.feedback(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  dismissed_at timestamptz,
  email_sent_at timestamptz,
  email_error text
);
CREATE INDEX refund_status_notifications_recipient_idx
  ON public.refund_status_notifications (recipient_id, created_at DESC);
CREATE INDEX refund_status_notifications_unsent_idx
  ON public.refund_status_notifications (feedback_id)
  WHERE email_sent_at IS NULL;
ALTER TABLE public.refund_status_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.refund_status_notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.refund_status_notifications TO service_role;

CREATE FUNCTION public.notify_refund_status_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.category = 'refund_request' AND NEW.user_id IS NOT NULL
     AND OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.refund_status_notifications (feedback_id, recipient_id, status)
    VALUES (NEW.id, NEW.user_id, NEW.status);
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_refund_status_change() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER feedback_refund_status_notification
  AFTER UPDATE OF status ON public.feedback
  FOR EACH ROW EXECUTE FUNCTION public.notify_refund_status_change();

DROP FUNCTION public.create_refund_request(
  uuid, text, text, text, text, text, text, text, text, text, bigint, text, timestamptz, boolean
);
CREATE FUNCTION public.create_refund_request(
  p_user_id uuid,
  p_username text,
  p_email text,
  p_message text,
  p_customer_id text,
  p_subscription_id text,
  p_invoice_id text,
  p_invoice_payment_id text,
  p_payment_intent_id text,
  p_charge_id text,
  p_amount_paid bigint,
  p_currency text,
  p_paid_at timestamptz,
  p_livemode boolean,
  p_refunded_amount bigint,
  p_latest_refund_id text,
  p_latest_status text
)
RETURNS TABLE(id uuid, status text, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_created_at timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_invoice_payment_id, 0));
  IF EXISTS (
    SELECT 1 FROM public.refund_request_payments
    WHERE stripe_invoice_payment_id = p_invoice_payment_id AND livemode = p_livemode
  ) THEN
    RAISE EXCEPTION 'A refund request already exists for this payment' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.feedback (user_id, username, email, category, message, status)
  VALUES (p_user_id, p_username, p_email, 'refund_request', p_message, 'pending')
  RETURNING feedback.id, feedback.created_at INTO v_id, v_created_at;

  INSERT INTO public.refund_request_payments (
    feedback_id, stripe_customer_id, stripe_subscription_id, stripe_invoice_id,
    stripe_invoice_payment_id, stripe_payment_intent_id, stripe_charge_id,
    amount_paid, currency, paid_at, livemode, user_id, stripe_refunded_amount,
    stripe_latest_refund_id, stripe_latest_status
  ) VALUES (
    v_id, p_customer_id, p_subscription_id, p_invoice_id,
    p_invoice_payment_id, p_payment_intent_id, p_charge_id,
    p_amount_paid, p_currency, p_paid_at, p_livemode, p_user_id, p_refunded_amount,
    p_latest_refund_id, p_latest_status
  );
  RETURN QUERY SELECT v_id, 'pending'::text, v_created_at;
END;
$$;
REVOKE ALL ON FUNCTION public.create_refund_request(
  uuid, text, text, text, text, text, text, text, text, text, bigint, text, timestamptz, boolean, bigint, text, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_refund_request(
  uuid, text, text, text, text, text, text, text, text, text, bigint, text, timestamptz, boolean, bigint, text, text
) TO service_role;

CREATE FUNCTION public.sync_refund_payment(
  p_charge_id text,
  p_payment_intent_id text,
  p_livemode boolean,
  p_captured_amount bigint,
  p_refunded_amount bigint,
  p_pending_amount bigint,
  p_latest_status text,
  p_latest_refund_id text,
  p_event_created bigint,
  p_snapshot_started_at timestamptz
)
RETURNS TABLE(feedback_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  payment record;
  next_status text;
  state_changed boolean;
BEGIN
  FOR payment IN
    SELECT rp.feedback_id, rp.amount_paid, rp.stripe_refunded_amount,
      rp.stripe_pending_amount, rp.stripe_latest_status, rp.stripe_latest_refund_id,
      rp.stripe_sync_issue, f.status, f.created_at
    FROM public.refund_request_payments AS rp
    JOIN public.feedback AS f ON f.id = rp.feedback_id
    WHERE rp.livemode = p_livemode
      AND (rp.stripe_charge_id = p_charge_id OR (
        rp.stripe_charge_id IS NULL AND p_payment_intent_id IS NOT NULL
        AND rp.stripe_payment_intent_id = p_payment_intent_id
      ))
      AND (
        rp.stripe_last_event_created IS NULL OR rp.stripe_last_event_created < p_event_created OR (
          rp.stripe_last_event_created = p_event_created
          AND (rp.stripe_last_snapshot_started_at IS NULL OR rp.stripe_last_snapshot_started_at <= p_snapshot_started_at)
        )
      )
      AND floor(extract(epoch FROM f.created_at))::bigint <= p_event_created
    FOR UPDATE OF rp, f
  LOOP
    state_changed :=
      payment.stripe_refunded_amount IS DISTINCT FROM p_refunded_amount OR
      payment.stripe_pending_amount IS DISTINCT FROM p_pending_amount OR
      payment.stripe_latest_status IS DISTINCT FROM p_latest_status OR
      payment.stripe_latest_refund_id IS DISTINCT FROM p_latest_refund_id OR
      payment.stripe_sync_issue IS DISTINCT FROM CASE WHEN payment.amount_paid <> p_captured_amount
        THEN 'Payment allocation requires manual verification' ELSE NULL END;
    UPDATE public.refund_request_payments AS rp
    SET stripe_charge_id = p_charge_id,
        stripe_refunded_amount = p_refunded_amount,
        stripe_pending_amount = p_pending_amount,
        stripe_latest_status = p_latest_status,
        stripe_latest_refund_id = p_latest_refund_id,
        stripe_last_event_created = p_event_created,
        stripe_last_snapshot_started_at = p_snapshot_started_at,
        stripe_sync_issue = CASE WHEN payment.amount_paid <> p_captured_amount
          THEN 'Payment allocation requires manual verification' ELSE NULL END
    WHERE rp.feedback_id = payment.feedback_id;

    next_status := CASE
      WHEN payment.amount_paid <> p_captured_amount THEN NULL
      WHEN p_refunded_amount >= p_captured_amount AND p_captured_amount > 0 THEN 'refunded'
      WHEN p_pending_amount > 0 THEN 'processing'
      WHEN p_latest_status IN ('failed', 'canceled') THEN 'refund_failed'
      WHEN p_refunded_amount > 0 THEN 'partially_refunded'
      ELSE NULL
    END;
    IF state_changed AND next_status IS NOT NULL THEN
      UPDATE public.feedback AS f SET status = next_status
      WHERE f.id = payment.feedback_id AND f.status IS DISTINCT FROM next_status;
    END IF;
    feedback_id := payment.feedback_id;
    RETURN NEXT;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_refund_payment(
  text, text, boolean, bigint, bigint, bigint, text, text, bigint, timestamptz
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_refund_payment(
  text, text, boolean, bigint, bigint, bigint, text, text, bigint, timestamptz
) TO service_role;
