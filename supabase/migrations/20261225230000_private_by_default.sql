-- New profiles and vessels are private until the owner chooses to share them.
-- Existing profiles and vessels keep the choice they have now.
alter table public.profiles alter column is_public set default false;
alter table public.kar alter column is_public set default false;
