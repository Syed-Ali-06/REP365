-- REP365 private owner invitation migration
-- Run this once in Supabase SQL Editor for the REP365 project.
-- Only the owner UID below may create invitations.

create table if not exists public.owner_invites (
  token uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete cascade,
  used_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);

alter table public.owner_invites enable row level security;
revoke all on public.owner_invites from anon, authenticated;

-- Only the designated owner may initiate new friend requests from the app.
drop policy if exists "Users send friend requests" on public.friendships;
drop policy if exists "Only REP365 owner can send friend requests" on public.friendships;
create policy "Only REP365 owner can send friend requests"
on public.friendships for insert to authenticated
with check (auth.uid() = '0871694f-a6b6-4760-a3ab-c4335d315965'::uuid);

create or replace function public.create_owner_invite()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare new_token uuid;
begin
  if auth.uid() is distinct from '0871694f-a6b6-4760-a3ab-c4335d315965'::uuid then
    raise exception 'Only the REP365 owner can create invitations.';
  end if;
  insert into public.owner_invites(created_by)
  values (auth.uid())
  returning token into new_token;
  return new_token;
end;
$$;

create or replace function public.accept_owner_invite(invite_token uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare invite_row public.owner_invites%rowtype;
declare owner_id uuid := '0871694f-a6b6-4760-a3ab-c4335d315965'::uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before accepting an invitation.';
  end if;
  if auth.uid() = owner_id then
    raise exception 'The owner cannot accept their own invitation.';
  end if;

  select * into invite_row
  from public.owner_invites
  where token = invite_token
    and used_by is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'This invitation is invalid, expired or already used.';
  end if;

  if invite_row.created_by <> owner_id then
    raise exception 'This invitation was not created by the REP365 owner.';
  end if;

  if not exists (
    select 1 from public.friendships
    where (requester_id = owner_id and addressee_id = auth.uid())
       or (requester_id = auth.uid() and addressee_id = owner_id)
  ) then
    insert into public.friendships(requester_id, addressee_id, status)
    values (owner_id, auth.uid(), 'accepted');
  end if;

  update public.owner_invites set used_by = auth.uid() where token = invite_token;
  return true;
end;
$$;

revoke all on function public.create_owner_invite() from public, anon;
revoke all on function public.accept_owner_invite(uuid) from public, anon;
grant execute on function public.create_owner_invite() to authenticated;
grant execute on function public.accept_owner_invite(uuid) to authenticated;
