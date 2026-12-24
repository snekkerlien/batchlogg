-- Keeps the contact form from being used to fill the database or flood the admin inbox.

-- Messages are only written through the server, never directly from the browser.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.feedback FROM anon, authenticated;

-- NOT VALID: applies to everything saved from now on without failing on older rows.
ALTER TABLE public.feedback DROP CONSTRAINT IF EXISTS feedback_message_length;
ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_message_length CHECK (char_length(message) <= 3000) NOT VALID;

CREATE INDEX IF NOT EXISTS feedback_user_created_idx
  ON public.feedback (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.limit_feedback_rate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- Older dates come from restoring an account backup.
  IF NEW.created_at < now() - interval '10 minutes' THEN
    RETURN NEW;
  END IF;

  -- One at a time per member, so messages sent at the same moment are all counted.
  PERFORM pg_advisory_xact_lock(hashtextextended('feedback:' || NEW.user_id::text, 0));

  IF (
    SELECT count(*) FROM public.feedback
    WHERE user_id = NEW.user_id
      AND category IN ('feedback', 'suggestion', 'bug')
      AND created_at > now() - interval '10 minutes'
  ) >= 5 OR (
    SELECT count(*) FROM public.feedback
    WHERE user_id = NEW.user_id
      AND category IN ('feedback', 'suggestion', 'bug')
      AND created_at > now() - interval '1 day'
  ) >= 20 THEN
    RAISE EXCEPTION 'feedback rate limit exceeded';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS feedback_rate_limit ON public.feedback;
CREATE TRIGGER feedback_rate_limit
  BEFORE INSERT ON public.feedback
  FOR EACH ROW
  WHEN (NEW.user_id IS NOT NULL AND NEW.category IN ('feedback', 'suggestion', 'bug'))
  EXECUTE FUNCTION public.limit_feedback_rate();
