INSERT INTO public.feature_toggles (
  key,
  name,
  description,
  enabled,
  requires_developer_only
)
VALUES (
  'brewing-academy',
  'Brewing Academy',
  'Enable the Brewing Academy learning challenges for non-developer users.',
  false,
  true
)
ON CONFLICT (key) DO NOTHING;
