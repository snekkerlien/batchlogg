-- Bug reports sent from the error pages, and the server errors they point to.
-- Both are only read and written by the server.

CREATE TABLE IF NOT EXISTS public.bug_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Null when the visitor was not signed in.
  user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  -- The same for reports about the same problem.
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{12}$'),
  comment text CHECK (char_length(comment) <= 2000),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object' AND octet_length(details::text) <= 100000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed')),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS bug_reports_created_idx ON public.bug_reports (created_at DESC);
CREATE INDEX IF NOT EXISTS bug_reports_fingerprint_idx ON public.bug_reports (fingerprint);
CREATE INDEX IF NOT EXISTS bug_reports_user_idx ON public.bug_reports (user_id, created_at DESC);

-- Visitors only get a code when a page fails on the server. This is what the code stands for.
CREATE TABLE IF NOT EXISTS public.server_errors (
  digest text PRIMARY KEY CHECK (char_length(digest) <= 100),
  message text NOT NULL CHECK (char_length(message) <= 2000),
  stack text CHECK (char_length(stack) <= 8000),
  seen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bug_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_errors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bug_reports, public.server_errors FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bug_reports, public.server_errors TO service_role;

-- Keeps the form from being used to fill the database: 5 reports in 10 minutes for each member,
-- and 30 in an hour for everyone who is not signed in together.
CREATE OR REPLACE FUNCTION public.limit_bug_report_rate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  -- One at a time, so reports sent at the same moment are all counted.
  PERFORM pg_advisory_xact_lock(hashtextextended('bug_report:' || coalesce(NEW.user_id::text, 'visitor'), 0));

  IF (NEW.user_id IS NOT NULL AND (
    SELECT count(*) FROM public.bug_reports
    WHERE user_id = NEW.user_id AND created_at > now() - interval '10 minutes'
  ) >= 5) OR (NEW.user_id IS NULL AND (
    SELECT count(*) FROM public.bug_reports
    WHERE user_id IS NULL AND created_at > now() - interval '1 hour'
  ) >= 30) THEN
    RAISE EXCEPTION 'bug report rate limit exceeded';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.limit_bug_report_rate() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bug_report_rate_limit ON public.bug_reports;
CREATE TRIGGER bug_report_rate_limit
  BEFORE INSERT ON public.bug_reports
  FOR EACH ROW EXECUTE FUNCTION public.limit_bug_report_rate();
