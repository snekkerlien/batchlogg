-- Which app a contact message is about. Null for messages sent before this was asked, and for refund requests.
ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS product text
  CHECK (product IS NULL OR product IN ('batchlogg', 'connect'));
