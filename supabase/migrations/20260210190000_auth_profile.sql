-- Epic 1: Auth + Profile foundation for GameHub
-- Safe to run multiple times in development environments.

create extension if not exists citext;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username citext unique not null,
  display_name text not null,
  avatar_path text,
  bio text not null default '',
  links jsonb not null default '{}'::jsonb,
  privacy text not null default 'public' check (privacy in ('public', 'private')),
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_username_idx on public.profiles (username);

create or replace function public.set_profiles_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row
execute function public.set_profiles_updated_at();

create or replace function public.is_profile_admin(uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = uid
      and p.role = 'admin'
  );
$$;

revoke all on function public.is_profile_admin(uuid) from public;
grant execute on function public.is_profile_admin(uuid) to authenticated;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_username text;
  safe_username text;
  safe_display_name text;
  safe_privacy text;
begin
  raw_username := coalesce(
    new.raw_user_meta_data ->> 'username',
    split_part(new.email, '@', 1),
    'player'
  );

  safe_username := lower(regexp_replace(raw_username, '[^a-z0-9_.]', '', 'g'));

  if safe_username !~ '^[a-z][a-z0-9_.]{2,23}$' then
    safe_username := ('player_' || substr(replace(new.id::text, '-', ''), 1, 8))::text;
  end if;

  safe_display_name := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(split_part(new.email, '@', 1)), ''),
    'Player'
  );
  safe_display_name := left(safe_display_name, 40);

  safe_privacy := lower(coalesce(new.raw_user_meta_data ->> 'privacy', 'public'));
  if safe_privacy not in ('public', 'private') then
    safe_privacy := 'public';
  end if;

  insert into public.profiles (
    id,
    username,
    display_name,
    bio,
    links,
    privacy,
    role
  )
  values (
    new.id,
    safe_username,
    safe_display_name,
    '',
    '{}'::jsonb,
    safe_privacy,
    'user'
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_auth_user();

alter table public.profiles enable row level security;

-- Remove old policies to keep migration idempotent.
drop policy if exists "profiles_select" on public.profiles;
drop policy if exists "profiles_insert" on public.profiles;
drop policy if exists "profiles_update" on public.profiles;

create policy "profiles_select"
on public.profiles
for select
to authenticated
using (
  privacy = 'public'
  or auth.uid() = id
  or public.is_profile_admin(auth.uid())
);

create policy "profiles_insert"
on public.profiles
for insert
to authenticated
with check (
  auth.uid() = id
);

create policy "profiles_update"
on public.profiles
for update
to authenticated
using (
  auth.uid() = id
  or public.is_profile_admin(auth.uid())
)
with check (
  auth.uid() = id
  or public.is_profile_admin(auth.uid())
);

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- Keep storage policies idempotent.
drop policy if exists "avatars_public_read" on storage.objects;
drop policy if exists "avatars_own_insert" on storage.objects;
drop policy if exists "avatars_own_update" on storage.objects;
drop policy if exists "avatars_own_delete" on storage.objects;

create policy "avatars_public_read"
on storage.objects
for select
to public
using (bucket_id = 'avatars');

create policy "avatars_own_insert"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "avatars_own_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "avatars_own_delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

