DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'feedback_refund_request_status_check'
      AND conrelid = 'public.feedback'::regclass
  ) THEN
    ALTER TABLE public.feedback
      ADD CONSTRAINT feedback_refund_request_status_check
      CHECK (
        category <> 'refund_request'
        OR (
          status IS NOT NULL
          AND status IN ('pending', 'approved', 'denied', 'refunded')
        )
      );
  END IF;
END
$$;
