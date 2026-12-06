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
