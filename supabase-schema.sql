-- REP365 initial Supabase schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;
create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default 'Member',
 invite_code text unique not null default upper(substr(encode(gen_random_bytes(8),'hex'),1,8)),
 created_at timestamptz not null default now()
);
create table if not exists public.challenges (
 id uuid primary key default gen_random_uuid(),
 name text not null default '365 Day Challenge',
 start_date date not null default current_date,
 target_type text not null default 'day_number' check (target_type in ('day_number','custom')),
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default now()
);
create table if not exists public.challenge_members (
 challenge_id uuid not null references public.challenges(id) on delete cascade,
 user_id uuid not null references public.profiles(id) on delete cascade,
 role text not null default 'member',
 joined_at timestamptz not null default now(),
 primary key(challenge_id,user_id)
);
create table if not exists public.exercise_logs (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.profiles(id) on delete cascade,
 challenge_id uuid references public.challenges(id) on delete set null,
 exercise text not null,
 amount numeric not null check(amount>0),
 unit text not null,
 verified boolean not null default false,
 metadata jsonb not null default '{}'::jsonb,
 performed_at timestamptz not null default now(),
 created_at timestamptz not null default now()
);
create table if not exists public.friendships (
 id uuid primary key default gen_random_uuid(),
 requester uuid not null references public.profiles(id) on delete cascade,
 addressee uuid not null references public.profiles(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','blocked')),
 created_at timestamptz not null default now(),
 unique(requester,addressee), check(requester<>addressee)
);
create index if not exists exercise_logs_user_date_idx on public.exercise_logs(user_id,performed_at desc);
create index if not exists challenge_members_user_idx on public.challenge_members(user_id);

alter table public.profiles enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_members enable row level security;
alter table public.exercise_logs enable row level security;
alter table public.friendships enable row level security;
create policy "Profiles visible to signed in users" on public.profiles for select to authenticated using (true);
create policy "Users create own profile" on public.profiles for insert to authenticated with check (auth.uid()=id);
create policy "Users update own profile" on public.profiles for update to authenticated using (auth.uid()=id) with check (auth.uid()=id);
create policy "Challenge members can view challenge" on public.challenges for select to authenticated using (exists(select 1 from public.challenge_members cm where cm.challenge_id=id and cm.user_id=auth.uid()));
create policy "Users create challenges" on public.challenges for insert to authenticated with check (created_by=auth.uid());
create policy "Members view membership" on public.challenge_members for select to authenticated using (exists(select 1 from public.challenge_members mine where mine.challenge_id=challenge_id and mine.user_id=auth.uid()));
create policy "Challenge creator adds members" on public.challenge_members for insert to authenticated with check (exists(select 1 from public.challenges c where c.id=challenge_id and c.created_by=auth.uid()) or user_id=auth.uid());
create policy "Members read challenge logs" on public.exercise_logs for select to authenticated using (user_id=auth.uid() or exists(select 1 from public.challenge_members mine join public.challenge_members theirs on theirs.challenge_id=mine.challenge_id where mine.user_id=auth.uid() and theirs.user_id=exercise_logs.user_id));
create policy "Users insert own logs" on public.exercise_logs for insert to authenticated with check(user_id=auth.uid());
create policy "Users update own logs" on public.exercise_logs for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy "Friend participants read friendship" on public.friendships for select to authenticated using(auth.uid()=requester or auth.uid()=addressee);
create policy "Users send friend requests" on public.friendships for insert to authenticated with check(auth.uid()=requester);
create policy "Addressee updates requests" on public.friendships for update to authenticated using(auth.uid()=addressee) with check(auth.uid()=addressee);
