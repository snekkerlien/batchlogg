CREATE TABLE public.recipe_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE UNIQUE INDEX recipe_share_links_one_active_per_recipe
  ON public.recipe_share_links (recipe_id)
  WHERE revoked_at IS NULL;

CREATE INDEX recipe_share_links_owner_idx
  ON public.recipe_share_links (owner_id, recipe_id);

ALTER TABLE public.recipe_share_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.recipe_share_links FROM anon, authenticated;
