-- Per-account office directory. Provider authorizations stay outside this table.
create table public.rp_office_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  office text not null check (office in ('deblaq', 'win')),
  platform text not null check (platform in ('facebook','instagram','youtube','tiktok','whatsapp','phone','email')),
  label text not null check (char_length(btrim(label)) between 1 and 48 and label !~ '[[:cntrl:]]'),
  address text not null check (char_length(address) between 1 and 254 and address !~ '[[:space:][:cntrl:]]'),
  created_at timestamptz not null default now()
);
create index rp_office_contacts_owner_idx on public.rp_office_contacts (user_id, office, created_at desc, id desc);
alter table public.rp_office_contacts enable row level security;
revoke all on public.rp_office_contacts from public, anon, authenticated;
grant select, delete on public.rp_office_contacts to authenticated;
grant insert (user_id,office,platform,label,address), update (platform,label,address)
  on public.rp_office_contacts to authenticated;
create policy office_contact_owner on public.rp_office_contacts
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
