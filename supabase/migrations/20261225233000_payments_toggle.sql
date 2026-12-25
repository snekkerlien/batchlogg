-- "Payments" in Feature rollout. While it is off, every member can use everything in Pro.
insert into public.feature_toggles (key, name, description, enabled, requires_developer_only)
values (
  'payments',
  'Payments',
  'Off: every member can use everything in Pro, and nothing can be bought. On: the Free, Premium and Pro plans and their limits apply.',
  false,
  false
)
on conflict (key) do nothing;

create or replace function public.payments_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select enabled from public.feature_toggles where key = 'payments'), false);
$$;

revoke all on function public.payments_enabled() from public;
grant execute on function public.payments_enabled() to authenticated, service_role;

create or replace function public.enforce_premium_menu_preferences()
returns trigger
language plpgsql
as $$
begin
  if new.menu_preferences is distinct from old.menu_preferences
    and coalesce(old.account_tier, 'free') not in ('premium', 'pro')
    and coalesce(old.membership_status, '') not in (
      'admin', 'moderator', 'developer', 'owner', 'sponsor', 'partner', 'founder'
    )
    and public.payments_enabled()
  then
    raise exception 'Menu customization requires Premium' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_free_recipe_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  user_tier text;
  saved_recipe_count bigint;
begin
  if new.user_id is null or auth.role() = 'service_role' or not public.payments_enabled() then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 0));

  select coalesce(account_tier, 'free') into user_tier
  from public.profiles where id = new.user_id;

  if user_tier in ('premium', 'pro') then
    return new;
  end if;

  select count(*) into saved_recipe_count
  from public.recipes where user_id = new.user_id;

  if saved_recipe_count >= 20 then
    raise exception
      'Free accounts can save up to 20 recipes. Delete a recipe or upgrade to Premium to save more.'
      using errcode = '23514', constraint = 'free_recipe_limit';
  end if;

  return new;
end;
$$;
