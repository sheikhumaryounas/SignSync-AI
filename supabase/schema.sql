-- SignSync AI: Supabase schema for account data and communication history.
-- Run once in the Supabase dashboard: SQL Editor > New query > paste > Run.
-- Safe to re-run: every statement is idempotent.

-- ---------------------------------------------------------------------------
-- Accounts. Passwords live in Supabase Auth (auth.users), never in these tables.
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  name        text not null,
  email       text not null,
  phone       text unique,
  role        text not null default 'normal'
              check (role in ('deaf_mute', 'blind_hearing', 'normal', 'admin')),
  avatar_url  text,
  created_at  timestamptz not null default now()
);

-- Creates the profile when someone signs up. The role comes from the sign-up form, which the
-- user controls, so only the three self-service roles are accepted: nobody can sign up as admin.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_role text := new.raw_user_meta_data ->> 'role';
begin
  insert into public.profiles (id, name, email, phone, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1)),
    new.email,
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    case when meta_role in ('deaf_mute', 'blind_hearing', 'normal') then meta_role else 'normal' end
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Users may edit these columns only. role stays out of reach, so nobody can promote themselves.
revoke update on public.profiles from authenticated;
grant update (name, email, phone, avatar_url) on public.profiles to authenticated;

-- Sign-in by phone number: the app needs the email that belongs to a number before it can
-- ask Supabase Auth for a session. Returns only the email, and only for an exact number.
create or replace function public.email_for_phone(p_phone text)
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select email from public.profiles where phone = p_phone limit 1;
$$;
revoke all on function public.email_for_phone(text) from public;
grant execute on function public.email_for_phone(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Account history: sign-up, sign-in and profile changes of the signed-in user.
-- ---------------------------------------------------------------------------

create table if not exists public.account_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  action      text not null,               -- user_signup, user_login, profile_update
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists account_events_user_idx on public.account_events (user_id, created_at desc);

alter table public.account_events enable row level security;

drop policy if exists "account_events: read own" on public.account_events;
create policy "account_events: read own" on public.account_events
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "account_events: add own" on public.account_events;
create policy "account_events: add own" on public.account_events
  for insert to authenticated with check (user_id = auth.uid());
-- No update or delete policy: the history cannot be edited from the app.

-- ---------------------------------------------------------------------------
-- Communication history (EUC8): one session holds the records of one conversation.
-- ---------------------------------------------------------------------------

create table if not exists public.communication_sessions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade default auth.uid(),
  title           text not null,
  modality        text not null
                  check (modality in ('sign_to_text', 'speech_to_sign', 'text_to_sign', 'bidirectional')),
  started_at      timestamptz not null,
  ended_at        timestamptz not null,
  avg_confidence  real,
  sign_count      integer not null default 0,
  preview_en      text not null default '',
  preview_ur      text not null default '',
  created_at      timestamptz not null default now()
);
create index if not exists communication_sessions_user_idx
  on public.communication_sessions (user_id, started_at desc);

create table if not exists public.translation_records (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.communication_sessions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade default auth.uid(),
  speaker        text not null check (speaker in ('self', 'other')),
  speaker_name   text not null,
  input_mode     text not null check (input_mode in ('sign', 'speech', 'text')),
  output_en      text not null default '',
  output_ur      text not null default '',
  sign_sequence  jsonb not null default '[]',
  created_at     timestamptz not null
);
create index if not exists translation_records_session_idx
  on public.translation_records (session_id, created_at);

alter table public.communication_sessions enable row level security;
alter table public.translation_records enable row level security;

drop policy if exists "sessions: own rows" on public.communication_sessions;
create policy "sessions: own rows" on public.communication_sessions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "records: own rows" on public.translation_records;
create policy "records: own rows" on public.translation_records
  for all to authenticated using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.communication_sessions s where s.id = session_id and s.user_id = auth.uid())
  );

-- Saves a conversation and its records in one transaction, so a failure never leaves a session
-- with half its records. Runs with the caller's rights, so row level security still applies.
create or replace function public.create_session(p_session jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  sid uuid;
  rec jsonb;
  recognised real[];
  first_rec jsonb := p_session -> 'records' -> 0;
begin
  select coalesce(array_agg((t ->> 'confidence')::real), '{}')
    into recognised
    from jsonb_array_elements(p_session -> 'records') r,
         jsonb_array_elements(r -> 'signSequence') t
   where r ->> 'speaker' = 'self' and t ->> 'confidence' is not null;

  insert into public.communication_sessions
    (title, modality, started_at, ended_at, avg_confidence, sign_count, preview_en, preview_ur)
  values (
    p_session ->> 'title',
    p_session ->> 'modality',
    (p_session ->> 'startedAt')::timestamptz,
    (p_session ->> 'endedAt')::timestamptz,
    (select avg(c) from unnest(recognised) c),
    coalesce(array_length(recognised, 1), 0),
    coalesce(first_rec ->> 'outputEn', ''),
    coalesce(first_rec ->> 'outputUr', '')
  )
  returning id into sid;

  for rec in select * from jsonb_array_elements(p_session -> 'records') loop
    insert into public.translation_records
      (session_id, speaker, speaker_name, input_mode, output_en, output_ur, sign_sequence, created_at)
    values (
      sid,
      rec ->> 'speaker',
      rec ->> 'speakerName',
      rec ->> 'inputMode',
      coalesce(rec ->> 'outputEn', ''),
      coalesce(rec ->> 'outputUr', ''),
      coalesce(rec -> 'signSequence', '[]'::jsonb),
      (rec ->> 'createdAt')::timestamptz
    );
  end loop;

  return sid;
end;
$$;
revoke all on function public.create_session(jsonb) from public;
grant execute on function public.create_session(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Table access for signed-in users. Newer Supabase projects no longer grant this on new
-- tables by default; row level security above still limits every user to their own rows.
-- Nothing is granted to anon: signed-out visitors can read none of these tables.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- User activity for administrators: sign-ins, sign-outs and how many signs each user made.
-- ---------------------------------------------------------------------------

-- True when the signed-in user is an administrator. Runs with the owner's rights so the policies
-- below can ask it without the profiles policy calling itself.
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- One row per sign the recognition server answered. There is deliberately no column for which
-- sign it was: administrators may count a user's signs and see when they signed, never what they
-- said (SRS EUC5, EUC8 rule 1).
create table if not exists public.sign_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade default auth.uid(),
  accepted    boolean not null,
  created_at  timestamptz not null default now()
);
create index if not exists sign_events_user_idx on public.sign_events (user_id, created_at desc);

alter table public.sign_events enable row level security;

drop policy if exists "sign_events: add own" on public.sign_events;
create policy "sign_events: add own" on public.sign_events
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "sign_events: read own or admin" on public.sign_events;
create policy "sign_events: read own or admin" on public.sign_events
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Administrators read every account's profile and account history (sign-up, sign-in, sign-out,
-- profile changes). Conversation history stays private: there is no admin policy on it.
drop policy if exists "profiles: admins read all" on public.profiles;
create policy "profiles: admins read all" on public.profiles
  for select to authenticated using (public.is_admin());

drop policy if exists "account_events: admins read all" on public.account_events;
create policy "account_events: admins read all" on public.account_events
  for select to authenticated using (public.is_admin());

-- One row per account for the admin Users screen. Returns nothing to anyone but an administrator.
create or replace function public.admin_user_activity()
returns table (
  id uuid, name text, email text, role text, created_at timestamptz,
  logins bigint, last_login_at timestamptz, last_logout_at timestamptz,
  signs bigint, last_sign_at timestamptz
)
language sql
security definer
set search_path = ''
stable
as $$
  select
    p.id, p.name, p.email, p.role, p.created_at,
    (select count(*) from public.account_events e where e.user_id = p.id and e.action = 'user_login'),
    (select max(e.created_at) from public.account_events e where e.user_id = p.id and e.action = 'user_login'),
    (select max(e.created_at) from public.account_events e where e.user_id = p.id and e.action = 'user_logout'),
    (select count(*) from public.sign_events s where s.user_id = p.id and s.accepted),
    (select max(s.created_at) from public.sign_events s where s.user_id = p.id and s.accepted)
  from public.profiles p
  where public.is_admin()
  order by 7 desc nulls last, p.created_at desc;
$$;
revoke all on function public.admin_user_activity() from public;
grant execute on function public.admin_user_activity() to authenticated;

grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select, insert on public.sign_events to authenticated;
grant select, insert on public.account_events to authenticated;
grant select, insert, update, delete on public.communication_sessions to authenticated;
grant select, insert, update, delete on public.translation_records to authenticated;

-- ---------------------------------------------------------------------------
-- SignSync Connect: two-phone conversation (src/services/api/rooms.ts). A room holds two people.
-- Only they can read it (no admin policy, like history), and every write goes through the
-- functions below, so the rules hold whatever the app sends.
-- ---------------------------------------------------------------------------

create table if not exists public.connect_rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null,
  created_by  uuid not null references auth.users (id) on delete cascade,
  status      text not null default 'open' check (status in ('open', 'ended')),
  created_at  timestamptz not null default now(),
  ended_at    timestamptz
);
-- No two open rooms share a code; an ended room's code may be used again.
create unique index if not exists connect_rooms_open_code_idx
  on public.connect_rooms (code) where status = 'open';

create table if not exists public.connect_members (
  room_id    uuid not null references public.connect_rooms (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null,
  side       text not null check (side in ('signer', 'speaker')),
  joined_at  timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- A deleted message keeps its row with the words removed: Realtime can tell the other phone about
-- an update to a protected row, but not reliably about a delete.
create table if not exists public.connect_messages (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null references public.connect_rooms (id) on delete cascade,
  sender_id      uuid not null references auth.users (id) on delete cascade,
  sender_name    text not null,
  side           text not null check (side in ('signer', 'speaker')),
  input_mode     text not null check (input_mode in ('sign', 'speech', 'text')),
  text_en        text not null default '',
  text_ur        text not null default '',
  sign_sequence  jsonb not null default '[]',
  created_at     timestamptz not null default now(),
  deleted_at     timestamptz
);
create index if not exists connect_messages_room_idx on public.connect_messages (room_id, created_at);

-- True when the signed-in user is one of the room's two people. Runs with the owner's rights so
-- the connect_members policy can ask it without calling itself.
create or replace function public.is_room_member(p_room uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select exists (select 1 from public.connect_members where room_id = p_room and user_id = auth.uid());
$$;

alter table public.connect_rooms enable row level security;
alter table public.connect_members enable row level security;
alter table public.connect_messages enable row level security;

drop policy if exists "connect_rooms: members read" on public.connect_rooms;
create policy "connect_rooms: members read" on public.connect_rooms
  for select to authenticated using (public.is_room_member(id));

drop policy if exists "connect_members: members read" on public.connect_members;
create policy "connect_members: members read" on public.connect_members
  for select to authenticated using (public.is_room_member(room_id));

drop policy if exists "connect_messages: members read" on public.connect_messages;
create policy "connect_messages: members read" on public.connect_messages
  for select to authenticated using (public.is_room_member(room_id));

-- The functions raise 'unauthorized', 'room_not_found', 'room_full', 'room_ended' or
-- 'not_sender'; the app turns these into its own error messages.
create or replace function public.connect_create_room(p_side text)
returns public.connect_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  room public.connect_rooms;
begin
  if uid is null then raise exception 'unauthorized'; end if;
  loop
    begin
      insert into public.connect_rooms (code, created_by)
      values (floor(100000 + random() * 900000)::int::text, uid)
      returning * into room;
      exit;
    exception when unique_violation then
      -- Another open room has this code: draw again.
      null;
    end;
  end loop;
  insert into public.connect_members (room_id, user_id, name, side)
  values (room.id, uid, (select name from public.profiles where id = uid), p_side);
  return room;
end;
$$;

create or replace function public.connect_join_room(p_code text, p_side text)
returns public.connect_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  room public.connect_rooms;
begin
  if uid is null then raise exception 'unauthorized'; end if;
  -- The open room with this code if there is one, else the latest ended one. The row stays
  -- locked until the join is done, so two people cannot both take the second place.
  select * into room from public.connect_rooms
   where code = p_code
   order by (status = 'open') desc, created_at desc
   limit 1
     for update;
  if not found then raise exception 'room_not_found'; end if;
  if room.status = 'ended' then raise exception 'room_ended'; end if;
  if public.is_room_member(room.id) then return room; end if;
  if (select count(*) from public.connect_members where room_id = room.id) >= 2 then
    raise exception 'room_full';
  end if;
  insert into public.connect_members (room_id, user_id, name, side)
  values (room.id, uid, (select name from public.profiles where id = uid), p_side);
  return room;
end;
$$;

create or replace function public.connect_send_message(p_room uuid, p_message jsonb)
returns public.connect_messages
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.connect_members;
  message public.connect_messages;
  room_status text;
begin
  select * into member from public.connect_members where room_id = p_room and user_id = auth.uid();
  if not found then raise exception 'room_not_found'; end if;
  select status into room_status from public.connect_rooms where id = p_room for share;
  if room_status = 'ended' then raise exception 'room_ended'; end if;
  insert into public.connect_messages
    (room_id, sender_id, sender_name, side, input_mode, text_en, text_ur, sign_sequence)
  values (
    p_room,
    member.user_id,
    member.name,
    member.side,
    p_message ->> 'inputMode',
    coalesce(p_message ->> 'textEn', ''),
    coalesce(p_message ->> 'textUr', ''),
    coalesce(p_message -> 'signSequence', '[]'::jsonb)
  )
  returning * into message;
  return message;
end;
$$;

create or replace function public.connect_delete_message(p_room uuid, p_message uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  sender uuid;
  room_status text;
begin
  if not public.is_room_member(p_room) then raise exception 'room_not_found'; end if;
  select status into room_status from public.connect_rooms where id = p_room for share;
  if room_status = 'ended' then raise exception 'room_ended'; end if;
  select sender_id into sender from public.connect_messages
   where id = p_message and room_id = p_room and deleted_at is null;
  if not found then return; end if;
  if sender <> auth.uid() then raise exception 'not_sender'; end if;
  update public.connect_messages
     set deleted_at = now(), text_en = '', text_ur = '', sign_sequence = '[]'
   where id = p_message;
end;
$$;

create or replace function public.connect_end_room(p_room uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_room_member(p_room) then raise exception 'room_not_found'; end if;
  update public.connect_rooms set status = 'ended', ended_at = now()
   where id = p_room and status = 'open';
end;
$$;

revoke all on function public.is_room_member(uuid) from public;
revoke all on function public.connect_create_room(text) from public;
revoke all on function public.connect_join_room(text, text) from public;
revoke all on function public.connect_send_message(uuid, jsonb) from public;
revoke all on function public.connect_delete_message(uuid, uuid) from public;
revoke all on function public.connect_end_room(uuid) from public;
grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.connect_create_room(text) to authenticated;
grant execute on function public.connect_join_room(text, text) to authenticated;
grant execute on function public.connect_send_message(uuid, jsonb) to authenticated;
grant execute on function public.connect_delete_message(uuid, uuid) to authenticated;
grant execute on function public.connect_end_room(uuid) to authenticated;
grant select on public.connect_rooms, public.connect_members, public.connect_messages to authenticated;

-- Realtime: changes to these tables reach the phones that are allowed to read them.
do $$
declare
  t text;
begin
  foreach t in array array['connect_rooms', 'connect_members', 'connect_messages'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- SignSync Connect invites: ask someone into your room without sending them the code. An invite
-- shows inside their app. Nothing here tells the sender whether an email has an account.
-- ---------------------------------------------------------------------------

create table if not exists public.connect_invites (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.connect_rooms (id) on delete cascade,
  from_user   uuid not null references auth.users (id) on delete cascade,
  from_name   text not null,
  from_side   text not null check (from_side in ('signer', 'speaker')),
  to_user     uuid not null references auth.users (id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'declined')),
  created_at  timestamptz not null default now(),
  unique (room_id, to_user)
);
create index if not exists connect_invites_to_idx on public.connect_invites (to_user, status);

alter table public.connect_invites enable row level security;

drop policy if exists "connect_invites: sent to me" on public.connect_invites;
create policy "connect_invites: sent to me" on public.connect_invites
  for select to authenticated using (to_user = auth.uid());

-- The people this user has shared a room with, latest first.
create or replace function public.connect_recent_partners()
returns table (user_id uuid, name text)
language sql
security definer
set search_path = ''
stable
as $$
  select other.user_id, p.name
    from public.connect_members mine
    join public.connect_members other on other.room_id = mine.room_id and other.user_id <> mine.user_id
    join public.profiles p on p.id = other.user_id
   where mine.user_id = auth.uid()
   group by other.user_id, p.name
   order by max(other.joined_at) desc
   limit 10;
$$;

-- Used by the two invite functions below only; no one can call it directly.
create or replace function public.connect_add_invite(p_room uuid, p_to uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  member public.connect_members;
  room_status text;
begin
  select * into member from public.connect_members where room_id = p_room and user_id = auth.uid();
  if not found then raise exception 'room_not_found'; end if;
  select status into room_status from public.connect_rooms where id = p_room;
  if room_status = 'ended' then raise exception 'room_ended'; end if;
  -- No account, yourself, or someone already in the room: nothing to send, and no error.
  if p_to is null or p_to = auth.uid()
     or exists (select 1 from public.connect_members where room_id = p_room and user_id = p_to) then
    return;
  end if;
  insert into public.connect_invites (room_id, from_user, from_name, from_side, to_user)
  values (p_room, member.user_id, member.name, member.side, p_to)
  on conflict (room_id, to_user) do update
    set from_user = excluded.from_user, from_name = excluded.from_name,
        from_side = excluded.from_side, status = 'pending', created_at = now();
end;
$$;

-- The email is looked up in auth.users: unlike the profile copy, a user cannot set it to
-- someone else's address and receive their invites.
create or replace function public.connect_invite_email(p_room uuid, p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.connect_add_invite(
    p_room,
    (select u.id from auth.users u join public.profiles p on p.id = u.id
      where lower(u.email) = lower(trim(p_email)) and p.role <> 'admin' limit 1)
  );
end;
$$;

create or replace function public.connect_invite_user(p_room uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.connect_recent_partners() r where r.user_id = p_user) then
    raise exception 'room_not_found';
  end if;
  perform public.connect_add_invite(p_room, p_user);
end;
$$;

-- Invites still waiting for an answer, to rooms that are open and have a free place. A function
-- because the invited person cannot read the room until they join it.
create or replace function public.connect_my_invites()
returns table (id uuid, from_name text, from_side text, created_at timestamptz)
language sql
security definer
set search_path = ''
stable
as $$
  select i.id, i.from_name, i.from_side, i.created_at
    from public.connect_invites i
    join public.connect_rooms r on r.id = i.room_id
   where i.to_user = auth.uid() and i.status = 'pending' and r.status = 'open'
     and (select count(*) from public.connect_members m where m.room_id = i.room_id) < 2
   order by i.created_at desc;
$$;

create or replace function public.connect_accept_invite(p_invite uuid, p_side text)
returns public.connect_rooms
language plpgsql
security definer
set search_path = ''
as $$
declare
  invite public.connect_invites;
  room public.connect_rooms;
begin
  select * into invite from public.connect_invites where id = p_invite and to_user = auth.uid();
  if not found then raise exception 'room_not_found'; end if;
  -- Joining by the code applies the same rules (ended, full) and holds the same lock.
  select * into room from public.connect_rooms where id = invite.room_id for update;
  if room.status = 'ended' then raise exception 'room_ended'; end if;
  if not public.is_room_member(room.id) then
    if (select count(*) from public.connect_members where room_id = room.id) >= 2 then
      raise exception 'room_full';
    end if;
    insert into public.connect_members (room_id, user_id, name, side)
    values (room.id, auth.uid(), (select name from public.profiles where id = auth.uid()), p_side);
  end if;
  update public.connect_invites set status = 'accepted' where id = p_invite;
  return room;
end;
$$;

create or replace function public.connect_decline_invite(p_invite uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.connect_invites set status = 'declined' where id = p_invite and to_user = auth.uid();
$$;

-- Newer and older projects differ in what new functions get by default, so anon is named too.
revoke all on function public.connect_recent_partners() from public, anon;
revoke all on function public.connect_add_invite(uuid, uuid) from public, anon, authenticated;
revoke all on function public.connect_invite_email(uuid, text) from public, anon;
revoke all on function public.connect_invite_user(uuid, uuid) from public, anon;
revoke all on function public.connect_my_invites() from public, anon;
revoke all on function public.connect_accept_invite(uuid, text) from public, anon;
revoke all on function public.connect_decline_invite(uuid) from public, anon;
grant execute on function public.connect_recent_partners() to authenticated;
grant execute on function public.connect_invite_email(uuid, text) to authenticated;
grant execute on function public.connect_invite_user(uuid, uuid) to authenticated;
grant execute on function public.connect_my_invites() to authenticated;
grant execute on function public.connect_accept_invite(uuid, text) to authenticated;
grant execute on function public.connect_decline_invite(uuid) to authenticated;
grant select on public.connect_invites to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'connect_invites'
  ) then
    alter publication supabase_realtime add table public.connect_invites;
  end if;
end;
$$;
