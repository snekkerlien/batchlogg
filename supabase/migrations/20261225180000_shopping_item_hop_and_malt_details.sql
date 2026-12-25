-- What the brewer wants to buy: alpha acid and harvest year for hops, and color for malts.
-- Can be run more than once.
ALTER TABLE public.shopping_list_items
  ADD COLUMN IF NOT EXISTS alpha_acid numeric CHECK (alpha_acid > 0 AND alpha_acid <= 100),
  ADD COLUMN IF NOT EXISTS hop_year integer CHECK (hop_year BETWEEN 1900 AND 2200),
  ADD COLUMN IF NOT EXISTS ebc numeric CHECK (ebc >= 0);
