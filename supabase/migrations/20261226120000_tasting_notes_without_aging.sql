-- Tasting notes can be added to any batch, without starting bottle aging first.
alter table public.batch_aging_tastings alter column batch_aging_id drop not null;

-- Notes are deleted together with their batch, also when they don't belong to a bottle aging record.
do $$
declare
  link record;
begin
  for link in
    select conname
    from pg_catalog.pg_constraint
    where conrelid = 'public.batch_aging_tastings'::regclass
      and confrelid = 'public.batches'::regclass
      and contype = 'f'
      and confdeltype <> 'c'
      and pg_catalog.array_length(conkey, 1) = 1
  loop
    execute format('alter table public.batch_aging_tastings drop constraint %I', link.conname);
    execute format(
      'alter table public.batch_aging_tastings add constraint %I foreign key (batch_id) references public.batches (id) on delete cascade',
      link.conname
    );
  end loop;
end;
$$;

create index if not exists batch_aging_tastings_batch_date_idx
  on public.batch_aging_tastings (batch_id, tasted_at desc);
