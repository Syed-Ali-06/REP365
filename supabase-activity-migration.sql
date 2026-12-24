-- REP365 activity history, usernames and personal editing migration
-- Run once in Supabase SQL Editor.

alter table public.profiles add column if not exists username text;

-- Restore usernames for existing accounts from their signup metadata.
update public.profiles p
set username = lower(regexp_replace(coalesce(u.raw_user_meta_data->>'username','member_'||left(u.id::text,8)), '[^a-zA-Z0-9_]', '', 'g'))
from auth.users u
where u.id = p.id and (p.username is null or length(trim(p.username)) = 0);

create unique index if not exists profiles_username_unique
on public.profiles (lower(username))
where username is not null;

-- Keep each user's activity private from edits/deletions by other accounts.
drop policy if exists "Users update own activity logs" on public.activity_logs;
create policy "Users update own activity logs"
on public.activity_logs for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users delete own activity logs" on public.activity_logs;
create policy "Users delete own activity logs"
on public.activity_logs for delete to authenticated
using (auth.uid() = user_id);

-- Allow users to create their own profile row and update their own username/display name.
drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
on public.profiles for update to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);
