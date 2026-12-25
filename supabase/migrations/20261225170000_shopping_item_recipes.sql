-- What a shopping-list item is for, and the inventory category it belongs to.
-- Can be run more than once.
ALTER TABLE public.shopping_list_items
  -- Every recipe it is for. recipe_id is still what decides whether stock covers it.
  ADD COLUMN IF NOT EXISTS recipe_ids uuid[] NOT NULL DEFAULT '{}',
  -- Chosen when it is added by hand. Otherwise the category is found by name.
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS subcategory text;

UPDATE public.shopping_list_items
   SET recipe_ids = ARRAY[recipe_id]
 WHERE recipe_id IS NOT NULL AND recipe_ids = '{}';
