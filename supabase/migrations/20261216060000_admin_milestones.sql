CREATE TABLE public.admin_milestone_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  metric_key text NOT NULL CHECK (
    metric_key IN (
      'active_users_30d',
      'current_batch_volume_liters',
      'registered_users',
      'total_batches'
    )
  ),
  target_value numeric NOT NULL CHECK (target_value > 0),
  fulfilled_value numeric,
  fulfilled_at timestamptz,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_milestone_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id uuid NOT NULL UNIQUE
    REFERENCES public.admin_milestone_goals(id) ON DELETE CASCADE,
  goal_title text NOT NULL,
  metric_key text NOT NULL,
  target_value numeric NOT NULL,
  fulfilled_value numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX admin_milestone_notifications_unread_idx
  ON public.admin_milestone_notifications (created_at DESC)
  WHERE read_at IS NULL;

ALTER TABLE public.admin_milestone_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_milestone_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_milestone_goals FROM anon, authenticated;
REVOKE ALL ON TABLE public.admin_milestone_notifications FROM anon, authenticated;
GRANT ALL ON TABLE public.admin_milestone_goals TO service_role;
GRANT ALL ON TABLE public.admin_milestone_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.get_admin_milestone_metric_values()
RETURNS TABLE(metric_key text, metric_value numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    'active_users_30d'::text,
    count(*)::numeric
  FROM public.analytics_user_activity
  WHERE last_seen_at >= now() - interval '30 days'
  UNION ALL
  SELECT
    'current_batch_volume_liters'::text,
    coalesce(sum(volume_l), 0)::numeric
  FROM public.batches
  WHERE lower(status) IN ('aktiv', 'active', 'sekundær', 'secondary', 'conditioning')
  UNION ALL
  SELECT
    'registered_users'::text,
    count(*)::numeric
  FROM public.profiles
  UNION ALL
  SELECT
    'total_batches'::text,
    count(*)::numeric
  FROM public.batches;
$$;

REVOKE ALL ON FUNCTION public.get_admin_milestone_metric_values() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_milestone_metric_values() TO service_role;

CREATE OR REPLACE FUNCTION public.notify_admin_milestone_goal_fulfilled()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.fulfilled_at IS NULL AND NEW.fulfilled_at IS NOT NULL THEN
    INSERT INTO public.admin_milestone_notifications (
      goal_id,
      goal_title,
      metric_key,
      target_value,
      fulfilled_value
    )
    VALUES (
      NEW.id,
      NEW.title,
      NEW.metric_key,
      NEW.target_value,
      NEW.fulfilled_value
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER admin_milestone_goal_fulfilled_notification
AFTER UPDATE OF fulfilled_at ON public.admin_milestone_goals
FOR EACH ROW
EXECUTE FUNCTION public.notify_admin_milestone_goal_fulfilled();
