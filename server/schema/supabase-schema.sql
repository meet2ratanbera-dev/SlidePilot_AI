-- SlidePilot AI v3.0 — Optional Cloud Mode Schema for Supabase (PostgreSQL + RLS + Storage)
-- Apply this migration in your Supabase SQL Editor when enabling Cloud Mode.

create extension if not exists pgcrypto;
create schema if not exists private;

-- 1. User Profiles & Synced Preferences
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  avatar_url text,
  preferred_voice_lang text not null default 'en-IN',
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add column if not exists preferences jsonb not null default '{}'::jsonb;

alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 2. Presentations Metadata
create table if not exists public.presentations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  original_name text not null,
  file_type text not null check (file_type in ('pptx', 'pdf')),
  file_size bigint not null default 0,
  category text not null default 'General',
  is_favourite boolean not null default false,
  slide_count integer not null default 0,
  storage_path text not null,
  uploaded_at timestamptz not null default now(),
  last_opened timestamptz not null default now()
);

create index if not exists idx_presentations_user_last_opened
  on public.presentations (user_id, last_opened desc);

alter table public.presentations enable row level security;

drop policy if exists "Users can select own presentations" on public.presentations;
create policy "Users can select own presentations"
  on public.presentations for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own presentations" on public.presentations;
create policy "Users can insert own presentations"
  on public.presentations for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own presentations" on public.presentations;
create policy "Users can update own presentations"
  on public.presentations for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own presentations" on public.presentations;
create policy "Users can delete own presentations"
  on public.presentations for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 3. Private Speaker Notes
create table if not exists public.speaker_notes (
  presentation_id uuid primary key references public.presentations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  notes_by_slide jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_speaker_notes_user_id
  on public.speaker_notes (user_id);

alter table public.speaker_notes enable row level security;

drop policy if exists "Users can select own speaker notes" on public.speaker_notes;
create policy "Users can select own speaker notes"
  on public.speaker_notes for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own speaker notes" on public.speaker_notes;
create policy "Users can insert own speaker notes"
  on public.speaker_notes for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own speaker notes" on public.speaker_notes;
create policy "Users can update own speaker notes"
  on public.speaker_notes for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own speaker notes" on public.speaker_notes;
create policy "Users can delete own speaker notes"
  on public.speaker_notes for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. AI Copilot Chat History
create table if not exists public.ai_chats (
  presentation_id uuid primary key references public.presentations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_chats_user_id
  on public.ai_chats (user_id);

alter table public.ai_chats enable row level security;

drop policy if exists "Users can select own ai chats" on public.ai_chats;
create policy "Users can select own ai chats"
  on public.ai_chats for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own ai chats" on public.ai_chats;
create policy "Users can insert own ai chats"
  on public.ai_chats for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own ai chats" on public.ai_chats;
create policy "Users can update own ai chats"
  on public.ai_chats for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own ai chats" on public.ai_chats;
create policy "Users can delete own ai chats"
  on public.ai_chats for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 5. Presentation Analytics Sessions
create table if not exists public.analytics_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  presentation_id uuid references public.presentations (id) on delete set null,
  presentation_name text not null,
  total_slides integer not null default 0,
  slides_covered integer not null default 0,
  duration_seconds integer not null default 0,
  voice_total integer not null default 0,
  voice_success integer not null default 0,
  voice_failed integer not null default 0,
  slide_durations jsonb not null default '{}'::jsonb,
  navigation_history jsonb not null default '[]'::jsonb,
  started_at timestamptz not null,
  ended_at timestamptz not null
);

alter table public.analytics_sessions
  add column if not exists voice_failed integer not null default 0,
  add column if not exists navigation_history jsonb not null default '[]'::jsonb;

create index if not exists idx_analytics_user_started
  on public.analytics_sessions (user_id, started_at desc);

create index if not exists idx_analytics_presentation_id
  on public.analytics_sessions (presentation_id);

alter table public.analytics_sessions enable row level security;

drop policy if exists "Users can select own analytics sessions" on public.analytics_sessions;
create policy "Users can select own analytics sessions"
  on public.analytics_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own analytics sessions" on public.analytics_sessions;
create policy "Users can insert own analytics sessions"
  on public.analytics_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own analytics sessions" on public.analytics_sessions;
create policy "Users can update own analytics sessions"
  on public.analytics_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own analytics sessions" on public.analytics_sessions;
create policy "Users can delete own analytics sessions"
  on public.analytics_sessions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 6. Presentation Rehearsal Sessions
create table if not exists public.rehearsal_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  presentation_id uuid references public.presentations (id) on delete set null,
  presentation_name text not null,
  total_slides integer not null default 0,
  slides_practised integer not null default 0,
  duration_seconds integer not null default 0,
  covered_concepts jsonb not null default '[]'::jsonb,
  missing_concepts jsonb not null default '[]'::jsonb,
  slide_reports jsonb not null default '[]'::jsonb,
  ai_suggestions text,
  started_at timestamptz not null,
  ended_at timestamptz not null
);

create index if not exists idx_rehearsal_user_started
  on public.rehearsal_sessions (user_id, started_at desc);

create index if not exists idx_rehearsal_presentation_id
  on public.rehearsal_sessions (presentation_id);

alter table public.rehearsal_sessions enable row level security;

drop policy if exists "Users can select own rehearsal sessions" on public.rehearsal_sessions;
create policy "Users can select own rehearsal sessions"
  on public.rehearsal_sessions for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own rehearsal sessions" on public.rehearsal_sessions;
create policy "Users can insert own rehearsal sessions"
  on public.rehearsal_sessions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own rehearsal sessions" on public.rehearsal_sessions;
create policy "Users can update own rehearsal sessions"
  on public.rehearsal_sessions for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own rehearsal sessions" on public.rehearsal_sessions;
create policy "Users can delete own rehearsal sessions"
  on public.rehearsal_sessions for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 7. Explicit Data API Privileges
grant usage on schema public to authenticated;

revoke all on table public.profiles from anon, public;
revoke all on table public.presentations from anon, public;
revoke all on table public.speaker_notes from anon, public;
revoke all on table public.ai_chats from anon, public;
revoke all on table public.analytics_sessions from anon, public;
revoke all on table public.rehearsal_sessions from anon, public;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.presentations to authenticated;
grant select, insert, update, delete on table public.speaker_notes to authenticated;
grant select, insert, update, delete on table public.ai_chats to authenticated;
grant select, insert, update, delete on table public.analytics_sessions to authenticated;
grant select, insert, update, delete on table public.rehearsal_sessions to authenticated;

-- 8. Automatic Profile Sync on Auth User Signup
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, ''), '@', 1)),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function private.handle_new_user() from PUBLIC, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- 9. Storage Bucket & RLS Policies
insert into storage.buckets (id, name, public)
values ('presentations', 'presentations', false)
on conflict (id) do nothing;

drop policy if exists "Users can read own presentation files" on storage.objects;
create policy "Users can read own presentation files"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'presentations' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users can upload own presentation files" on storage.objects;
create policy "Users can upload own presentation files"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'presentations' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users can update own presentation files" on storage.objects;
create policy "Users can update own presentation files"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'presentations' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'presentations' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Users can delete own presentation files" on storage.objects;
create policy "Users can delete own presentation files"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'presentations' and (storage.foldername(name))[1] = (select auth.uid())::text);
