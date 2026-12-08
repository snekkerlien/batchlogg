CREATE TABLE public.refund_request_payments (
  feedback_id uuid PRIMARY KEY REFERENCES public.feedback(id) ON DELETE CASCADE,
  stripe_customer_id text NOT NULL,
  stripe_subscription_id text NOT NULL,
  stripe_invoice_id text NOT NULL,
  stripe_invoice_payment_id text NOT NULL,
  stripe_payment_intent_id text,
  stripe_charge_id text,
  amount_paid bigint NOT NULL CHECK (amount_paid > 0),
  currency text NOT NULL,
  paid_at timestamptz NOT NULL,
  livemode boolean NOT NULL,
  CHECK (stripe_payment_intent_id IS NOT NULL OR stripe_charge_id IS NOT NULL)
);

ALTER TABLE public.refund_request_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.refund_request_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.refund_request_payments TO service_role;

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
  p_livemode boolean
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
  INSERT INTO public.feedback (user_id, username, email, category, message, status)
  VALUES (p_user_id, p_username, p_email, 'refund_request', p_message, 'pending')
  RETURNING feedback.id, feedback.created_at INTO v_id, v_created_at;

  INSERT INTO public.refund_request_payments (
    feedback_id, stripe_customer_id, stripe_subscription_id, stripe_invoice_id,
    stripe_invoice_payment_id, stripe_payment_intent_id, stripe_charge_id,
    amount_paid, currency, paid_at, livemode
  ) VALUES (
    v_id, p_customer_id, p_subscription_id, p_invoice_id,
    p_invoice_payment_id, p_payment_intent_id, p_charge_id,
    p_amount_paid, p_currency, p_paid_at, p_livemode
  );

  RETURN QUERY SELECT v_id, 'pending'::text, v_created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_refund_request(
  uuid, text, text, text, text, text, text, text, text, text, bigint, text, timestamptz, boolean
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_refund_request(
  uuid, text, text, text, text, text, text, text, text, text, bigint, text, timestamptz, boolean
) TO service_role;
