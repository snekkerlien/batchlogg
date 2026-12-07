ALTER TABLE public.feedback_conversations
  ADD COLUMN IF NOT EXISTS closed_at timestamptz;

CREATE OR REPLACE FUNCTION public.prevent_closed_feedback_messages()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  conversation_closed_at timestamptz;
BEGIN
  SELECT closed_at INTO conversation_closed_at
  FROM public.feedback_conversations
  WHERE id = NEW.conversation_id
  FOR UPDATE;

  IF conversation_closed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Support conversation is closed' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER feedback_messages_prevent_closed
BEFORE INSERT ON public.feedback_messages
FOR EACH ROW EXECUTE FUNCTION public.prevent_closed_feedback_messages();
