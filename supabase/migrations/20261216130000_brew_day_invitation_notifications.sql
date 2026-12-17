ALTER TABLE public.community_notifications
  DROP CONSTRAINT IF EXISTS community_notifications_type_check;

ALTER TABLE public.community_notifications
  ADD CONSTRAINT community_notifications_type_check
  CHECK (type IN ('friend_request', 'message', 'brew_day_invitation'));
