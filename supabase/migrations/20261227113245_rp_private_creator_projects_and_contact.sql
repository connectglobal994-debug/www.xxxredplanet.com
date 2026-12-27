-- Private creator drafts and optional contact information. No publication or payment authority.
create table public.rp_private_contact_details (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_number text not null check (phone_number ~ '^[+][1-9][0-9]{7,14}$'),
  updated_at timestamptz not null default now()
);
alter table public.rp_private_contact_details enable row level security;
revoke all on public.rp_private_contact_details from public, anon, authenticated;
grant select, insert, update, delete on public.rp_private_contact_details to authenticated;
create policy contact_owner_read on public.rp_private_contact_details for select to authenticated using ((select auth.uid())=user_id);
create policy contact_owner_insert on public.rp_private_contact_details for insert to authenticated with check ((select auth.uid())=user_id);
create policy contact_owner_update on public.rp_private_contact_details for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy contact_owner_delete on public.rp_private_contact_details for delete to authenticated using ((select auth.uid())=user_id);

create table public.rp_creator_projects (
  id uuid primary key,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 160),
  artist_name text not null check (char_length(artist_name) between 2 and 120),
  release_type text not null check (release_type in ('album','ep','beat_pack','recording')),
  service_interest text not null default 'editorial' check (service_interest in ('editorial','project_quote','license_quote')),
  track_manifest jsonb not null check (case when jsonb_typeof(track_manifest)='array' then jsonb_array_length(track_manifest) between 1 and 20 else false end),
  rights_declaration boolean not null check (rights_declaration),
  created_at timestamptz not null default now()
);
alter table public.rp_creator_projects enable row level security;
revoke all on public.rp_creator_projects from public, anon, authenticated;
grant select, insert on public.rp_creator_projects to authenticated;
create policy creator_project_read_own on public.rp_creator_projects for select to authenticated using ((select auth.uid())=owner_user_id);
create policy creator_project_insert_own on public.rp_creator_projects for insert to authenticated with check ((select auth.uid())=owner_user_id);
create index rp_creator_projects_owner_created_idx on public.rp_creator_projects(owner_user_id,created_at desc);
comment on table public.rp_creator_projects is 'Private draft metadata only. Never a publication approval, binding agreement, payment or royalty ledger.';
comment on table public.rp_private_contact_details is 'Optional unverified contact number; not a login credential or identity proof.';
