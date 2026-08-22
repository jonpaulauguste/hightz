-- One row per signed-in person, holding the little we keep about them.
--
-- Deliberately almost empty. The only thing worth storing is the FPL team ID,
-- so that it follows someone between devices instead of living in one
-- browser's localStorage. Everything else the site needs it fetches from the
-- FPL API at the moment it is needed.
--
-- Apply with: supabase db push   (or paste into the SQL editor)

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  fpl_team_id text,
  updated_at  timestamptz not null default now(),

  -- Digits only, matching the check the browser and the proxy routes both
  -- make. Constraining it here means a tampered client cannot store junk that
  -- some later query has to defend against.
  constraint fpl_team_id_is_numeric check (fpl_team_id is null or fpl_team_id ~ '^\d{1,12}$')
);

-- Row-level security. Without this line every policy below is decoration and
-- the anon key — which is public by design — would read the whole table.
alter table public.profiles enable row level security;

-- Three policies, all saying the same thing: you can see and change your own
-- row and nobody else's. `auth.uid()` is the id in the caller's JWT, which the
-- database verifies; it cannot be spoofed from the browser.
create policy "read own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "create own profile"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "update own profile"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- No delete policy: deleting the auth user cascades to this row, which is the
-- only route that should remove one.

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
-- Pinned so the function cannot be hijacked by a search_path a caller controls.
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();
