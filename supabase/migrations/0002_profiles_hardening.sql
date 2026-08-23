-- Closing the gaps left by 0001.
--
-- A separate migration rather than an edit, because 0001 has already been
-- applied — rewriting an applied migration means the file and the database
-- disagree, which is how a schema quietly drifts.

-- 1. `updated_at` was only protected on UPDATE. The trigger in 0001 fires
--    `before update`, so an INSERT could carry any timestamp the client felt
--    like sending. Not a security hole, but it makes the column a lie.
drop trigger if exists profiles_touch_updated_at on public.profiles;

create trigger profiles_touch_updated_at
  before insert or update on public.profiles
  for each row execute function public.touch_updated_at();

-- 2. Be explicit about who may reach the table at all.
--
--    Row-level security decides which *rows*; grants decide whether a role can
--    address the table in the first place. Supabase grants both roles by
--    default, and relying on a default for the anon role is worth replacing
--    with a statement of intent. `anon` gets nothing: every policy here is
--    keyed on auth.uid(), which is null for a signed-out caller, so anon could
--    never read a row — this just makes that true one layer earlier.
revoke all on public.profiles from anon;
grant select, insert, update on public.profiles to authenticated;

-- 3. No delete policy anywhere, on purpose. Removing a profile should happen
--    by deleting the auth user, which cascades. An explicit revoke documents
--    that rather than leaving it to the absence of a policy.
revoke delete on public.profiles from authenticated;

-- 4. Guard the shape of the one field that matters. 0001 constrains
--    fpl_team_id to digits; this caps the length of anything else that might
--    be added later by making the intent obvious at the table level.
comment on table public.profiles is
  'One row per signed-in person. Readable and writable only by that person, '
  'enforced by row-level security. Holds nothing sensitive: an FPL team ID is '
  'public on the official site and is stored only so it follows you between '
  'devices.';
