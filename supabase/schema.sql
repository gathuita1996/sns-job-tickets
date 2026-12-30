-- =============================================================================
-- SNS Job Cards -- REBUILD for a NEW, EMPTY Supabase project.
--
-- Paste the whole file into the SQL editor of the new project and run it once.
-- It builds every table, rule, trigger and the receipts bucket, plus the stock
-- catalogue. The first person to sign up becomes the admin, and staff need the
-- access code SNS-TEAM-2026 (change it in Settings afterwards).
--
-- Safety: it refuses to run if the database already has tables.
-- =============================================================================
do $$ begin
  if to_regclass('public.profiles') is not null or to_regclass('public.jobs') is not null then
    raise exception 'This database already has tables. Run this file only in a NEW, empty Supabase project.';
  end if;
end $$;

-- ============================================================================
-- Swahili Net Solution — Job Cards
-- Supabase schema: tables, auto-numbering, first-user-is-admin, and RLS.
--
-- HOW TO RUN THIS:
-- Supabase dashboard -> your project -> SQL Editor -> New query
-- Paste this whole file -> Run.
-- Safe to run once on a fresh project. Re-running on an existing project
-- will error on "already exists" — that's expected, not a problem.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. PROFILES
-- One row per app user, linked 1:1 to Supabase's built-in auth.users table.
-- role is 'member' or 'admin'. The very first person to ever sign up becomes
-- admin automatically (see handle_new_user() below) — no hardcoded code to
-- leak, no manual dashboard edit required for the first admin.
-- ----------------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text not null unique,
  full_name   text not null,
  contact     text not null,
  role        text not null default 'member' check (role in ('member', 'admin')),
  title       text,
  created_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. JOBS
-- job_code (e.g. JC-0001) is generated server-side by a sequence, so two
-- people filing at the same moment can never collide — a real backend gets
-- you this for free, which the old client-only version couldn't guarantee.
-- ----------------------------------------------------------------------------
create table public.jobs (
  id                 bigint generated always as identity primary key,
  job_code           text not null unique,
  job_type           text not null,
  location           text not null,
  requested_by       text,
  requester_contact  text,
  visit_date         date,
  transport_amount   numeric(10,2) not null default 0,
  status             text not null default 'Pending' check (status in ('Pending', 'In Progress', 'Completed')),
  notes              text,
  member_id          uuid not null references public.profiles(id) on delete cascade,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index jobs_member_id_idx on public.jobs(member_id);
create index jobs_status_idx on public.jobs(status);

-- ----------------------------------------------------------------------------
-- 3. AUTO JOB_CODE (JC-0001, JC-0002, ...)
-- ----------------------------------------------------------------------------
create sequence public.job_code_seq start 1;

create or replace function public.set_job_code()
returns trigger as $$
begin
  if new.job_code is null then
    new.job_code := 'JC-' || lpad(nextval('public.job_code_seq')::text, 4, '0');
  end if;
  return new;
end;
$$ language plpgsql;

create trigger trg_set_job_code
before insert on public.jobs
for each row execute function public.set_job_code();

-- ----------------------------------------------------------------------------
-- 4. AUTO updated_at ON JOBS
-- ----------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger as $$
begin
  new.updated_at := now();
  return new;
end;
$$ language plpgsql;

create trigger trg_jobs_touch_updated_at
before update on public.jobs
for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 5. AUTO-CREATE PROFILE ON SIGNUP + FIRST USER = ADMIN + TEAM ACCESS CODE
-- Supabase Auth creates the auth.users row when someone signs up; this
-- trigger creates the matching profiles row from the metadata the app sends
-- (username/full_name/contact/title), and makes the very first signup an
-- admin so there's always a way in.
--
-- It also rejects any signup whose access_code doesn't match the value
-- below — this is what keeps random visitors from signing up. Change
-- 'SNS-TEAM-2026' to something only your team knows, then re-run this
-- CREATE OR REPLACE FUNCTION block (just this block, not the whole file)
-- in the Supabase SQL Editor any time you want to rotate the code. This
-- check lives in the database, not in the website's code, so someone
-- inspecting the site's JavaScript cannot find the real code here.
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger as $$
declare
  first_user boolean;
begin
  if new.raw_user_meta_data->>'access_code' is distinct from 'SNS-TEAM-2026' then
    raise exception 'invalid_access_code';
  end if;

  select not exists(select 1 from public.profiles) into first_user;

  insert into public.profiles (id, username, full_name, contact, role, title)
  values (
    new.id,
    new.raw_user_meta_data->>'username',
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'contact',
    case when first_user then 'admin' else 'member' end,
    new.raw_user_meta_data->>'title'
  );
  return new;
end;
$$ language plpgsql security definer set search_path = public;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 6. is_admin() HELPER
-- security definer so it can check role without re-triggering RLS on
-- profiles (which would otherwise recurse into itself).
-- ----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$ language sql security definer stable set search_path = public;

-- ----------------------------------------------------------------------------
-- 7. PREVENT SELF ROLE ESCALATION
-- Without this, the "update your own profile" policy below would let any
-- member call the API directly and set their own role to 'admin'. Only an
-- existing admin may change someone's role (e.g. to promote a member).
-- ----------------------------------------------------------------------------
create or replace function public.prevent_role_escalation()
returns trigger as $$
begin
  -- auth.uid() is null in the SQL editor, so roles can always be fixed there. Anyone using the
  -- app or API is still checked.
  if auth.uid() is not null and new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Only an admin can change a user''s role.';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

create trigger trg_prevent_role_escalation
before update on public.profiles
for each row execute function public.prevent_role_escalation();

-- ----------------------------------------------------------------------------
-- 8. ENABLE RLS
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.jobs enable row level security;

-- ----------------------------------------------------------------------------
-- 9. PROFILES POLICIES
-- Everyone can read their own profile; admins can read everyone's (needed
-- for the Team tab). Everyone can update their own profile; admins can
-- update anyone's (role changes are still gated by the trigger above).
-- ----------------------------------------------------------------------------
create policy "profiles_select_own_or_admin"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id);

create policy "profiles_update_admin"
  on public.profiles for update
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- 10. JOBS POLICIES
-- Members only ever see/touch rows where member_id = themselves. Admins see
-- and manage every row. Filing (insert) always attaches the job to whoever
-- is signed in — the app's UI only shows the "new job" action to members,
-- matching the original spec that admins view/manage but don't file.
-- ----------------------------------------------------------------------------
-- Added for the rebuild: this column is created again further down, but the policy below
-- reads it, so on an empty database it has to exist first.
alter table public.jobs add column if not exists raised_by uuid references public.profiles(id);

create policy "jobs_select_own_raised_or_admin"
  on public.jobs for select
  using (member_id = auth.uid() or raised_by = auth.uid() or public.is_admin());

create policy "jobs_insert_self_or_admin"
  on public.jobs for insert
  with check (member_id = auth.uid() or public.is_admin());

create policy "jobs_update_own_or_admin"
  on public.jobs for update
  using (member_id = auth.uid() or public.is_admin());

create policy "jobs_delete_own_or_admin"
  on public.jobs for delete
  using (member_id = auth.uid() or public.is_admin());

-- ============================================================================
-- MIGRATION — added later: ticketing-system fields (Other job type detail,
-- priority, overdue reason). Safe to run on an existing, populated database:
-- purely additive, existing rows just get NULL / the default for these.
-- ============================================================================
alter table public.jobs add column if not exists job_type_other text;
alter table public.jobs add column if not exists overdue_reason text;
alter table public.jobs add column if not exists priority text not null default 'Normal'
  check (priority in ('Low', 'Normal', 'High', 'Urgent'));

-- ============================================================================
-- MIGRATION — added later: move the signup access code into a real,
-- admin-manageable table instead of a hardcoded value inside the trigger
-- function. Only admins can read or change it (enforced by RLS below), so
-- it's still invisible to members and to anyone outside the app entirely —
-- but now an admin can actually find and rotate it from the Settings tab
-- instead of needing to come back to the SQL Editor every time.
--
-- IMPORTANT: change 'SNS-TEAM-2026' in the insert below to whatever you
-- ACTUALLY set your access code to earlier. If you never changed it from
-- the original placeholder, leave it as SNS-TEAM-2026.
-- ============================================================================
create table public.app_settings (
  id boolean primary key default true,
  signup_access_code text not null,
  constraint app_settings_single_row check (id)
);

alter table public.app_settings enable row level security;

create policy "app_settings_select_admin"
  on public.app_settings for select
  using (public.is_admin());

create policy "app_settings_update_admin"
  on public.app_settings for update
  using (public.is_admin());

insert into public.app_settings (id, signup_access_code) values (true, 'SNS-TEAM-2026');

create or replace function public.handle_new_user()
returns trigger as $$
declare
  first_user boolean;
  required_code text;
begin
  select signup_access_code into required_code from public.app_settings where id = true;

  if new.raw_user_meta_data->>'access_code' is distinct from required_code then
    raise exception 'invalid_access_code';
  end if;

  select not exists(select 1 from public.profiles) into first_user;

  insert into public.profiles (id, username, full_name, contact, role, title)
  values (
    new.id,
    new.raw_user_meta_data->>'username',
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'contact',
    case when first_user then 'admin' else 'member' end,
    new.raw_user_meta_data->>'title'
  );
  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- ============================================================================
-- MIGRATION — added later: departments, new-customer tracking, commissions.
--
-- Every member now belongs to a department (Sales & Marketing, Technical,
-- or Admin), chosen at signup. This is purely descriptive/organisational —
-- it has no effect on system permissions (that's still the separate `role`
-- column, controlled only by the first-signup-is-admin rule and admin
-- promotion). Existing profiles default to 'technical' since that's what
-- this system was originally built around; an admin can correct any
-- member's department afterwards from the Team tab.
--
-- Sales & Marketing and Technical members both earn a KSh 500 commission
-- per new customer they record — there's no separate "commission" balance
-- stored anywhere; it's always computed as (customer count × 500), so it
-- can never drift out of sync with the underlying customer records.
-- ============================================================================
alter table public.profiles add column if not exists department text not null default 'technical'
  check (department in ('sales', 'technical', 'admin'));

create table public.customers (
  id                 bigint generated always as identity primary key,
  full_name          text not null,
  contact            text not null,
  location           text not null,
  interested_package text,
  notes              text,
  recorded_by        uuid not null references public.profiles(id) on delete cascade,
  created_at         timestamptz not null default now()
);

create index customers_recorded_by_idx on public.customers(recorded_by);

alter table public.customers enable row level security;

-- Any signed-in member can see all customers (needed so a technician can
-- pick a lead sales recorded when filing a New Installation). Adding,
-- editing, or deleting is still restricted to whoever recorded it, or an
-- admin -- only visibility is open.
create policy "customers_select_all_authenticated"
  on public.customers for select
  using (auth.role() = 'authenticated');

create policy "customers_insert_self"
  on public.customers for insert
  with check (recorded_by = auth.uid());

create policy "customers_update_own_or_admin"
  on public.customers for update
  using (recorded_by = auth.uid() or public.is_admin());

create policy "customers_delete_own_or_admin"
  on public.customers for delete
  using (recorded_by = auth.uid() or public.is_admin());

-- Signup trigger now also captures department (defaults to 'technical' if
-- somehow missing from the signup payload, rather than failing the signup).
create or replace function public.handle_new_user()
returns trigger as $$
declare
  first_user boolean;
  required_code text;
begin
  select signup_access_code into required_code from public.app_settings where id = true;

  if new.raw_user_meta_data->>'access_code' is distinct from required_code then
    raise exception 'invalid_access_code';
  end if;

  select not exists(select 1 from public.profiles) into first_user;

  insert into public.profiles (id, username, full_name, contact, role, title, department)
  values (
    new.id,
    new.raw_user_meta_data->>'username',
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'contact',
    case when first_user then 'admin' else 'member' end,
    new.raw_user_meta_data->>'title',
    coalesce(new.raw_user_meta_data->>'department', 'technical')
  );
  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- ============================================================================
-- MIGRATION — added later: a way for the signup form to check the access
-- code BEFORE attempting signup, with a clear answer either way.
--
-- Why this is needed: when the trigger's own check rejects a bad code,
-- Supabase's Auth API only ever returns a generic "Database error saving
-- new user" to the browser — it does not forward the specific reason. That
-- meant a wrong access code and an unrelated database problem looked
-- identical to the person signing up.
--
-- This function fixes that by letting the app ask "is this code right?"
-- as a normal, clean call — returning only true/false, never the actual
-- stored code — so a wrong code can be caught and explained clearly
-- before signup is ever attempted. The trigger's own check (above) still
-- does the real enforcement; this is purely for a better error message.
-- ============================================================================
create or replace function public.check_access_code(candidate text)
returns boolean as $$
  select exists (
    select 1 from public.app_settings
    where id = true and signup_access_code = candidate
  );
$$ language sql security definer stable set search_path = public;

grant execute on function public.check_access_code(text) to anon, authenticated;

-- ============================================================================
-- MIGRATION — added later: customer status + first/last name, commission
-- clearing (paid tracking), transport as a From -> To journey, and a
-- configurable commission rate.
-- ============================================================================

-- --- Customers: split full_name into first_name/last_name, add status ------
alter table public.customers add column if not exists first_name text;
alter table public.customers add column if not exists last_name text;
update public.customers set
  first_name = coalesce(first_name, nullif(split_part(full_name, ' ', 1), ''), 'Unknown'),
  last_name = coalesce(last_name, nullif(substring(full_name from position(' ' in full_name) + 1), ''), '-')
where first_name is null or last_name is null;
alter table public.customers alter column first_name set not null;
alter table public.customers alter column last_name set not null;
alter table public.customers drop column if exists full_name;

alter table public.customers add column if not exists status text not null default 'New'
  check (status in ('New', 'Contacted', 'Converted', 'Not Interested'));

-- Tracks when a customer's commission was paid out. NULL = still owed.
-- Never delete customer records to "clear" a commission -- that would
-- destroy the underlying business record. This column is the only thing
-- that changes when a commission is paid.
alter table public.customers add column if not exists commission_paid_at timestamptz;

-- --- Jobs: transport becomes a From -> To journey instead of a flat
-- round-trip figure. transport_amount now means "this one leg", not
-- "both ways combined".
alter table public.jobs add column if not exists transport_from text;
alter table public.jobs add column if not exists transport_to text;

-- --- A configurable commission rate, alongside the existing access code --
alter table public.app_settings add column if not exists commission_per_customer numeric not null default 500;

-- app_settings itself stays admin-only (it holds the access code), but
-- members need to know the commission rate too. This exposes just that one
-- number, the same safe pattern as check_access_code above.
create or replace function public.get_commission_rate()
returns numeric as $$
  select commission_per_customer from public.app_settings where id = true;
$$ language sql security definer stable set search_path = public;

grant execute on function public.get_commission_rate() to anon, authenticated;

-- ============================================================================
-- MIGRATION — added later: admin job assignment, and potential-customer
-- scheduling (a lead who wants service on a specific future date).
--
-- Note on profile self-editing: no schema change is needed for this — the
-- existing profiles_update_own and profiles_update_admin policies already
-- allow a member to update their own name/contact/username, and an admin
-- to update anyone's, at the database level. That gap was UI-only.
-- ============================================================================

-- --- Admin job assignment ---------------------------------------------------
-- Tracks which admin assigned a job, if any (NULL = the member self-filed it,
-- same as every job before this update).
alter table public.jobs add column if not exists assigned_by uuid references public.profiles(id);

-- The original insert policy required member_id to be your own id, which
-- correctly stopped a regular member from filing a job under someone else's
-- name, but also blocked an admin from assigning a job TO someone else.
-- This replaces it: members still can only insert for themselves, admins can
-- insert for anyone.
drop policy if exists "jobs_insert_self" on public.jobs;
drop policy if exists "jobs_insert_self_or_admin" on public.jobs;
create policy "jobs_insert_self_or_admin"
  on public.jobs for insert
  with check (member_id = auth.uid() or public.is_admin());

-- --- Potential-customer scheduling ------------------------------------------
-- The date a prospective customer wants service, if they gave one (e.g.
-- "wants installation next Monday"). When this is set, the app also creates
-- a linked, future-dated Pending job card automatically, so the follow-up
-- is never just a note that gets forgotten — it's a real tracked job.
alter table public.customers add column if not exists desired_date date;

-- Links an auto-created job back to the customer record it came from.
alter table public.jobs add column if not exists customer_id bigint references public.customers(id) on delete set null;

-- ============================================================================
-- MIGRATION — added later: tracks which team member originally raised or
-- reported an issue that an admin is now assigning to a technician. This is
-- separate from "Requested by" (the actual client's name) and from
-- assigned_by (which admin did the assigning) — this is "who on the team
-- heard about it first."
-- ============================================================================
alter table public.jobs add column if not exists raised_by uuid references public.profiles(id);

-- ============================================================================
-- MIGRATION — added later: customer status is no longer its own tracked
-- field (New/Contacted/Converted/Not Interested). It's now derived live from
-- whichever job is linked to the customer (Pending/In Progress/Completed —
-- the same statuses a job already has), or "Pending" if no job has been
-- created for them yet. Nothing to keep in sync manually, nothing to drift.
-- ============================================================================
alter table public.customers drop column if exists status;

-- ============================================================================
-- MIGRATION — added later: refining the assign-a-job workflow.
--
-- - raised_by: which team member reported/raised the issue an admin is
--   assigning, separate from who it's assigned TO and who filed it.
-- - Customers become visible to every signed-in member (not just whoever
--   recorded them), because filing a "New Installation" now needs to let
--   any member pick from customers ANYONE recorded — a technician
--   installing for a lead that sales found needs to see that lead.
--   Adding/editing/deleting a customer record is still restricted to
--   whoever recorded it (or an admin), same as before -- only SELECT
--   changes.
-- - customers_with_jobs(): a narrowly-scoped, safe way for the installation
--   picker to know which customers already have a job linked, without
--   needing to expose the full jobs table more broadly than it already is.
-- ============================================================================

alter table public.jobs add column if not exists raised_by uuid references public.profiles(id);

drop policy if exists "customers_select_own_or_admin" on public.customers;
drop policy if exists "customers_select_all_authenticated" on public.customers;
create policy "customers_select_all_authenticated"
  on public.customers for select
  using (auth.role() = 'authenticated');

create or replace function public.customers_with_jobs()
returns table(customer_id bigint) as $$
  select distinct j.customer_id from public.jobs j where j.customer_id is not null;
$$ language sql security definer stable set search_path = public;

grant execute on function public.customers_with_jobs() to authenticated;

-- ============================================================================
-- MIGRATION — added later: requested_by becomes optional.
--
-- Sales & Marketing members often file a job for a general field visit with
-- no specific client requester -- Technical still requires it, since their
-- work is normally tied to who asked for it (enforced in the app, not here).
-- The database just needs to stop rejecting an empty value outright.
-- ============================================================================
alter table public.jobs alter column requested_by drop not null;

-- ============================================================================
-- MIGRATION — added later: a job's transport can now cover multiple stops
-- (Office -> Site A -> Site B -> ...), not just one destination.
--
-- transport_to changes from a single value to an array. Existing jobs each
-- had exactly one destination, so this converts every existing value into a
-- one-element array -- no data is lost, every past job just becomes "a trip
-- with one stop", which is accurate.
-- ============================================================================
alter table public.jobs alter column transport_to type text[] using (
  case when transport_to is null then null else array[transport_to] end
);

-- ============================================================================
-- MIGRATION — added later: complaint handling.
--
-- A complaint is deliberately its own thing, not a job or a customer record
-- -- it has no technician dispatch, no transport, no visit date. Sales &
-- Marketing and Technical members can both raise one; Admin and Technical
-- can both see and work the shared queue. This is the first place in the
-- system where a regular member sees something beyond their own
-- records -- Technical needs the WHOLE team's complaints, not just ones
-- they personally raised, since resolving them is a shared responsibility.
--
-- Nothing is ever deleted when a complaint is resolved -- it just stops
-- appearing in the active queue everyone works from day to day, the same
-- way a completed job doesn't vanish, it just isn't "Pending" anymore. The
-- historical record stays intact for admin to review later if needed.
-- ============================================================================
create table public.complaints (
  id                    bigint generated always as identity primary key,
  complainant_name      text not null,
  location              text not null,
  contact               text not null,
  complaint_type        text not null,
  complaint_type_other  text,
  details               text not null,
  is_recurring          boolean not null default false,
  status                text not null default 'New' check (status in ('New', 'In Progress', 'Resolved')),
  resolution_notes      text,
  raised_by             uuid not null references public.profiles(id) on delete cascade,
  resolved_by           uuid references public.profiles(id),
  resolved_at           timestamptz,
  created_at            timestamptz not null default now()
);

create index complaints_status_idx on public.complaints(status);

alter table public.complaints enable row level security;

-- Anyone can raise a complaint under their own name (the UI restricts this
-- to Sales & Marketing and Technical, same "UI convention, not a hard DB
-- wall" approach already used elsewhere in this schema).
create policy "complaints_insert_self"
  on public.complaints for insert
  with check (raised_by = auth.uid());

-- Only admins and Technical department members can see the queue.
create policy "complaints_select_admin_or_technical"
  on public.complaints for select
  using (
    public.is_admin()
    or exists (select 1 from public.profiles where id = auth.uid() and department = 'technical')
  );

-- Same two groups can update status and add resolution notes as they work
-- a complaint toward resolution.
create policy "complaints_update_admin_or_technical"
  on public.complaints for update
  using (
    public.is_admin()
    or exists (select 1 from public.profiles where id = auth.uid() and department = 'technical')
  );

-- Deleting a complaint record entirely (as opposed to resolving it) is
-- admin-only, same as customers.
create policy "complaints_delete_admin"
  on public.complaints for delete
  using (public.is_admin());

-- Technical members viewing the complaints queue need to see who raised
-- each one, but can't see the full profiles table (RLS correctly blocks
-- that -- contact numbers and usernames aren't any member's business but
-- their own). This exposes only id + name + department, safe for any
-- signed-in member -- also reused for the co-technician picker below, so
-- a member filing a job can see which colleagues are Technical without
-- needing broader profile access.
create or replace function public.member_names()
returns table(id uuid, full_name text, department text) as $$
  select p.id, p.full_name, p.department from public.profiles p;
$$ language sql security definer stable set search_path = public;

grant execute on function public.member_names() to authenticated;

-- ============================================================================
-- MIGRATION — added later: a job's original raiser keeps visibility into it
-- even after it's reassigned to someone else.
--
-- Previously, once admin reassigned a job away from whoever it started
-- under (e.g. a Sales member's auto-created follow-up job, handed to a
-- technician), the original person lost all visibility -- RLS blocked
-- them from even seeing it, regardless of raised_by being set. This is
-- specifically what makes "the sales person sees it marked Complete
-- without doing anything" possible: they're reading the exact same row
-- the technician is updating, not a copy.
-- ============================================================================
drop policy if exists "jobs_select_own_or_admin" on public.jobs;
drop policy if exists "jobs_select_own_raised_or_admin" on public.jobs;
create policy "jobs_select_own_raised_or_admin"
  on public.jobs for select
  using (member_id = auth.uid() or raised_by = auth.uid() or public.is_admin());

-- ============================================================================
-- MIGRATION — added later: co-attending technicians, member email (for
-- notifications), and transport payment tracking.
--
-- co_technicians: in practice, one, two, or three technicians often attend
-- the same visit together, but each job card is still one row filed by one
-- person. Without this, if two techs each filed their own card for the
-- same visit, "Jobs by Type" would double-count a single job. This lets
-- the filer note who else was there, on the SAME row, so a co-attended
-- visit is still exactly one job, one count -- and everyone who actually
-- worked it gets fair credit in their own job-count, not just whoever
-- happened to file the paperwork.
--
-- profiles.email: needed so admin can notify a member by email when
-- assigning a job. auth.users has this, but it isn't queryable from the
-- client the way profiles is -- mirroring it here at signup makes it
-- available the same way everything else about a member already is.
-- ============================================================================
alter table public.jobs add column if not exists co_technicians uuid[];

alter table public.profiles add column if not exists email text;

-- Backfill existing members -- this only works because the SQL Editor runs
-- with full database privileges, including read access to auth.users. New
-- signups get this from the trigger update below, going forward.
update public.profiles set email = (select u.email from auth.users u where u.id = profiles.id) where email is null;

create or replace function public.handle_new_user()
returns trigger as $$
declare
  first_user boolean;
  required_code text;
begin
  select signup_access_code into required_code from public.app_settings where id = true;

  if new.raw_user_meta_data->>'access_code' is distinct from required_code then
    raise exception 'invalid_access_code';
  end if;

  select not exists(select 1 from public.profiles) into first_user;

  insert into public.profiles (id, username, full_name, contact, role, title, department, email)
  values (
    new.id,
    new.raw_user_meta_data->>'username',
    new.raw_user_meta_data->>'full_name',
    new.raw_user_meta_data->>'contact',
    case when first_user then 'admin' else 'member' end,
    new.raw_user_meta_data->>'title',
    coalesce(new.raw_user_meta_data->>'department', 'technical'),
    new.email
  );
  return new;
end;
$$ language plpgsql security definer set search_path = public;

-- Transport payments: tracks when a job's transport cost was actually paid
-- out to the member, same non-destructive pattern as commission -- nothing
-- is ever deleted, a job just stops showing as "unpaid" once marked.
alter table public.jobs add column if not exists transport_paid_at timestamptz;

-- member_names() gains a department column, for the co-technician picker.
-- Postgres won't let CREATE OR REPLACE change a function's return type, so
-- existing databases need it dropped first -- this is a no-op on a fresh
-- install where it doesn't exist yet.
drop function if exists public.member_names();
create or replace function public.member_names()
returns table(id uuid, full_name text, department text) as $$
  select p.id, p.full_name, p.department from public.profiles p;
$$ language sql security definer stable set search_path = public;

grant execute on function public.member_names() to authenticated;

-- ============================================================================
-- MIGRATION — added later: expense/purchase tracking with receipt uploads.
--
-- Anyone can submit a purchase or expense with a receipt photo. Admin
-- reviews and approves (or rejects) it, then separately marks it paid once
-- reimbursed -- the same "approve, then pay" two-step most real expense
-- workflows actually use, not one flag doing double duty.
--
-- This is the first feature in the app that stores an actual file, not
-- just data -- so it needs a Storage bucket alongside the usual table.
-- The bucket is private: receipts aren't public URLs, they're only
-- reachable via a signed link the app generates for someone who's
-- actually allowed to see that specific receipt.
-- ============================================================================
create table public.expenses (
  id                   bigint generated always as identity primary key,
  description          text not null,
  amount               numeric(10,2) not null,
  category             text not null,
  purchase_date        date,
  receipt_path         text,
  receipt_uploaded_at  timestamptz,
  status               text not null default 'Requested' check (status in ('Requested', 'Approved', 'Rejected', 'Purchased', 'Paid')),
  admin_notes          text,
  submitted_by         uuid not null references public.profiles(id) on delete cascade,
  reviewed_by          uuid references public.profiles(id),
  reviewed_at          timestamptz,
  paid_at              timestamptz,
  created_at           timestamptz not null default now()
);

create index expenses_status_idx on public.expenses(status);

alter table public.expenses enable row level security;

create policy "expenses_insert_self"
  on public.expenses for insert
  with check (submitted_by = auth.uid());

create policy "expenses_select_own_or_admin"
  on public.expenses for select
  using (submitted_by = auth.uid() or public.is_admin());

-- Approving, rejecting, and marking paid are all admin actions -- a member
-- submits and can see their own submission's status change, but can't
-- move it through the workflow themselves.
create policy "expenses_update_admin"
  on public.expenses for update
  using (public.is_admin());

-- A member can withdraw their own submission only before anyone's acted on
-- it -- once admin has reviewed it, deleting it would erase the record of
-- that decision, so only admin can remove it from that point on.
create policy "expenses_delete_own_pending_or_admin"
  on public.expenses for delete
  using ((submitted_by = auth.uid() and status = 'Submitted') or public.is_admin());

-- --- Storage bucket for receipt photos ---
insert into storage.buckets (id, name, public)
values ('receipts', 'receipts', false)
on conflict (id) do nothing;

-- Receipts are stored under a path starting with the uploader's own user
-- id (e.g. "{user_id}/167..._receipt.jpg"), which is what these policies
-- check against -- the same own-record-or-admin shape used everywhere
-- else, just expressed through a file path instead of a table column.
create policy "receipts_insert_own"
  on storage.objects for insert
  with check (bucket_id = 'receipts' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "receipts_select_own_or_admin"
  on storage.objects for select
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

create policy "receipts_delete_own_or_admin"
  on storage.objects for delete
  using (bucket_id = 'receipts' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ============================================================================
-- MIGRATION — added later: expenses become Team Lead + Director only.
--
-- Two new flags on top of the existing role system, not a replacement for
-- it -- a Team Lead is still a regular member, just one admin has marked
-- as trusted to make purchases. A Director is still an admin, just the
-- specific one the owner has designated to approve them. Both are
-- deliberately independent of role/department, since "who can approve
-- purchases" isn't the same question as "who is an admin".
--
-- Only one Director should exist at a time (setting a new one clears any
-- previous one) -- multiple admins can still see the queue for oversight,
-- but only the Director can actually approve, reject, or mark paid.
-- ============================================================================
alter table public.profiles add column if not exists is_team_lead boolean not null default false;
alter table public.profiles add column if not exists is_director boolean not null default false;

drop policy if exists "expenses_insert_self" on public.expenses;
create policy "expenses_insert_team_lead_or_admin"
  on public.expenses for insert
  with check (
    submitted_by = auth.uid()
    and (
      public.is_admin()
      or exists (select 1 from public.profiles where id = auth.uid() and is_team_lead = true)
    )
  );

-- Approving, rejecting, and marking paid are Director-only now -- not
-- just any admin. Viewing the queue (select) stays open to every admin,
-- so the rest of the admin team keeps visibility even though only one
-- person can act on it.
drop policy if exists "expenses_update_admin" on public.expenses;
create policy "expenses_update_director"
  on public.expenses for update
  using (exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_director = true));

-- ============================================================================
-- MIGRATION — added later: purchases become request-first, not
-- reimbursement-after-the-fact.
--
-- Previously a submission already had a receipt attached (buy first,
-- report after). Now the first submission is a REQUEST -- no receipt yet,
-- just what's needed and roughly how much. Only once the Director
-- approves does the person go buy it, then come back and attach the
-- receipt as proof. Paying out only happens after that proof exists, not
-- before -- the whole point of asking first is that money doesn't move
-- without approval, so nothing should be markable "Paid" before a receipt
-- backs it up.
--
-- Existing "Submitted" rows are treated as already having been requests,
-- and renamed to "Requested" so the status vocabulary stays consistent
-- going forward, rather than leaving old and new naming mixed together.
-- ============================================================================
alter table public.expenses alter column receipt_path drop not null;
alter table public.expenses alter column purchase_date drop not null;
alter table public.expenses add column if not exists receipt_uploaded_at timestamptz;

update public.expenses set status = 'Requested' where status = 'Submitted';

alter table public.expenses drop constraint if exists expenses_status_check;
alter table public.expenses add constraint expenses_status_check
  check (status in ('Requested', 'Approved', 'Rejected', 'Purchased', 'Paid'));
alter table public.expenses alter column status set default 'Requested';

-- A request can only be withdrawn by its own submitter while it's still
-- just a request -- once the Director has acted on it (approved or
-- rejected), that decision is a record worth keeping.
drop policy if exists "expenses_delete_own_pending_or_admin" on public.expenses;
create policy "expenses_delete_own_pending_or_admin"
  on public.expenses for delete
  using ((submitted_by = auth.uid() and status = 'Requested') or public.is_admin());

-- The one narrow thing a submitter can do themselves: once their own
-- request is Approved, move it to Purchased by attaching the receipt.
-- The USING clause only allows touching a row they own that's currently
-- Approved; the WITH CHECK clause only allows the result to be Purchased
-- -- so this exact transition is all it permits. They still can't approve
-- their own request, jump straight to Paid, or touch anyone else's row.
create policy "expenses_update_submitter_attach_receipt"
  on public.expenses for update
  using (submitted_by = auth.uid() and status = 'Approved')
  with check (submitted_by = auth.uid() and status = 'Purchased');

-- ============================================================================
-- MIGRATION — added later: employee statutory details, locking edited-once
-- records, and expenses gaining a Services type alongside Purchases.
--
-- Jobs: once transport for a job has been paid, or the job is both
-- Completed and its visit date is in the past, a member can no longer
-- edit it -- admin keeps override ability, since fixing a genuine mistake
-- should still be possible for the people responsible for the records.
--
-- Expenses: a Service (paying an outside person -- e.g. a cleaner who
-- isn't SNS staff) is a different shape of thing than a Purchase. It has
-- no receipt at all, so it skips the attach-receipt step entirely and
-- goes straight from Approved to Paid. Only admin can file one, since the
-- provider isn't a Team Lead making their own purchase.
-- ============================================================================
alter table public.profiles add column if not exists gender text;
alter table public.profiles add column if not exists date_of_birth date;
alter table public.profiles add column if not exists id_number text;
alter table public.profiles add column if not exists kra_pin text;
alter table public.profiles add column if not exists sha_number text;

drop policy if exists "jobs_update_own_or_admin" on public.jobs;
create policy "jobs_update_own_or_admin"
  on public.jobs for update
  using (
    public.is_admin()
    or (
      member_id = auth.uid()
      and transport_paid_at is null
      and not (status = 'Completed' and visit_date < current_date)
    )
  );

alter table public.expenses add column if not exists entry_type text not null default 'purchase' check (entry_type in ('purchase', 'service'));
alter table public.expenses add column if not exists provider_name text;
alter table public.expenses add column if not exists provider_contact text;

-- A Purchase can be filed by a Team Lead or any admin (unchanged). A
-- Service can only be filed by admin, since it's paying someone who
-- isn't SNS staff and has no Team Lead status to check.
drop policy if exists "expenses_insert_team_lead_or_admin" on public.expenses;
create policy "expenses_insert_team_lead_or_service_admin"
  on public.expenses for insert
  with check (
    submitted_by = auth.uid()
    and (
      (entry_type = 'purchase' and (public.is_admin() or exists (select 1 from public.profiles where id = auth.uid() and is_team_lead = true)))
      or (entry_type = 'service' and public.is_admin())
    )
  );

-- The submitter's one narrow allowed move is attaching a receipt
-- (Approved -> Purchased, from an earlier migration) -- this closes the
-- gap where that same update could also sneak in a changed amount. Admin
-- and the Director are untouched by this, since it only fires for the
-- row's own submitter acting as a non-admin.
create or replace function public.expenses_lock_amount_for_submitter()
returns trigger as $$
begin
  if old.submitted_by = auth.uid() and not public.is_admin() then
    if new.amount is distinct from old.amount then
      raise exception 'Amount cannot be changed when attaching a receipt.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists expenses_lock_amount_for_submitter_trigger on public.expenses;
create trigger expenses_lock_amount_for_submitter_trigger
  before update on public.expenses
  for each row execute function public.expenses_lock_amount_for_submitter();

-- ============================================================================
-- MIGRATION — added later: Stock/Inventory tracking, admin and Director only.
--
-- Mirrors the structure of the existing Swahili_Net_Solution_Stock_Tracker
-- spreadsheet: an Item Master feeding Stock In (purchases) and Stock Out
-- (usage) logs, with current stock levels computed from the two logs
-- rather than stored -- same "compute from the raw data" approach already
-- used for commission and transport totals elsewhere in this app, so
-- current stock can never drift out of sync with its own history.
--
-- Restricted to admin only -- Director doesn't need a separate carve-out
-- here the way expense approval does, since a Director is already an
-- admin; "admin and Director" both being able to see this is already
-- satisfied by a single admin-only restriction.
--
-- Seeded below with the real item catalog and stock history from the
-- existing spreadsheet, so current stock levels start accurate rather
-- than at zero -- not example data, this is the actual inventory.
-- ============================================================================
create table public.stock_items (
  id             bigint generated always as identity primary key,
  item_code      text not null unique,
  item_name      text not null,
  category       text,
  unit           text not null,
  reorder_level  numeric not null default 0,
  unit_cost      numeric(10,2) not null default 0,
  supplier       text,
  notes          text,
  created_at     timestamptz not null default now()
);

create table public.stock_in (
  id            bigint generated always as identity primary key,
  item_id       bigint not null references public.stock_items(id) on delete restrict,
  purchase_date date not null,
  quantity      numeric not null,
  unit_cost     numeric(10,2) not null,
  supplier      text,
  invoice_no    text,
  received_by   text,
  recorded_by   uuid not null references public.profiles(id),
  created_at    timestamptz not null default now()
);

create table public.stock_out (
  id            bigint generated always as identity primary key,
  item_id       bigint not null references public.stock_items(id) on delete restrict,
  issue_date    date not null,
  quantity      numeric not null,
  issued_to     text,
  purpose       text,
  reference_no  text,
  issued_by     text,
  recorded_by   uuid not null references public.profiles(id),
  created_at    timestamptz not null default now()
);

create index stock_in_item_idx on public.stock_in(item_id);
create index stock_out_item_idx on public.stock_out(item_id);

alter table public.stock_items enable row level security;
create policy "stock_items_admin_only" on public.stock_items for all using (public.is_admin()) with check (public.is_admin());

alter table public.stock_in enable row level security;
create policy "stock_in_admin_only" on public.stock_in for all using (public.is_admin()) with check (public.is_admin());

alter table public.stock_out enable row level security;
create policy "stock_out_admin_only" on public.stock_out for all using (public.is_admin()) with check (public.is_admin());

-- Seed data: the actual item catalog and stock history from
-- Swahili_Net_Solution_Stock_Tracker.xlsx, imported so current stock
-- levels reflect real history rather than starting at zero.
insert into public.stock_items (item_code, item_name, category, unit, reorder_level, unit_cost, supplier, notes) values
  ('ITM-001', 'Drop Cable 1KM', 'Networking', 'box', 1, 9500, 'Data Connect Technology', 'Outdoor installations | ISP rollout'),
  ('ITM-002', 'CAT 6 Indoor', 'Networking', 'roll', 1, 3700, 'Data Connect Technology', 'Indoor cabling'),
  ('ITM-003', 'POE 48V', 'Power & Adapters', 'pack', 5, 500, 'Data Connect Technology', 'Compatible with Mikrotik routers'),
  ('ITM-004', 'POE 24V', 'Power & Adapters', 'pcs', 5, 500, 'Data Connect Technology', 'Compatible with TP Link routers'),
  ('ITM-005', 'Adapter', 'Power & Adapters', 'pcs', 5, 500, 'Data Connect Technology', 'Universal use'),
  ('ITM-006', 'Router (ONU)', 'Networking', 'pcs', 3, 1500, 'Data Connect Technology', 'Client installations'),
  ('ITM-007', 'Cable Tester', 'Accessories', 'pcs', 1, 500, 'Data Connect Technology', 'Works with RJ45 cables'),
  ('ITM-008', 'Strap', 'Accessories', 'pack', 1, 2300, 'Data Connect Technology', 'Cable management | Site installations'),
  ('ITM-009', 'TP Link', 'Networking', 'pcs', 2, 1850, 'Data Connect Technology', 'General networking | Small office/home'),
  ('ITM-010', 'Tensioner PA 1500', 'Accessories', 'pcs', 5, 300, 'Data Connect Technology', 'Fiber cable tensioning | Outdoor projects'),
  ('ITM-011', 'Hose clamp', 'Accessories', 'pcs', 5, 300, 'Data Connect Technology', 'General fastening | Site installations'),
  ('ITM-012', 'XPON Router', 'Networking', 'pcs', 2, 1300, 'Data Connect Technology', 'Client installations'),
  ('ITM-013', 'Splitters 1x4', 'Splitters', 'pcs', 1, 200, 'Data Connect Technology', 'Fiber optic distribution | Small client setups'),
  ('ITM-014', 'Splitters 1x8', 'Splitters', 'pcs', 1, 300, 'Data Connect Technology', 'Fiber optic distribution | Medium client setups'),
  ('ITM-015', 'Splitters 1x16', 'Splitters', 'pcs', 1, 400, 'Data Connect Technology', 'Fiber optic distribution | Large client setups'),
  ('ITM-016', 'RJ 45', 'Connectors', 'pack', 1, 500, 'Data Connect Technology', 'Works with Cat6 cables'),
  ('ITM-017', 'Cable tie', 'Accessories', 'pack', 2, 200, 'Data Connect Technology', 'Cable management | Office & field use'),
  ('ITM-018', 'UPBS', 'Power & Adapters', 'pcs', 1, 250, 'Data Connect Technology', 'Compatible with routers | Backup power'),
  ('ITM-020', 'Dome Closure 48 core', 'Networking', 'pcs', 1, 3300, 'Data Connect Technology', 'Fiber optic splicing | Outdoor installations'),
  ('ITM-021', 'Ruijies 6202G', 'Networking', 'pcs', 1, 17500, 'Data Connect Technology', 'Gigabit router'),
  ('ITM-022', 'Ruijies 620D', 'Networking', 'pcs', 1, 14000, 'Data Connect Technology', 'Dual-band router'),
  ('ITM-023', 'ATBS', 'Power & Adapters', 'pcs', 1, 50, 'Data Connect Technology', 'Power backup systems | ISP setups'),
  ('ITM-024', 'Patch Cords (SC-SC)', 'Connectors', 'pcs', 1, 130, 'Data Connect Technology', 'Fiber optic systems | Client installations'),
  ('ITM-025', 'J hook small', 'Accessories', 'pcs', 5, 250, 'Data Connect Technology', 'Cable routing | Indoor installations'),
  ('ITM-026', 'Buckles', 'Accessories', 'pcs', 10, 15, 'Data Connect Technology', 'General fastening | Site installations');

-- (The opening stock movements were here. They need an admin account to exist, so they are in
-- job-card-restore-stock-history.sql, to run after the first admin has signed up.)

-- Employee numbers (SNS001, SNS002, ...). Nullable so sign-ups work before numbers are assigned.
alter table public.profiles add column if not exists employee_number text;
create unique index if not exists profiles_employee_number_key on public.profiles (employee_number) where employee_number is not null;

-- ============================================================================
-- Done. Next: Authentication -> Providers -> make sure Email is enabled,
-- and add your local + Netlify URLs under Authentication -> URL Configuration
-- -> Redirect URLs (needed for the "forgot password" link to work).
-- See README.md for the full walkthrough.
-- ============================================================================

-- ===== UPDATE 35 (devices, field visits, restore support) =====
-- 1. XPON router / ONU: record "new installation" or "replacement" -------------------------------
alter table public.stock_items add column if not exists is_device boolean not null default false;
update public.stock_items set is_device = true
  where item_name ilike '%onu%' or item_name ilike '%xpon%';

alter table public.stock_out add column if not exists install_type text;
alter table public.stock_out drop constraint if exists stock_out_install_type_check;
alter table public.stock_out add constraint stock_out_install_type_check
  check (install_type in ('new_installation', 'replacement'));
alter table public.stock_out add column if not exists customer_id bigint
  references public.customers(id) on delete set null;
alter table public.stock_out add column if not exists device_serial text;
create index if not exists stock_out_customer_idx on public.stock_out(customer_id);

create or replace function public.stock_out_device_rules()
returns trigger language plpgsql as $$
begin
  if new.install_type = 'replacement' and new.customer_id is null then
    raise exception 'A replacement must record the customer the device was replaced for.';
  end if;
  return new;
end $$;
drop trigger if exists trg_stock_out_device_rules on public.stock_out;
create trigger trg_stock_out_device_rules before insert on public.stock_out
  for each row execute function public.stock_out_device_rules();

-- 2. Field visits for the Sales & Marketing team ---------------------------------------------------
create or replace function public.is_sales_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and (role = 'admin' or department = 'sales'))
$$;

create table if not exists public.places (
  id          bigint generated always as identity primary key,
  name        text not null,
  area        text,
  category    text not null default 'other'
              check (category in ('estate', 'hotel', 'school', 'business', 'village', 'market', 'other')),
  notes       text,
  active      boolean not null default true,
  created_by  uuid not null references public.profiles(id),
  created_at  timestamptz not null default now()
);
create unique index if not exists places_name_area_key
  on public.places (lower(name), lower(coalesce(area, '')));

create table if not exists public.visits (
  id              bigint generated always as identity primary key,
  place_id        bigint not null references public.places(id) on delete cascade,
  visit_date      date not null,
  purpose         text not null check (purpose in ('marketing', 'site_survey', 'both')),
  outcome         text not null check (outcome in
                    ('interested', 'follow_up', 'no_one_available', 'not_interested', 'survey_done', 'converted', 'other')),
  leads           int not null default 0 check (leads >= 0),
  follow_up_date  date,
  notes           text,
  visited_by      uuid not null references public.profiles(id),
  created_at      timestamptz not null default now()
);
create index if not exists visits_place_idx on public.visits(place_id);
create index if not exists visits_by_idx on public.visits(visited_by);
create index if not exists visits_date_idx on public.visits(visit_date);

alter table public.places enable row level security;
alter table public.visits enable row level security;

drop policy if exists "places_select" on public.places;
create policy "places_select" on public.places for select using (public.is_sales_or_admin());
drop policy if exists "places_insert" on public.places;
create policy "places_insert" on public.places for insert
  with check (public.is_admin() or (public.is_sales_or_admin() and created_by = auth.uid()));
drop policy if exists "places_update" on public.places;
create policy "places_update" on public.places for update
  using (public.is_admin() or created_by = auth.uid())
  with check (public.is_admin() or created_by = auth.uid());
drop policy if exists "places_delete" on public.places;
create policy "places_delete" on public.places for delete using (public.is_admin());

drop policy if exists "visits_select" on public.visits;
create policy "visits_select" on public.visits for select using (public.is_sales_or_admin());
drop policy if exists "visits_insert" on public.visits;
create policy "visits_insert" on public.visits for insert
  with check (public.is_admin() or (public.is_sales_or_admin() and visited_by = auth.uid()));
drop policy if exists "visits_update" on public.visits;
create policy "visits_update" on public.visits for update
  using (public.is_admin() or visited_by = auth.uid())
  with check (public.is_admin() or visited_by = auth.uid());
drop policy if exists "visits_delete" on public.visits;
create policy "visits_delete" on public.visits for delete
  using (public.is_admin() or visited_by = auth.uid());

-- 3. Backup restore support ---------------------------------------------------------------------------
-- A restore is done by an admin on behalf of the staff who originally recorded each row.
drop policy if exists "customers_insert_admin" on public.customers;
create policy "customers_insert_admin" on public.customers for insert with check (public.is_admin());
drop policy if exists "complaints_insert_admin" on public.complaints;
create policy "complaints_insert_admin" on public.complaints for insert with check (public.is_admin());
drop policy if exists "expenses_insert_admin" on public.expenses;
create policy "expenses_insert_admin" on public.expenses for insert with check (public.is_admin());

-- After restored jobs are loaded (with their original JC- codes), move the counter past them
-- so the next new job does not collide with a restored one.
create or replace function public.bump_job_code_seq()
returns void language plpgsql security definer set search_path = public as $$
declare highest bigint;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select coalesce(max(regexp_replace(job_code, '\D', '', 'g')::bigint), 0)
    into highest from public.jobs where job_code ~ '^JC-[0-9]+$';
  perform setval('public.job_code_seq', greatest(highest, 1), highest >= 1);
end $$;
revoke all on function public.bump_job_code_seq() from public, anon;
grant execute on function public.bump_job_code_seq() to authenticated;

-- ===== UPDATE 36 (employee numbers) =====
-- Employee numbers (SNS001, SNS002, ...) ----------------------------------------------------------------
-- SNS001 = the Director, SNS002 = the admin who runs the assignment, everyone else gets a random
-- number from SNS003. Numbers are unique and only an admin can change one.
alter table public.profiles add column if not exists employee_number text;
create unique index if not exists profiles_employee_number_key
  on public.profiles (employee_number) where employee_number is not null;

create or replace function public.protect_employee_number()
returns trigger language plpgsql as $$
begin
  -- auth.uid() is null in the SQL editor, so numbers can always be corrected there
  if auth.uid() is not null and new.employee_number is distinct from old.employee_number and not public.is_admin() then
    raise exception 'Only an admin can change employee numbers';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_employee_number on public.profiles;
create trigger trg_protect_employee_number before update on public.profiles
  for each row execute function public.protect_employee_number();

create or replace function public.highest_employee_number()
returns int language sql stable as $$
  select coalesce(max(substring(employee_number from '^SNS([0-9]+)$')::int), 0) from public.profiles
$$;

-- Gives a number to every team member who has none. Numbers already given are never changed,
-- so it is safe to press again whenever someone new has joined. Returns how many were given.
create or replace function public.assign_employee_numbers()
returns int language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  n int;
  made int := 0;
  got int;
  r record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  perform pg_advisory_xact_lock(7036001);

  if not exists (select 1 from public.profiles where employee_number = 'SNS001') then
    update public.profiles set employee_number = 'SNS001'
      where id = (select id from public.profiles where is_director and employee_number is null limit 1);
    get diagnostics got = row_count; made := made + got;
  end if;

  if not exists (select 1 from public.profiles where employee_number = 'SNS002') then
    update public.profiles set employee_number = 'SNS002'
      where id = me and employee_number is null and not is_director;
    get diagnostics got = row_count; made := made + got;
  end if;

  n := greatest(public.highest_employee_number(), 2);
  for r in select id from public.profiles where employee_number is null order by random() loop
    n := n + 1;
    update public.profiles set employee_number = 'SNS' || lpad(n::text, 3, '0') where id = r.id;
    made := made + 1;
  end loop;
  return made;
end $$;
revoke all on function public.assign_employee_numbers() from public, anon;
grant execute on function public.assign_employee_numbers() to authenticated;

-- ===== UPDATE 38 (log a service) =====
-- Services have no purchase category, but the expenses table insists on one, so every "Log a service"
-- was refused. A service now gets the category "Service" automatically.
alter table public.expenses alter column category set default 'Service';

-- ===== UPDATE 39 (site survey GPS) =====
-- Site surveys record where they were done (the phone's GPS position).
alter table public.jobs add column if not exists gps_lat numeric(9,6);
alter table public.jobs add column if not exists gps_lng numeric(9,6);
alter table public.jobs add column if not exists gps_accuracy numeric(8,1);     -- metres
alter table public.jobs add column if not exists gps_recorded_at timestamptz;

-- Both coordinates or neither, and real ones (latitude -90..90, longitude -180..180).
alter table public.jobs drop constraint if exists jobs_gps_check;
alter table public.jobs add constraint jobs_gps_check check (
  (gps_lat is null) = (gps_lng is null)
  and (gps_lat is null or (gps_lat between -90 and 90 and gps_lng between -180 and 180))
);

-- A member cannot file a site survey without a location, even by bypassing the app. An admin handing a survey
-- to someone is not at the site, and the SQL editor (no signed-in user) is left alone so data can be corrected.
create or replace function public.require_site_survey_gps()
returns trigger language plpgsql as $$
begin
  if new.job_type = 'Site Survey' and (new.gps_lat is null or new.gps_lng is null)
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'A site survey needs a GPS location.';
  end if;
  return new;
end $$;
drop trigger if exists trg_require_site_survey_gps on public.jobs;
create trigger trg_require_site_survey_gps before insert on public.jobs
  for each row execute function public.require_site_survey_gps();

-- ============================================================================
-- UPDATE 40 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. Profile pictures           (avatars bucket + profiles.avatar_url)
--   2. Bank details               (own table, readable only by the owner and admins)
--   3. Leave                      (21 days a year from August, 3 a month, Director approves)
--   4. Retrieved routers          (routers taken back from customers, with the reason)
--   5. Customers                  (who recorded them; imports never earn commission)
--   6. Shared backup state        (one admin's backup clears every admin's reminder)
--   7. Hardening                  (members cannot make themselves Director / Team Lead)
-- ============================================================================

-- ---- 0. who is who ---------------------------------------------------------------------------
create or replace function public.is_director()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_director = true)
$$;

create or replace function public.is_technical_or_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and (role = 'admin' or department = 'technical'))
$$;

-- ---- 7. hardening: only an admin may change Director, Team Lead or department ------------------
create or replace function public.protect_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if new.is_director  is distinct from old.is_director  then raise exception 'Only an admin can change who the Director is'; end if;
    if new.is_team_lead is distinct from old.is_team_lead then raise exception 'Only an admin can change team lead status'; end if;
    if new.department   is distinct from old.department   then raise exception 'Only an admin can change a department'; end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_profile_privileges on public.profiles;
create trigger trg_protect_profile_privileges before update on public.profiles
  for each row execute function public.protect_profile_privileges();

-- ---- 1. profile pictures -------------------------------------------------------------------------
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles drop constraint if exists profiles_avatar_own_folder;
alter table public.profiles add constraint profiles_avatar_own_folder
  check (avatar_url is null or position('/storage/v1/object/public/avatars/' || id::text || '/' in avatar_url) > 0);

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('avatars', 'avatars', true, 512000, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 512000, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];
  end if;
end $$;

drop policy if exists "avatars_insert_own" on storage.objects;
create policy "avatars_insert_own" on storage.objects for insert
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars_update_own" on storage.objects;
create policy "avatars_update_own" on storage.objects for update
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars_select_all" on storage.objects;
create policy "avatars_select_all" on storage.objects for select
  using (bucket_id = 'avatars' and auth.role() = 'authenticated');
drop policy if exists "avatars_delete_own_or_admin" on storage.objects;
create policy "avatars_delete_own_or_admin" on storage.objects for delete
  using (bucket_id = 'avatars' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---- 2. bank details (kept apart from profiles so other members can never read them) ---------------
create table if not exists public.staff_bank_details (
  member_id       uuid primary key references public.profiles(id) on delete cascade,
  bank_name       text,
  branch          text,
  account_number  text,
  account_name    text,
  updated_at      timestamptz not null default now(),
  constraint bank_account_number_format check (account_number is null or account_number ~ '^[0-9A-Za-z -]{4,30}$')
);
alter table public.staff_bank_details enable row level security;
drop policy if exists "bank_select_own_or_admin" on public.staff_bank_details;
create policy "bank_select_own_or_admin" on public.staff_bank_details for select using (member_id = auth.uid() or public.is_admin());
drop policy if exists "bank_insert_own_or_admin" on public.staff_bank_details;
create policy "bank_insert_own_or_admin" on public.staff_bank_details for insert with check (member_id = auth.uid() or public.is_admin());
drop policy if exists "bank_update_own_or_admin" on public.staff_bank_details;
create policy "bank_update_own_or_admin" on public.staff_bank_details for update using (member_id = auth.uid() or public.is_admin());
drop policy if exists "bank_delete_admin" on public.staff_bank_details;
create policy "bank_delete_admin" on public.staff_bank_details for delete using (public.is_admin());
drop trigger if exists trg_bank_touch on public.staff_bank_details;
create trigger trg_bank_touch before update on public.staff_bank_details
  for each row execute function public.touch_updated_at();

-- ---- 6. shared backup state + leave policy live with the other settings ----------------------------
alter table public.app_settings add column if not exists last_backup_at timestamptz;
alter table public.app_settings add column if not exists last_backup_by uuid references public.profiles(id) on delete set null;
alter table public.app_settings add column if not exists annual_leave_days integer not null default 21 check (annual_leave_days between 1 and 365);
alter table public.app_settings add column if not exists max_leave_days_per_month integer not null default 3 check (max_leave_days_per_month between 1 and 31);
alter table public.app_settings add column if not exists leave_year_start_month integer not null default 8 check (leave_year_start_month between 1 and 12);
alter table public.app_settings add column if not exists leave_count_saturdays boolean not null default true;

create or replace function public.record_backup()
returns timestamptz language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  update public.app_settings set last_backup_at = now(), last_backup_by = auth.uid() where id = true;
  return now();
end $$;
revoke all on function public.record_backup() from public, anon;
grant execute on function public.record_backup() to authenticated;

-- an admin's screen updates the moment another admin backs up (RLS still limits it to admins)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings') then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;

create or replace function public.protect_leave_policy()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_director() and (
       new.annual_leave_days is distinct from old.annual_leave_days
    or new.max_leave_days_per_month is distinct from old.max_leave_days_per_month
    or new.leave_year_start_month is distinct from old.leave_year_start_month
    or new.leave_count_saturdays is distinct from old.leave_count_saturdays) then
    raise exception 'Only the Director can change the leave policy';
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_leave_policy on public.app_settings;
create trigger trg_protect_leave_policy before update on public.app_settings
  for each row execute function public.protect_leave_policy();

-- ---- 3. leave -----------------------------------------------------------------------------------------
create table if not exists public.non_working_days (
  id          bigint generated always as identity primary key,
  day         date not null unique,
  name        text not null,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.non_working_days enable row level security;
drop policy if exists "nwd_select" on public.non_working_days;
create policy "nwd_select" on public.non_working_days for select using (auth.role() = 'authenticated');
drop policy if exists "nwd_write_director" on public.non_working_days;
create policy "nwd_write_director" on public.non_working_days for all using (public.is_director()) with check (public.is_director());

create table if not exists public.leave_requests (
  id            bigint generated always as identity primary key,
  member_id     uuid not null references public.profiles(id) on delete cascade,
  start_date    date not null,
  end_date      date not null,
  days          integer not null default 1 check (days > 0),
  leave_year    integer not null default 0,
  reason        text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_at  timestamptz not null default now(),
  decided_by    uuid references public.profiles(id) on delete set null,
  decided_at    timestamptz,
  decision_note text,
  cancelled_by  uuid references public.profiles(id) on delete set null,
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles(id) on delete set null,
  constraint leave_dates_in_order check (end_date >= start_date)
);
create index if not exists leave_requests_member_idx on public.leave_requests (member_id, status);
create index if not exists leave_requests_dates_idx on public.leave_requests (start_date, end_date);

create table if not exists public.leave_adjustments (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles(id) on delete cascade,
  leave_year  integer not null,
  days        integer not null check (days <> 0),
  note        text,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists leave_adjustments_member_idx on public.leave_adjustments (member_id, leave_year);

alter table public.leave_requests enable row level security;
alter table public.leave_adjustments enable row level security;
drop policy if exists "leave_select_own_or_admin" on public.leave_requests;
create policy "leave_select_own_or_admin" on public.leave_requests for select using (member_id = auth.uid() or public.is_admin());
drop policy if exists "leave_insert_own_or_director" on public.leave_requests;
create policy "leave_insert_own_or_director" on public.leave_requests for insert
  with check (auth.uid() is not null and (member_id = auth.uid() or public.is_director()));
drop policy if exists "leave_update_own_or_director" on public.leave_requests;
create policy "leave_update_own_or_director" on public.leave_requests for update
  using (member_id = auth.uid() or public.is_director()) with check (member_id = auth.uid() or public.is_director());
drop policy if exists "leave_adj_select_own_or_admin" on public.leave_adjustments;
create policy "leave_adj_select_own_or_admin" on public.leave_adjustments for select using (member_id = auth.uid() or public.is_admin());
drop policy if exists "leave_adj_write_director" on public.leave_adjustments;
create policy "leave_adj_write_director" on public.leave_adjustments for all using (public.is_director()) with check (public.is_director());

create or replace function public.leave_policy()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('annual_days', annual_leave_days, 'max_per_month', max_leave_days_per_month,
                           'year_start_month', leave_year_start_month, 'count_saturdays', leave_count_saturdays)
  from public.app_settings where id = true
$$;
grant execute on function public.leave_policy() to authenticated;

-- the leave year is named after the year it STARTS in: 2026 = 1 Aug 2026 to 31 Jul 2027
create or replace function public.leave_year_of(d date)
returns integer language sql stable security definer set search_path = public as $$
  select case when extract(month from d)::int >= (select leave_year_start_month from public.app_settings where id = true)
              then extract(year from d)::int else extract(year from d)::int - 1 end
$$;

-- Sundays never count; Saturdays count unless the policy says otherwise; listed public holidays never count
create or replace function public.leave_is_working_day(d date)
returns boolean language sql stable security definer set search_path = public as $$
  select extract(dow from d) <> 0
     and (extract(dow from d) <> 6 or (select leave_count_saturdays from public.app_settings where id = true))
     and not exists (select 1 from public.non_working_days n where n.day = d)
$$;

create or replace function public.leave_working_days(p_start date, p_end date)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from generate_series(0, p_end - p_start) n where public.leave_is_working_day(p_start + n)
$$;

-- pending + approved leave days a person has inside one calendar month
create or replace function public.leave_days_in_month(p_member uuid, p_month date, p_exclude bigint default null)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int
  from public.leave_requests r, lateral generate_series(0, r.end_date - r.start_date) n
  where r.member_id = p_member and r.status in ('pending', 'approved') and (p_exclude is null or r.id <> p_exclude)
    and (r.start_date + n) >= date_trunc('month', p_month::timestamp)::date
    and (r.start_date + n) <  (date_trunc('month', p_month::timestamp) + interval '1 month')::date
    and public.leave_is_working_day(r.start_date + n)
$$;

-- The one place every leave rule lives. Returns the number of days, or refuses with a plain-words reason.
create or replace function public.leave_check(p_member uuid, p_start date, p_end date, p_exclude bigint default null)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  pol record; yr int; d int; used int; pend int; adj int; remaining int; m date; in_month int; new_in_month int;
begin
  select * into pol from public.app_settings where id = true;
  if p_start is null or p_end is null then raise exception 'Choose the first and the last day of the leave.'; end if;
  if p_end < p_start then raise exception 'The last day of leave cannot be before the first day.'; end if;
  if public.leave_year_of(p_start) <> public.leave_year_of(p_end) then
    raise exception 'A leave request cannot run past the end of the leave year. Please send two requests.';
  end if;
  d := public.leave_working_days(p_start, p_end);
  if d = 0 then raise exception 'These dates have no working days (Sundays and public holidays do not count).'; end if;
  if exists (select 1 from public.leave_requests r where r.member_id = p_member and r.status in ('pending', 'approved')
             and (p_exclude is null or r.id <> p_exclude) and r.start_date <= p_end and r.end_date >= p_start) then
    raise exception 'There is already leave, pending or approved, that overlaps these dates.';
  end if;
  yr := public.leave_year_of(p_start);
  select coalesce(sum(days), 0) into used from public.leave_requests where member_id = p_member and leave_year = yr and status = 'approved' and (p_exclude is null or id <> p_exclude);
  select coalesce(sum(days), 0) into pend from public.leave_requests where member_id = p_member and leave_year = yr and status = 'pending'  and (p_exclude is null or id <> p_exclude);
  select coalesce(sum(days), 0) into adj  from public.leave_adjustments where member_id = p_member and leave_year = yr;
  remaining := pol.annual_leave_days - used - pend - adj;
  if d > remaining then
    raise exception 'Not enough leave left: % day(s) available this leave year, % requested.', greatest(remaining, 0), d;
  end if;
  for m in select distinct date_trunc('month', (p_start + n)::timestamp)::date from generate_series(0, p_end - p_start) n loop
    select count(*)::int into new_in_month from generate_series(0, p_end - p_start) n
      where date_trunc('month', (p_start + n)::timestamp)::date = m and public.leave_is_working_day(p_start + n);
    if new_in_month = 0 then continue; end if;
    in_month := public.leave_days_in_month(p_member, m, p_exclude);
    if in_month + new_in_month > pol.max_leave_days_per_month then
      raise exception 'Leave is limited to % days a month. In % there are already % and this adds %.',
        pol.max_leave_days_per_month, to_char(m, 'FMMonth YYYY'), in_month, new_in_month;
    end if;
  end loop;
  return d;
end $$;

-- live check for the screen: never raises, always answers
create or replace function public.leave_preview(p_start date, p_end date, p_member uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare who uuid := coalesce(p_member, auth.uid()); d int;
begin
  if who is distinct from auth.uid() and not public.is_director() then
    return json_build_object('ok', false, 'message', 'Only the Director can check leave for someone else.', 'days', null);
  end if;
  begin
    d := public.leave_check(who, p_start, p_end, null);
  exception when others then
    return json_build_object('ok', false, 'message', sqlerrm,
      'days', case when p_start is null or p_end is null or p_end < p_start then null else public.leave_working_days(p_start, p_end) end);
  end;
  return json_build_object('ok', true, 'days', d, 'message', null);
end $$;
grant execute on function public.leave_preview(date, date, uuid) to authenticated;

create or replace function public.leave_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); is_dir boolean := public.is_director();
begin
  new.leave_year := public.leave_year_of(new.start_date);
  new.days := public.leave_working_days(new.start_date, new.end_date);      -- never trust the browser's count
  if me is not null then
    if new.member_id <> me and not is_dir then raise exception 'You can only apply for your own leave.'; end if;
    new.created_by := me;
    if is_dir then
      if new.member_id = me then new.status := 'approved'; end if;           -- the Director's own leave needs no one else
      if new.status in ('approved', 'rejected') then new.decided_by := me; new.decided_at := now(); end if;
    else
      new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.decision_note := null;
      new.cancelled_by := null; new.cancelled_at := null;
      if new.start_date < current_date then raise exception 'Leave cannot start in the past. Ask the Director to record it.'; end if;
    end if;
  end if;
  -- history recorded by the Director is not re-judged against today's rules
  if new.status in ('pending', 'approved') and not ((is_dir or me is null) and new.status = 'approved' and new.end_date < current_date) then
    perform public.leave_check(new.member_id, new.start_date, new.end_date, null);
  end if;
  return new;
end $$;
drop trigger if exists trg_leave_before_insert on public.leave_requests;
create trigger trg_leave_before_insert before insert on public.leave_requests
  for each row execute function public.leave_before_insert();

create or replace function public.leave_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); is_dir boolean := public.is_director();
begin
  if me is null then return new; end if;                                      -- the SQL editor can always correct things
  if new.member_id is distinct from old.member_id or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date or new.leave_year is distinct from old.leave_year
     or new.reason is distinct from old.reason or new.requested_at is distinct from old.requested_at
     or new.created_by is distinct from old.created_by then
    raise exception 'A leave request cannot be edited. Cancel it and send a new one.';
  end if;
  if new.status = old.status then
    if new.decision_note is distinct from old.decision_note or new.decided_by is distinct from old.decided_by
       or new.decided_at is distinct from old.decided_at or new.cancelled_by is distinct from old.cancelled_by then
      if not is_dir then raise exception 'Only the Director can change a decision.'; end if;
    end if;
    new.days := old.days;
    return new;
  end if;
  if old.status in ('rejected', 'cancelled') then raise exception 'This request is already closed.'; end if;
  if new.status = 'pending' then raise exception 'A decided request cannot go back to pending.'; end if;
  if new.status in ('approved', 'rejected') then
    if old.status <> 'pending' then raise exception 'Only a pending request can be approved or rejected.'; end if;
    if not is_dir then raise exception 'Only the Director can approve or reject leave.'; end if;
    new.decided_by := me; new.decided_at := now();
    if new.status = 'approved' then
      new.days := public.leave_working_days(new.start_date, new.end_date);    -- counted again with today's holidays
      perform public.leave_check(new.member_id, new.start_date, new.end_date, new.id);
    else
      new.days := old.days;
    end if;
  elsif new.status = 'cancelled' then
    if old.status = 'pending' then
      if not (old.member_id = me or is_dir) then raise exception 'You can only cancel your own request.'; end if;
    elsif old.status = 'approved' then
      if not (is_dir or (old.member_id = me and old.start_date > current_date)) then
        raise exception 'Approved leave that has already started can only be cancelled by the Director.';
      end if;
    end if;
    new.days := old.days; new.cancelled_by := me; new.cancelled_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_leave_before_update on public.leave_requests;
create trigger trg_leave_before_update before update on public.leave_requests
  for each row execute function public.leave_before_update();

-- one person's numbers for the current leave year (the member's own, or anyone's for an admin)
create or replace function public.leave_summary(p_member uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare who uuid := coalesce(p_member, auth.uid()); pol record; yr int; used int; adj int; pend int;
begin
  if who is distinct from auth.uid() and not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into pol from public.app_settings where id = true;
  yr := public.leave_year_of(current_date);
  select coalesce(sum(days), 0) into used from public.leave_requests where member_id = who and leave_year = yr and status = 'approved';
  select coalesce(sum(days), 0) into pend from public.leave_requests where member_id = who and leave_year = yr and status = 'pending';
  select coalesce(sum(days), 0) into adj  from public.leave_adjustments where member_id = who and leave_year = yr;
  return json_build_object('leave_year', yr, 'entitlement', pol.annual_leave_days, 'used_requests', used, 'adjustments', adj,
    'used', used + adj, 'pending', pend, 'remaining', pol.annual_leave_days - used - adj - pend,
    'month_cap', pol.max_leave_days_per_month, 'month_used', public.leave_days_in_month(who, current_date),
    'on_leave_today', exists (select 1 from public.leave_requests r where r.member_id = who and r.status = 'approved' and current_date between r.start_date and r.end_date));
end $$;
grant execute on function public.leave_summary(uuid) to authenticated;

create or replace function public.leave_overview()
returns table (member_id uuid, leave_year int, entitlement int, used_requests int, adjustments int, pending int, remaining int, month_used int, on_leave_today boolean)
language plpgsql stable security definer set search_path = public as $$
declare yr int := public.leave_year_of(current_date); ent int;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select annual_leave_days into ent from public.app_settings where id = true;
  return query
    select x.id, yr, ent, x.used, x.adj, x.pend, ent - x.used - x.adj - x.pend, public.leave_days_in_month(x.id, current_date), x.away
    from (select p.id,
            coalesce((select sum(r.days) from public.leave_requests r where r.member_id = p.id and r.leave_year = yr and r.status = 'approved'), 0)::int as used,
            coalesce((select sum(a.days) from public.leave_adjustments a where a.member_id = p.id and a.leave_year = yr), 0)::int as adj,
            coalesce((select sum(r.days) from public.leave_requests r where r.member_id = p.id and r.leave_year = yr and r.status = 'pending'), 0)::int as pend,
            exists (select 1 from public.leave_requests r where r.member_id = p.id and r.status = 'approved' and current_date between r.start_date and r.end_date) as away
          from public.profiles p) x;
end $$;
revoke all on function public.leave_overview() from public, anon;
grant execute on function public.leave_overview() to authenticated;

-- Days already used before the system existed (leave year starting August 2026). Applied only when the
-- name matches exactly one person; otherwise the Director sets it from Leave > Adjust days.
do $$
declare r record; n int; pid uuid;
begin
  for r in select * from (values ('gideon', 6), ('alex', 5)) as v(first_name, used) loop
    select count(*), (array_agg(id))[1] into n, pid from public.profiles
      where lower(full_name) like r.first_name || '%' or lower(username) like r.first_name || '%';
    if n = 1 then
      if not exists (select 1 from public.leave_adjustments where member_id = pid and leave_year = 2026 and note like 'Opening balance%') then
        insert into public.leave_adjustments (member_id, leave_year, days, note, created_by)
        values (pid, 2026, r.used, 'Opening balance: days already used before this system', null);
      end if;
    else
      raise notice 'Opening leave balance for "%" not applied (% people match). Set it from Leave > Adjust days.', r.first_name, n;
    end if;
  end loop;
end $$;

-- ---- 4. retrieved routers -----------------------------------------------------------------------------
create table if not exists public.retrieved_routers (
  id                 bigint generated always as identity primary key,
  retrieved_date     date not null default current_date,
  customer_id        bigint references public.customers(id) on delete set null,
  customer_name      text not null,
  customer_contact   text,
  location           text,
  router_model       text not null,
  serial_number      text,
  reason             text not null check (reason in ('customer_requested', 'failed_to_pay', 'other')),
  reason_notes       text,
  amount_owed        numeric(12, 2) check (amount_owed is null or amount_owed >= 0),
  condition          text not null default 'working' check (condition in ('working', 'faulty', 'damaged')),
  accessories        text,
  status             text not null default 'in_store' check (status in ('in_store', 'reissued', 'under_repair', 'written_off')),
  status_note        text,
  status_updated_at  timestamptz,
  status_updated_by  uuid references public.profiles(id) on delete set null,
  retrieved_by       uuid references public.profiles(id) on delete set null,
  recorded_by        uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  created_at         timestamptz not null default now(),
  constraint retrieved_other_needs_notes check (reason <> 'other' or coalesce(btrim(reason_notes), '') <> '')
);
create index if not exists retrieved_routers_customer_idx on public.retrieved_routers (customer_id);
create index if not exists retrieved_routers_serial_idx on public.retrieved_routers (lower(serial_number));
alter table public.retrieved_routers enable row level security;
drop policy if exists "rr_select" on public.retrieved_routers;
create policy "rr_select" on public.retrieved_routers for select
  using (public.is_admin() or recorded_by = auth.uid() or retrieved_by = auth.uid());
drop policy if exists "rr_insert" on public.retrieved_routers;
create policy "rr_insert" on public.retrieved_routers for insert
  with check (public.is_admin() or (public.is_technical_or_admin() and recorded_by = auth.uid()));
drop policy if exists "rr_update" on public.retrieved_routers;
create policy "rr_update" on public.retrieved_routers for update
  using (public.is_admin() or (recorded_by = auth.uid() and status = 'in_store'))
  with check (public.is_admin() or (recorded_by = auth.uid() and status = 'in_store'));
drop policy if exists "rr_delete" on public.retrieved_routers;
create policy "rr_delete" on public.retrieved_routers for delete using (public.is_admin());

create or replace function public.retrieved_routers_rules()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.status := 'in_store'; new.status_note := null; new.status_updated_at := null; new.status_updated_by := null;
      if new.retrieved_by is null then new.retrieved_by := auth.uid(); end if;
    else
      if new.status is distinct from old.status or new.status_note is distinct from old.status_note then
        raise exception 'Only an admin can change what happened to a router';
      end if;
      if new.recorded_by is distinct from old.recorded_by then raise exception 'Not allowed'; end if;
    end if;
  end if;
  if tg_op = 'UPDATE' and (new.status is distinct from old.status or new.status_note is distinct from old.status_note) then
    new.status_updated_at := now(); new.status_updated_by := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists trg_retrieved_routers_rules on public.retrieved_routers;
create trigger trg_retrieved_routers_rules before insert or update on public.retrieved_routers
  for each row execute function public.retrieved_routers_rules();

-- ---- 5. customers: who recorded them, and imports never earn commission ------------------------------
alter table public.customers add column if not exists commission_exempt boolean not null default false;
-- customers added by the customer-list import were stamped "commission settled" at the moment they were added
update public.customers set commission_exempt = true
  where not commission_exempt and commission_paid_at is not null
    and abs(extract(epoch from (commission_paid_at - created_at))) < 900;

create or replace function public.protect_customer_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.commission_exempt := false; new.commission_paid_at := null;
    else
      if new.recorded_by is distinct from old.recorded_by then raise exception 'Only an admin can change who recorded a customer'; end if;
      if new.commission_paid_at is distinct from old.commission_paid_at or new.commission_exempt is distinct from old.commission_exempt then
        raise exception 'Only an admin can change commission status';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_protect_customer_privileges on public.customers;
create trigger trg_protect_customer_privileges before insert or update on public.customers
  for each row execute function public.protect_customer_privileges();

create or replace function public.assign_customers_to_member(p_ids bigint[], p_member uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from public.profiles where id = p_member) then raise exception 'That team member does not exist'; end if;
  update public.customers set recorded_by = p_member where id = any (p_ids) and recorded_by is distinct from p_member;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.assign_customers_to_member(bigint[], uuid) from public, anon;
grant execute on function public.assign_customers_to_member(bigint[], uuid) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 41 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   A retrieved router adds to the stock list the moment it is recorded.
--   * recording one          -> a Stock In of 1 (marked "Retrieved from <customer>", cost KSh 0)
--   * correcting one         -> the Stock In follows (date, customer, which router)
--   * marking it Written off -> a Stock Out of 1 (and it comes back if you change your mind)
--   * deleting the record    -> its Stock In (and any write-off) is removed
--   Re-issuing a router to a new customer is still an ordinary Stock Out, so it shows in the ONU / Router log.
--   Technicians cannot read or write stock themselves; the database does this for them, and only for router items.
-- ============================================================================

alter table public.retrieved_routers add column if not exists stock_item_id bigint references public.stock_items(id) on delete set null;
-- plain links (no foreign key): the trigger below removes these rows itself, and a key would fight it
alter table public.retrieved_routers add column if not exists stock_in_id bigint;
alter table public.retrieved_routers add column if not exists writeoff_stock_out_id bigint;
create index if not exists retrieved_routers_item_idx on public.retrieved_routers (stock_item_id);

-- the router items a technician can choose from (they cannot read the stock list itself)
create or replace function public.device_items()
returns table (id bigint, item_name text) language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_technical_or_admin() then raise exception 'Not allowed'; end if;
  return query select i.id, i.item_name from public.stock_items i where i.is_device order by i.item_name;
end $$;
revoke all on function public.device_items() from public, anon;
grant execute on function public.device_items() to authenticated;

create or replace function public.retrieved_routers_stock_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare sid bigint; oid bigint; who text; label text;
begin
  if tg_op = 'DELETE' then
    if old.stock_in_id is not null then delete from public.stock_in where id = old.stock_in_id; end if;
    if old.writeoff_stock_out_id is not null then delete from public.stock_out where id = old.writeoff_stock_out_id; end if;
    return old;
  end if;

  -- nobody but the database decides which stock rows belong to a retrieved router
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then new.stock_in_id := null; new.writeoff_stock_out_id := null;
    else new.stock_in_id := old.stock_in_id; new.writeoff_stock_out_id := old.writeoff_stock_out_id; end if;
  end if;

  if new.stock_item_id is not null and not exists (select 1 from public.stock_items where id = new.stock_item_id and is_device) then
    raise exception 'That item is not a router in the stock list';
  end if;

  select full_name into who from public.profiles where id = coalesce(new.retrieved_by, new.recorded_by);
  label := 'Retrieved from ' || new.customer_name;

  -- 1. the Stock In
  if new.stock_item_id is not null then
    if new.stock_in_id is not null and exists (select 1 from public.stock_in where id = new.stock_in_id) then
      update public.stock_in set item_id = new.stock_item_id, purchase_date = new.retrieved_date, supplier = label, received_by = coalesce(who, '')
        where id = new.stock_in_id
          and (item_id, purchase_date, supplier, received_by) is distinct from (new.stock_item_id, new.retrieved_date, label, coalesce(who, ''));
    else
      insert into public.stock_in (item_id, purchase_date, quantity, unit_cost, supplier, invoice_no, received_by, recorded_by)
      values (new.stock_item_id, new.retrieved_date, 1, 0, label, 'RETRIEVED', coalesce(who, ''), new.recorded_by)
      returning id into sid;
      new.stock_in_id := sid;
    end if;
  elsif tg_op = 'UPDATE' and old.stock_in_id is not null then
    delete from public.stock_in where id = old.stock_in_id;
    new.stock_in_id := null;
  end if;

  -- 2. written off: the router leaves the store, and returns if the status is changed back
  if tg_op = 'UPDATE' then
    if new.status = 'written_off' and old.status is distinct from 'written_off' and new.stock_item_id is not null then
      insert into public.stock_out (item_id, issue_date, quantity, issued_to, purpose, reference_no, recorded_by)
      values (new.stock_item_id, current_date, 1, 'Written off',
              'Retrieved router written off' || coalesce(': ' || nullif(btrim(new.status_note), ''), ''), 'RETRIEVED-' || new.id, coalesce(auth.uid(), new.recorded_by))
      returning id into oid;
      new.writeoff_stock_out_id := oid;
    elsif new.status is distinct from 'written_off' and old.status = 'written_off' and old.writeoff_stock_out_id is not null then
      delete from public.stock_out where id = old.writeoff_stock_out_id;
      new.writeoff_stock_out_id := null;
    end if;
  end if;
  return new;
end $$;

-- named so it runs after the existing rules trigger (alphabetical order)
drop trigger if exists trg_retrieved_routers_stock on public.retrieved_routers;
create trigger trg_retrieved_routers_stock before insert or update on public.retrieved_routers
  for each row execute function public.retrieved_routers_stock_sync();
drop trigger if exists trg_retrieved_routers_stock_del on public.retrieved_routers;
create trigger trg_retrieved_routers_stock_del after delete on public.retrieved_routers
  for each row execute function public.retrieved_routers_stock_sync();

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 43 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Only the Director can mark commission as paid.
--   Every other admin job still works for any admin: importing customers, handing customers to a staff
--   member, editing a customer. Only CHANGING the "paid" date of an existing customer needs the Director.
-- ============================================================================
create or replace function public.protect_customer_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if not public.is_admin() then
      if tg_op = 'INSERT' then
        new.commission_exempt := false; new.commission_paid_at := null;
      else
        if new.recorded_by is distinct from old.recorded_by then raise exception 'Only an admin can change who recorded a customer'; end if;
        if new.commission_paid_at is distinct from old.commission_paid_at or new.commission_exempt is distinct from old.commission_exempt then
          raise exception 'Only an admin can change commission status';
        end if;
      end if;
    elsif tg_op = 'UPDATE' and new.commission_paid_at is distinct from old.commission_paid_at and not public.is_director() then
      raise exception 'Only the Director can mark commission as paid';
    end if;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 44 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. Saturdays no longer count as leave days (Sundays never did).
--   2. A contract agreement in every staff profile. Everyone sees their own; admins see all;
--      ONLY THE DIRECTOR can create or change one.
--   3. Annual leave is only for staff on a 1-year contract. Staff on a short-term contract (or with no contract
--      on file) have no leave days. Their leave RECORDS are kept, so the balance is exactly as it was the day the
--      Director changes the contract to a 1-year term: the days come back, nothing is reset.
--   4. The current contracts are entered below by employee number (only where that number exists).
-- ============================================================================

-- ---- 1. Saturdays ----------------------------------------------------------------------------------------
alter table public.app_settings alter column leave_count_saturdays set default false;

do $$
begin
  if to_regclass('public.staff_contracts') is null then            -- first run only, so a later choice by the Director is never undone
    update public.app_settings set leave_count_saturdays = false where id = true;
    -- requests still waiting were counted with their Saturdays: count them again
    update public.leave_requests set days = public.leave_working_days(start_date, end_date)
      where status = 'pending' and public.leave_working_days(start_date, end_date) > 0 and days <> public.leave_working_days(start_date, end_date);
    update public.leave_requests set status = 'cancelled', cancelled_at = now(),
        decision_note = 'Cancelled: Saturdays no longer count as leave days, so no leave days were left in this request'
      where status = 'pending' and public.leave_working_days(start_date, end_date) = 0;
  end if;
end $$;

-- ---- 2. contracts -----------------------------------------------------------------------------------------
create table if not exists public.staff_contracts (
  id                    bigint generated always as identity primary key,
  member_id             uuid not null unique references public.profiles(id) on delete cascade,
  contract_type         text not null check (contract_type in ('annual', 'short_term')),
  start_date            date not null,
  term_months           integer not null check (term_months between 1 and 60),
  renews_on_completion  boolean not null default false,
  notes                 text,
  updated_by            uuid references public.profiles(id) on delete set null,
  updated_at            timestamptz not null default now()
);
create table if not exists public.staff_contract_history (
  id                    bigint generated always as identity primary key,
  member_id             uuid not null references public.profiles(id) on delete cascade,
  changed_at            timestamptz not null default now(),
  changed_by            uuid references public.profiles(id) on delete set null,
  action                text not null check (action in ('set', 'changed')),
  previous_type         text,
  contract_type         text not null,
  start_date            date not null,
  term_months           integer not null,
  renews_on_completion  boolean not null,
  notes                 text
);
create index if not exists staff_contract_history_member_idx on public.staff_contract_history (member_id, changed_at desc);
alter table public.staff_contracts enable row level security;
alter table public.staff_contract_history enable row level security;
drop policy if exists "contracts_select_own_or_admin" on public.staff_contracts;
create policy "contracts_select_own_or_admin" on public.staff_contracts for select using (member_id = auth.uid() or public.is_admin());
drop policy if exists "contracts_write_director" on public.staff_contracts;
create policy "contracts_write_director" on public.staff_contracts for all using (public.is_director()) with check (public.is_director());
drop policy if exists "contract_history_select_own_or_admin" on public.staff_contract_history;
create policy "contract_history_select_own_or_admin" on public.staff_contract_history for select using (member_id = auth.uid() or public.is_admin());

create or replace function public.staff_contracts_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  return new;
end $$;
drop trigger if exists trg_staff_contracts_stamp on public.staff_contracts;
create trigger trg_staff_contracts_stamp before insert or update on public.staff_contracts
  for each row execute function public.staff_contracts_stamp();

-- every change is written down: who, when, from what to what
create or replace function public.staff_contracts_audit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.staff_contract_history (member_id, changed_by, action, contract_type, start_date, term_months, renews_on_completion, notes)
    values (new.member_id, auth.uid(), 'set', new.contract_type, new.start_date, new.term_months, new.renews_on_completion, new.notes);
  elsif (new.contract_type, new.start_date, new.term_months, new.renews_on_completion, coalesce(new.notes, ''))
        is distinct from (old.contract_type, old.start_date, old.term_months, old.renews_on_completion, coalesce(old.notes, '')) then
    insert into public.staff_contract_history (member_id, changed_by, action, previous_type, contract_type, start_date, term_months, renews_on_completion, notes)
    values (new.member_id, auth.uid(), 'changed', old.contract_type, new.contract_type, new.start_date, new.term_months, new.renews_on_completion, new.notes);
  end if;
  return null;
end $$;
drop trigger if exists trg_staff_contracts_audit on public.staff_contracts;
create trigger trg_staff_contracts_audit after insert or update on public.staff_contracts
  for each row execute function public.staff_contracts_audit();

-- ---- 3. annual leave belongs to 1-year contracts ---------------------------------------------------------
create or replace function public.leave_eligible(p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_contracts where member_id = p_member and contract_type = 'annual')
$$;
grant execute on function public.leave_eligible(uuid) to authenticated;

create or replace function public.leave_check(p_member uuid, p_start date, p_end date, p_exclude bigint default null)
returns integer language plpgsql stable security definer set search_path = public as $$
declare
  pol record; yr int; d int; used int; pend int; adj int; remaining int; m date; in_month int; new_in_month int;
begin
  select * into pol from public.app_settings where id = true;
  if not public.leave_eligible(p_member) then
    if exists (select 1 from public.staff_contracts where member_id = p_member) then
      raise exception 'Annual leave is for staff on a 1-year contract. A short-term contract has no leave days; they are added when the Director changes the contract to a 1-year term.';
    else
      raise exception 'No contract is on file yet, so there is no annual leave. Ask the Director to enter the contract.';
    end if;
  end if;
  if p_start is null or p_end is null then raise exception 'Choose the first and the last day of the leave.'; end if;
  if p_end < p_start then raise exception 'The last day of leave cannot be before the first day.'; end if;
  if public.leave_year_of(p_start) <> public.leave_year_of(p_end) then
    raise exception 'A leave request cannot run past the end of the leave year. Please send two requests.';
  end if;
  d := public.leave_working_days(p_start, p_end);
  if d = 0 then raise exception 'These dates have no working days (Sundays and public holidays do not count).'; end if;
  if exists (select 1 from public.leave_requests r where r.member_id = p_member and r.status in ('pending', 'approved')
             and (p_exclude is null or r.id <> p_exclude) and r.start_date <= p_end and r.end_date >= p_start) then
    raise exception 'There is already leave, pending or approved, that overlaps these dates.';
  end if;
  yr := public.leave_year_of(p_start);
  select coalesce(sum(days), 0) into used from public.leave_requests where member_id = p_member and leave_year = yr and status = 'approved' and (p_exclude is null or id <> p_exclude);
  select coalesce(sum(days), 0) into pend from public.leave_requests where member_id = p_member and leave_year = yr and status = 'pending'  and (p_exclude is null or id <> p_exclude);
  select coalesce(sum(days), 0) into adj  from public.leave_adjustments where member_id = p_member and leave_year = yr;
  remaining := pol.annual_leave_days - used - pend - adj;
  if d > remaining then
    raise exception 'Not enough leave left: % day(s) available this leave year, % requested.', greatest(remaining, 0), d;
  end if;
  for m in select distinct date_trunc('month', (p_start + n)::timestamp)::date from generate_series(0, p_end - p_start) n loop
    select count(*)::int into new_in_month from generate_series(0, p_end - p_start) n
      where date_trunc('month', (p_start + n)::timestamp)::date = m and public.leave_is_working_day(p_start + n);
    if new_in_month = 0 then continue; end if;
    in_month := public.leave_days_in_month(p_member, m, p_exclude);
    if in_month + new_in_month > pol.max_leave_days_per_month then
      raise exception 'Leave is limited to % days a month. In % there are already % and this adds %.',
        pol.max_leave_days_per_month, to_char(m, 'FMMonth YYYY'), in_month, new_in_month;
    end if;
  end loop;
  return d;
end $$;

create or replace function public.leave_summary(p_member uuid default null)
returns json language plpgsql stable security definer set search_path = public as $$
declare who uuid := coalesce(p_member, auth.uid()); pol record; yr int; used int; adj int; pend int; ok boolean; ent int;
begin
  if who is distinct from auth.uid() and not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into pol from public.app_settings where id = true;
  yr := public.leave_year_of(current_date);
  ok := public.leave_eligible(who); ent := case when ok then pol.annual_leave_days else 0 end;
  select coalesce(sum(days), 0) into used from public.leave_requests where member_id = who and leave_year = yr and status = 'approved';
  select coalesce(sum(days), 0) into pend from public.leave_requests where member_id = who and leave_year = yr and status = 'pending';
  select coalesce(sum(days), 0) into adj  from public.leave_adjustments where member_id = who and leave_year = yr;
  return json_build_object('leave_year', yr, 'eligible', ok, 'entitlement', ent, 'used_requests', used, 'adjustments', adj,
    'used', used + adj, 'pending', pend, 'remaining', case when ok then ent - used - adj - pend else 0 end,
    'month_cap', pol.max_leave_days_per_month, 'month_used', public.leave_days_in_month(who, current_date),
    'on_leave_today', exists (select 1 from public.leave_requests r where r.member_id = who and r.status = 'approved' and current_date between r.start_date and r.end_date));
end $$;
grant execute on function public.leave_summary(uuid) to authenticated;

drop function if exists public.leave_overview();
create function public.leave_overview()
returns table (member_id uuid, leave_year int, entitlement int, used_requests int, adjustments int, pending int, remaining int, month_used int, on_leave_today boolean, eligible boolean)
language plpgsql stable security definer set search_path = public as $$
declare yr int := public.leave_year_of(current_date); ent int;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select annual_leave_days into ent from public.app_settings where id = true;
  return query
    select x.id, yr, case when x.ok then ent else 0 end, x.used, x.adj, x.pend, case when x.ok then ent - x.used - x.adj - x.pend else 0 end,
           public.leave_days_in_month(x.id, current_date), x.away, x.ok
    from (select p.id, public.leave_eligible(p.id) as ok,
            coalesce((select sum(r.days) from public.leave_requests r where r.member_id = p.id and r.leave_year = yr and r.status = 'approved'), 0)::int as used,
            coalesce((select sum(a.days) from public.leave_adjustments a where a.member_id = p.id and a.leave_year = yr), 0)::int as adj,
            coalesce((select sum(r.days) from public.leave_requests r where r.member_id = p.id and r.leave_year = yr and r.status = 'pending'), 0)::int as pend,
            exists (select 1 from public.leave_requests r where r.member_id = p.id and r.status = 'approved' and current_date between r.start_date and r.end_date) as away
          from public.profiles p) x;
end $$;
revoke all on function public.leave_overview() from public, anon;
grant execute on function public.leave_overview() to authenticated;

-- ---- 4. the current contracts, by employee number (an existing contract is never overwritten) ------------
do $$
declare r record; pid uuid;
begin
  for r in select * from (values
      ('SNS003', 'annual',     '2026-08-01'::date, 12, false), ('SNS004', 'annual', '2026-08-01', 12, false),
      ('SNS005', 'annual',     '2026-08-01',       12, false), ('SNS008', 'annual', '2026-08-01', 12, false),
      ('SNS002', 'annual',     '2026-11-01',       12, false),
      ('SNS006', 'short_term', '2026-07-01',        3, true),  ('SNS010', 'short_term', '2026-07-01', 3, true),
      ('SNS007', 'short_term', '2026-08-04',        3, true)
    ) as v(num, ctype, started, months, renews) loop
    select id into pid from public.profiles where upper(employee_number) = r.num;
    if pid is null then
      raise notice 'No staff member has employee number %, so that contract was not entered. The Director can enter it from the Staff page.', r.num;
    else
      insert into public.staff_contracts (member_id, contract_type, start_date, term_months, renews_on_completion, notes)
      values (pid, r.ctype, r.started, r.months, r.renews, 'Entered from the contract list')
      on conflict (member_id) do nothing;
    end if;
  end loop;
end $$;

-- leave that is still waiting for someone on a short-term contract can never be approved: close it with the reason
-- (people with no contract on file are left alone; the Director can enter their contract and then decide)
update public.leave_requests r set status = 'cancelled', cancelled_at = now(),
    decision_note = 'Cancelled: annual leave is for staff on a 1-year contract'
  where r.status = 'pending' and exists (select 1 from public.staff_contracts c where c.member_id = r.member_id and c.contract_type = 'short_term');

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 45 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Who recorded a customer is now fixed once the customer is recorded. Nobody can change it through the app,
--   admins and the Director included, and the "assign customers to a staff member" function is removed.
--   (Customers can still be recorded or restored with any recorder, and a genuine mistake can still be corrected
--   in the Supabase SQL editor.)
--   Everything else about customers is unchanged, including: only the Director marks commission as paid.
-- ============================================================================
drop function if exists public.assign_customers_to_member(bigint[], uuid);

create or replace function public.protect_customer_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if tg_op = 'UPDATE' and new.recorded_by is distinct from old.recorded_by then
      raise exception 'Who recorded a customer cannot be changed';
    end if;
    if not public.is_admin() then
      if tg_op = 'INSERT' then
        new.commission_exempt := false; new.commission_paid_at := null;
      elsif new.commission_paid_at is distinct from old.commission_paid_at or new.commission_exempt is distinct from old.commission_exempt then
        raise exception 'Only an admin can change commission status';
      end if;
    elsif tg_op = 'UPDATE' and new.commission_paid_at is distinct from old.commission_paid_at and not public.is_director() then
      raise exception 'Only the Director can mark commission as paid';
    end if;
  end if;
  return new;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 46 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Retrieved routers and the stock list
--   * A retrieved router counts in the current stock ONLY while it is in working condition and in the store.
--     Faulty and damaged routers never count. Neither does a router that is under repair, re-issued or written off.
--   * Changing a router from working to faulty or damaged takes it off the stock list; marking a repaired one
--     as working puts it back. The database does this by itself, whoever makes the change.
--   * A retrieved working router can be used again in a new installation (or a replacement):
--     issue_retrieved_router() records the Stock Out and marks the router Re-issued in one step,
--     and undo_router_reissue() reverses it if it was a mistake.
--   * Records made under updates 41 to 45 are put right: faulty, damaged and under-repair routers that were
--     counted are taken off the stock list. Working routers that were never linked to a stock item are NOT
--     guessed at here; the Retrieved Routers tab lists them so you can link each one yourself.
-- ============================================================================

-- the Stock Out that took a re-issued router out of the store (a plain link: the code below keeps it in step)
alter table public.retrieved_routers add column if not exists reissue_stock_out_id bigint;

create or replace function public.retrieved_routers_stock_sync()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  sid bigint; oid bigint; who text; label text; newdate date;
  has_in boolean; has_wo boolean; has_re boolean; counts boolean;
begin
  if tg_op = 'DELETE' then
    -- a re-issued router has left the store: its Stock In and Stock Out are history, so they stay
    if old.status is distinct from 'reissued' then
      if old.stock_in_id is not null then delete from public.stock_in where id = old.stock_in_id; end if;
      if old.writeoff_stock_out_id is not null then delete from public.stock_out where id = old.writeoff_stock_out_id; end if;
    end if;
    return old;
  end if;

  -- nobody but the database decides which stock rows belong to a retrieved router
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.stock_in_id := null; new.writeoff_stock_out_id := null; new.reissue_stock_out_id := null;
    else
      new.stock_in_id := old.stock_in_id; new.writeoff_stock_out_id := old.writeoff_stock_out_id; new.reissue_stock_out_id := old.reissue_stock_out_id;
    end if;
  end if;

  if new.stock_item_id is not null and (tg_op = 'INSERT' or new.stock_item_id is distinct from old.stock_item_id)
     and not exists (select 1 from public.stock_items where id = new.stock_item_id and is_device) then
    raise exception 'That item is not a router in the stock list';
  end if;

  -- a router that was handed to a customer from the stock list is not un-issued by editing the record
  if tg_op = 'UPDATE' and old.status = 'reissued' and new.status is distinct from 'reissued'
     and old.reissue_stock_out_id is not null and exists (select 1 from public.stock_out where id = old.reissue_stock_out_id) then
    raise exception 'This router was issued to a customer from the stock list. Use "Undo re-issue" instead.';
  end if;

  select full_name into who from public.profiles where id = coalesce(new.retrieved_by, new.recorded_by);
  label := 'Retrieved from ' || new.customer_name;

  has_in := new.stock_in_id is not null and exists (select 1 from public.stock_in where id = new.stock_in_id);
  has_wo := new.writeoff_stock_out_id is not null and exists (select 1 from public.stock_out where id = new.writeoff_stock_out_id);
  has_re := new.reissue_stock_out_id is not null and exists (select 1 from public.stock_out where id = new.reissue_stock_out_id);

  -- THE RULE: it counts in the stock list only when it is linked to a stock item, in working condition, and in the store
  counts := new.stock_item_id is not null and new.condition = 'working' and new.status = 'in_store';

  if counts then
    if has_wo then delete from public.stock_out where id = new.writeoff_stock_out_id; end if;   -- back in the store: the write-off is undone
    new.writeoff_stock_out_id := null;
    if has_in then
      newdate := case when tg_op = 'UPDATE' and new.retrieved_date is distinct from old.retrieved_date then new.retrieved_date end;
      update public.stock_in set item_id = new.stock_item_id, supplier = label, received_by = coalesce(who, ''), purchase_date = coalesce(newdate, purchase_date)
        where id = new.stock_in_id
          and (item_id, supplier, received_by, purchase_date) is distinct from (new.stock_item_id, label, coalesce(who, ''), coalesce(newdate, purchase_date));
    else
      -- a router made working again (repaired) joins the stock on that day; a plain correction keeps the retrieval date
      newdate := case when tg_op = 'UPDATE' and (old.condition is distinct from new.condition or old.status is distinct from new.status) then current_date else new.retrieved_date end;
      insert into public.stock_in (item_id, purchase_date, quantity, unit_cost, supplier, invoice_no, received_by, recorded_by)
      values (new.stock_item_id, newdate, 1, 0, label, 'RETRIEVED', coalesce(who, ''), new.recorded_by)
      returning id into sid;
      new.stock_in_id := sid;
    end if;

  elsif new.status = 'written_off' then
    -- thrown away: a counted router leaves the stock list through a write-off (its Stock In stays as history)
    if has_in and not has_wo and tg_op = 'UPDATE' and old.status is distinct from 'written_off' and new.stock_item_id is not null then
      insert into public.stock_out (item_id, issue_date, quantity, issued_to, purpose, reference_no, recorded_by)
      values (new.stock_item_id, current_date, 1, 'Written off',
              'Retrieved router written off' || coalesce(': ' || nullif(btrim(new.status_note), ''), ''), 'RETRIEVED-' || new.id, coalesce(auth.uid(), new.recorded_by))
      returning id into oid;
      new.writeoff_stock_out_id := oid;
    end if;

  elsif new.status = 'reissued' then
    -- given out again. issue_retrieved_router() records the Stock Out itself; a status set by hand gets one here
    if has_in and not has_re and tg_op = 'UPDATE' and old.status is distinct from 'reissued' and new.stock_item_id is not null then
      insert into public.stock_out (item_id, issue_date, quantity, issued_to, purpose, reference_no, recorded_by)
      values (new.stock_item_id, current_date, 1, 'Re-issued',
              'Retrieved router re-issued' || coalesce(': ' || nullif(btrim(new.status_note), ''), ''), 'RETRIEVED-' || new.id, coalesce(auth.uid(), new.recorded_by))
      returning id into oid;
      new.reissue_stock_out_id := oid;
    end if;

  else
    -- in the store but not usable (faulty, damaged, under repair), or not linked to a stock item: it does not count
    if has_wo then delete from public.stock_out where id = new.writeoff_stock_out_id; end if;
    new.writeoff_stock_out_id := null;
    if has_in then delete from public.stock_in where id = new.stock_in_id; end if;
    new.stock_in_id := null;
  end if;
  return new;
end $$;

-- deleting a router that was issued to a customer would leave that issue without its Stock In: undo the re-issue first
create or replace function public.retrieved_routers_guard_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'reissued' and old.reissue_stock_out_id is not null
     and exists (select 1 from public.stock_out where id = old.reissue_stock_out_id) then
    raise exception 'This router was issued to a customer from the stock list. Use "Undo re-issue" first, then delete the record.';
  end if;
  return old;
end $$;

drop trigger if exists trg_retrieved_routers_stock on public.retrieved_routers;
create trigger trg_retrieved_routers_stock before insert or update on public.retrieved_routers
  for each row execute function public.retrieved_routers_stock_sync();
drop trigger if exists trg_retrieved_routers_stock_del on public.retrieved_routers;
create trigger trg_retrieved_routers_stock_del after delete on public.retrieved_routers
  for each row execute function public.retrieved_routers_stock_sync();
drop trigger if exists trg_retrieved_routers_guard_del on public.retrieved_routers;
create trigger trg_retrieved_routers_guard_del before delete on public.retrieved_routers
  for each row execute function public.retrieved_routers_guard_delete();

-- Use a retrieved working router in a new installation (or a replacement): one step, all or nothing.
create or replace function public.issue_retrieved_router(
  p_router bigint, p_issue_date date, p_install_type text, p_customer bigint,
  p_issued_to text, p_purpose text, p_reference text, p_issued_by text)
returns bigint language plpgsql security definer set search_path = public as $$
declare r public.retrieved_routers; oid bigint; who text;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Only an admin can issue a router from the stock list'; end if;
  if p_install_type is null or p_install_type not in ('new_installation', 'replacement') then raise exception 'Choose new installation or replacement'; end if;
  select * into r from public.retrieved_routers where id = p_router for update;
  if not found then raise exception 'That retrieved router was not found'; end if;
  if r.stock_item_id is null or r.condition <> 'working' or r.status <> 'in_store'
     or r.stock_in_id is null or not exists (select 1 from public.stock_in where id = r.stock_in_id) then
    raise exception 'Only a working retrieved router that is in the store and counted in the stock list can be issued';
  end if;
  if p_install_type = 'replacement' and p_customer is null then raise exception 'A replacement must record the customer the device was replaced for.'; end if;

  insert into public.stock_out (item_id, issue_date, quantity, install_type, customer_id, device_serial, issued_to, purpose, reference_no, issued_by, recorded_by)
  values (r.stock_item_id, coalesce(p_issue_date, current_date), 1, p_install_type, p_customer, nullif(btrim(coalesce(r.serial_number, '')), ''),
          nullif(btrim(coalesce(p_issued_to, '')), ''), coalesce(nullif(btrim(coalesce(p_purpose, '')), ''), 'Retrieved router used again'),
          nullif(btrim(coalesce(p_reference, '')), ''), nullif(btrim(coalesce(p_issued_by, '')), ''), auth.uid())
  returning id into oid;

  select btrim(c.first_name || ' ' || c.last_name) into who from public.customers c where c.id = p_customer;
  update public.retrieved_routers
     set status = 'reissued', reissue_stock_out_id = oid,
         status_note = 'Used again in ' || case p_install_type when 'new_installation' then 'a new installation' else 'a replacement' end || coalesce(' for ' || who, '')
   where id = r.id;
  return oid;
end $$;
revoke all on function public.issue_retrieved_router(bigint, date, text, bigint, text, text, text, text) from public, anon;
grant execute on function public.issue_retrieved_router(bigint, date, text, bigint, text, text, text, text) to authenticated;

-- Reverse a re-issue made by mistake: the Stock Out is removed and the router is back in the store.
create or replace function public.undo_router_reissue(p_router bigint)
returns void language plpgsql security definer set search_path = public as $$
declare r public.retrieved_routers;
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Only an admin can undo a re-issue'; end if;
  select * into r from public.retrieved_routers where id = p_router for update;
  if not found then raise exception 'That retrieved router was not found'; end if;
  if r.status <> 'reissued' then raise exception 'That router has not been re-issued'; end if;
  if r.reissue_stock_out_id is not null then delete from public.stock_out where id = r.reissue_stock_out_id; end if;
  update public.retrieved_routers set status = 'in_store', status_note = null, reissue_stock_out_id = null where id = r.id;
end $$;
revoke all on function public.undo_router_reissue(bigint) from public, anon;
grant execute on function public.undo_router_reissue(bigint) to authenticated;

-- ---- put the existing records right -----------------------------------------------------------------------
do $$
declare n_off int; n_pair int; n_legacy int; n_unlinked int; n_resync int;
begin
  -- 1. in the store or under repair, but not working (or not linked): it must not be counted
  with bad as (
    select id, stock_in_id from public.retrieved_routers
     where status in ('in_store', 'under_repair') and stock_in_id is not null
       and not (condition = 'working' and status = 'in_store' and stock_item_id is not null)
  ), gone as (
    delete from public.stock_in s using bad where s.id = bad.stock_in_id and s.invoice_no = 'RETRIEVED' returning s.id
  )
  select count(*) into n_off from gone;
  update public.retrieved_routers set stock_in_id = null
   where status in ('in_store', 'under_repair') and stock_in_id is not null
     and not (condition = 'working' and status = 'in_store' and stock_item_id is not null);

  -- 2. written off: a faulty or damaged one never counted, so its "in" and "out" pair is simply removed (it nets to nothing);
  --    a written-off router that was counted but never taken out loses its Stock In (it is not in the store)
  with pair as (
    select id, stock_in_id, writeoff_stock_out_id from public.retrieved_routers
     where status = 'written_off' and stock_in_id is not null
       and (condition <> 'working' or writeoff_stock_out_id is null or not exists (select 1 from public.stock_out o where o.id = writeoff_stock_out_id))
  ), g1 as (
    delete from public.stock_in s using pair where s.id = pair.stock_in_id and s.invoice_no = 'RETRIEVED' returning s.id
  ), g2 as (
    delete from public.stock_out o using pair where o.id = pair.writeoff_stock_out_id and o.reference_no like 'RETRIEVED-%' returning o.id
  )
  select (select count(*) from g1) into n_pair;
  update public.retrieved_routers set stock_in_id = null, writeoff_stock_out_id = null
   where status = 'written_off' and stock_in_id is not null
     and (condition <> 'working' or writeoff_stock_out_id is null or not exists (select 1 from public.stock_out o where o.id = writeoff_stock_out_id));

  -- 3. working routers in the store that should be counted but have no Stock In: the database adds it now
  select count(*) into n_resync from public.retrieved_routers r
   where r.status = 'in_store' and r.condition = 'working' and r.stock_item_id is not null
     and (r.stock_in_id is null or not exists (select 1 from public.stock_in s where s.id = r.stock_in_id));
  update public.retrieved_routers set condition = condition
   where status = 'in_store' and condition = 'working' and stock_item_id is not null;

  -- 4. things we cannot decide for you
  select count(*) into n_legacy from public.retrieved_routers where status = 'reissued' and reissue_stock_out_id is null and stock_in_id is not null;
  select count(*) into n_unlinked from public.retrieved_routers where stock_item_id is null and condition = 'working' and status = 'in_store';
  raise notice 'Update 46: % faulty/damaged/under-repair router(s) taken off the stock list, % written-off pair(s) cleaned up, % working router(s) added.', n_off, n_pair, n_resync;
  if n_legacy > 0 then raise notice 'Update 46: % router(s) marked Re-issued under the old rules were left exactly as they were (their stock follows whatever Stock Out you recorded).', n_legacy; end if;
  if n_unlinked > 0 then raise notice 'Update 46: % working router(s) are not linked to a stock item, so they are not in the stock count. Link them from Stock > Retrieved Routers.', n_unlinked; end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 47 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Expenses for the Technical department
--   * Everyone in the Technical department can now ask for a purchase (the Expenses feature): "Submit a purchase"
--     and "My Expenses/Purchases" in the member portal. Team Leads keep it as before and admins are unchanged.
--   * Nothing else about expenses changes. A purchase is still a request first: only the Director approves or
--     rejects it, the member then buys it and attaches the receipt, and the Director marks it paid. A member sees
--     only their own requests and can only withdraw one that is still Requested.
--   * "Log a service" is NOT added. Paying an outside person stays an admin job, and the database refuses a service
--     from anyone who is not an admin, however the request is made.
--   * Only an admin can change a person's department, so nobody can move themselves into Technical.
--
--   Two gaps closed on the way (they applied to Team Leads already, and would now have applied to the whole
--   Technical department). Neither changes anything the screens do; they stop someone who talks to the database
--   directly from skipping the Director:
--   * A member's new request is always a plain request. It can no longer be filed already Approved or Paid, or with
--     a receipt, a reviewer, a payment date or a rejection note filled in.
--   * When a member attaches a receipt to an approved request, nothing else on it can change (not the amount, the
--     description, the payment date or who approved it). Admins are not affected.
-- ============================================================================

-- Who may file an expense row. Always as themselves (submitted_by = their own id), and:
--   a purchase  -> an admin as before; anyone in the Technical department or any Team Lead, as a plain request
--   a service   -> admins only (unchanged)
drop policy if exists "expenses_insert_team_lead_or_service_admin" on public.expenses;
drop policy if exists "expenses_insert_purchase_member_or_service_admin" on public.expenses;
create policy "expenses_insert_purchase_member_or_service_admin"
  on public.expenses for insert
  with check (
    submitted_by = auth.uid()
    and (
      (
        entry_type = 'purchase'
        and (
          public.is_admin()
          or (
            status = 'Requested'
            and reviewed_by is null and reviewed_at is null and paid_at is null
            and receipt_path is null and receipt_uploaded_at is null and admin_notes is null
            and exists (select 1 from public.profiles where id = auth.uid() and (department = 'technical' or is_team_lead = true))
          )
        )
      )
      or (entry_type = 'service' and public.is_admin())
    )
  );

-- The one thing a member does to their own request is attach the receipt (Approved -> Purchased). The amount was
-- already locked; now everything except the receipt itself, the date it was bought and the status is locked too.
create or replace function public.expenses_lock_amount_for_submitter()
returns trigger as $$
begin
  if old.submitted_by = auth.uid() and not public.is_admin() then
    if new.amount is distinct from old.amount then
      raise exception 'Amount cannot be changed when attaching a receipt.';
    end if;
    if (to_jsonb(new) - 'status' - 'receipt_path' - 'receipt_uploaded_at' - 'purchase_date')
       is distinct from (to_jsonb(old) - 'status' - 'receipt_path' - 'receipt_uploaded_at' - 'purchase_date') then
      raise exception 'Only the receipt can be added to an approved request.';
    end if;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = public;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 48 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Receipts for customers, and Active / Inactive customers
--   * Under Customers, an admin opens a customer, presses "Send receipt", pastes the M-Pesa message and sends the
--     receipt to the customer's WhatsApp. Every receipt that is sent is kept here, with the exact date and time of the
--     payment taken from the M-Pesa message.
--   * A customer is ACTIVE while they have a receipt whose 30 days have not run out, and INACTIVE otherwise (or if no
--     receipt was ever sent). The 30 days count from the moment of the payment. The database works out the end date
--     ("valid_until") itself when the receipt is saved, so it cannot be set wrongly from the screen. The Active /
--     Inactive status is worked out from these rows every time it is shown, so nobody has to switch it on or off.
--
--   Who may do what
--   * Only admins can see receipts and send them. Staff who are not admins see nothing.
--   * A receipt can never be changed after it is sent (there is no edit). A mistake is put right by deleting the
--     receipt and sending a new one, and ONLY THE DIRECTOR can delete a receipt.
--   * One M-Pesa payment can only ever have one receipt, and an invoice number can only be used once, so pasting the
--     same message twice cannot switch a customer on twice or double a record.
--   * A receipt stays on record if its customer is later deleted (it is just no longer linked to anyone).
--
--   The receipt PDF is kept in a new storage folder, "customer-receipts", under a long random name, so the link sent
--   on WhatsApp opens for the customer without a login but cannot be guessed. Only admins can add files to it, and a
--   file can only be removed once no receipt uses it.
-- ============================================================================

-- ---- 1. the receipts ----------------------------------------------------------------------------------------
create table if not exists public.customer_receipts (
  id                bigint generated always as identity primary key,
  customer_id       bigint references public.customers(id) on delete set null,
  customer_name     text not null,
  customer_contact  text,
  receipt_no        text not null,
  mpesa_code        text not null,
  amount            numeric(12, 2) not null check (amount > 0),
  paid_at           timestamptz not null,
  days_covered      integer not null default 30 check (days_covered between 1 and 366),
  valid_until       timestamptz not null,
  payer_name        text,
  account_ref       text,
  mpesa_message     text,
  file_path         text,
  sent_via          text not null default 'whatsapp' check (sent_via in ('whatsapp', 'email')),
  sent_by           uuid default auth.uid() references public.profiles(id) on delete set null,
  sent_at           timestamptz not null default now(),
  constraint customer_receipts_no_filled check (btrim(receipt_no) <> ''),
  constraint customer_receipts_code_format check (mpesa_code ~ '^[A-Z0-9]{6,20}$')
);
create unique index if not exists customer_receipts_mpesa_code_key on public.customer_receipts (mpesa_code);
create unique index if not exists customer_receipts_receipt_no_key on public.customer_receipts (receipt_no);
create index if not exists customer_receipts_customer_idx on public.customer_receipts (customer_id, paid_at desc);

-- Tidies what was typed, refuses a payment time that is in the future, and works out when the 30 days end:
-- exactly days_covered x 24 hours after the payment, whatever time zone the database is set to.
create or replace function public.customer_receipts_rules()
returns trigger language plpgsql set search_path = public as $$
begin
  new.mpesa_code    := upper(btrim(new.mpesa_code));
  new.receipt_no    := btrim(new.receipt_no);
  new.customer_name := btrim(new.customer_name);
  if new.paid_at > now() + interval '30 minutes' then
    raise exception 'The payment time is in the future';
  end if;
  new.valid_until := new.paid_at + make_interval(hours => new.days_covered * 24);
  return new;
end $$;
drop trigger if exists trg_customer_receipts_rules on public.customer_receipts;
create trigger trg_customer_receipts_rules before insert on public.customer_receipts
  for each row execute function public.customer_receipts_rules();

alter table public.customer_receipts enable row level security;
drop policy if exists "receipts_select_admin" on public.customer_receipts;
create policy "receipts_select_admin" on public.customer_receipts for select using (public.is_admin());
drop policy if exists "receipts_insert_admin" on public.customer_receipts;
create policy "receipts_insert_admin" on public.customer_receipts for insert with check (public.is_admin());
drop policy if exists "receipts_delete_director" on public.customer_receipts;
create policy "receipts_delete_director" on public.customer_receipts for delete using (public.is_director());
-- there is deliberately no update policy: a sent receipt is never edited
revoke all on public.customer_receipts from anon;
revoke update, truncate on public.customer_receipts from authenticated;

-- an admin's screen updates the moment another admin sends a receipt (RLS still limits it to admins)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'customer_receipts') then
    alter publication supabase_realtime add table public.customer_receipts;
  end if;
end $$;

-- ---- 2. where the receipt PDFs are kept -------------------------------------------------------------------------------
do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('customer-receipts', 'customer-receipts', true, 1048576, array['application/pdf'])
    on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['application/pdf'];
  end if;
end $$;

drop policy if exists "customer_receipts_files_insert_admin" on storage.objects;
create policy "customer_receipts_files_insert_admin" on storage.objects for insert
  with check (bucket_id = 'customer-receipts' and public.is_admin());
drop policy if exists "customer_receipts_files_select_admin" on storage.objects;
create policy "customer_receipts_files_select_admin" on storage.objects for select
  using (bucket_id = 'customer-receipts' and public.is_admin());
-- A file can be removed only when no receipt points at it any more: when a receipt could not be saved, or after the
-- Director has deleted the receipt. A receipt that is still on record can never lose its PDF.
drop policy if exists "customer_receipts_files_delete_unused" on storage.objects;
create policy "customer_receipts_files_delete_unused" on storage.objects for delete
  using (bucket_id = 'customer-receipts' and public.is_admin()
         and not exists (select 1 from public.customer_receipts r where r.file_path = objects.name));

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 49 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. The subscription now ends on an EXPIRY DATE that an admin can set
--      * Every receipt has an "expires_on" date (Kenya calendar). The customer is Active through the END of that day and
--        Inactive from the next midnight. The app suggests the date (30 days after the payment, or 30 days after the end of
--        what was left when the customer pays early) and the admin can change it before the receipt is sent.
--      * The database still works out "valid_until" (the moment the subscription ends: midnight at the end of the expiry
--        date, Kenya time) itself, so the two can never disagree. A receipt sent without an expiry date (an older copy of
--        the app) gets the payment date + days_covered.
--      * Receipts sent under update 48 (which ran to an exact time of day) are moved to the Kenya date they ended on.
--      * Invoice numbers are kept in capitals (SNS/26/1008), so "sns/26/1008" and "SNS/26/1008" are the same number.
--      * A sent receipt is still never edited. Only the Director deletes one.
--
--   2. Receipts sent through the WhatsApp Business API
--      * "receipt_messages" keeps one row for every message the server hands to WhatsApp for a receipt: who it went to,
--        the id WhatsApp gave it, and how far it got (accepted, sent, delivered, read, or failed with the reason).
--      * Only the server (the Netlify functions, with the service key) writes these rows. Admins can read them. Nobody
--        else can see or change them, and no logged-in user can call the functions that move a message on.
-- ============================================================================

-- ---- 1. the expiry date ---------------------------------------------------------------------------------------------
alter table public.customer_receipts add column if not exists expires_on date;
-- a receipt sent under update 48 ran to an exact moment; it now runs through the Kenya date that moment falls on
update public.customer_receipts
   set expires_on = ((valid_until at time zone 'UTC') + interval '3 hours')::date
 where expires_on is null;
alter table public.customer_receipts alter column expires_on set not null;

-- Tidies what was typed, refuses a payment time that is in the future, and settles the expiry: a date after the payment
-- (and not years away), with valid_until set to midnight at the end of that day in Kenya (UTC+3, no daylight saving).
create or replace function public.customer_receipts_rules()
returns trigger language plpgsql set search_path = public as $$
declare paid_day date;
begin
  new.mpesa_code    := upper(btrim(new.mpesa_code));
  new.receipt_no    := upper(btrim(new.receipt_no));
  new.customer_name := btrim(new.customer_name);
  if new.paid_at > now() + interval '30 minutes' then
    raise exception 'The payment time is in the future';
  end if;
  paid_day := ((new.paid_at at time zone 'UTC') + interval '3 hours')::date;
  if new.expires_on is null then
    new.expires_on := paid_day + new.days_covered;
  end if;
  if new.expires_on <= paid_day then
    raise exception 'The expiry date must be after the payment date';
  end if;
  if new.expires_on > paid_day + 1830 then
    raise exception 'The expiry date is too far after the payment date';
  end if;
  new.valid_until := ((new.expires_on + 1)::timestamp - interval '3 hours') at time zone 'UTC';
  return new;
end $$;
drop trigger if exists trg_customer_receipts_rules on public.customer_receipts;
create trigger trg_customer_receipts_rules before insert on public.customer_receipts
  for each row execute function public.customer_receipts_rules();

-- receipts from update 48: valid_until moves from the exact moment to the end of the expiry date
update public.customer_receipts
   set valid_until = ((expires_on + 1)::timestamp - interval '3 hours') at time zone 'UTC'
 where valid_until is distinct from ((expires_on + 1)::timestamp - interval '3 hours') at time zone 'UTC';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'customer_receipts_expiry_after_payment' and conrelid = 'public.customer_receipts'::regclass) then
    alter table public.customer_receipts add constraint customer_receipts_expiry_after_payment
      check (expires_on > ((paid_at at time zone 'UTC') + interval '3 hours')::date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'customer_receipts_expiry_not_far' and conrelid = 'public.customer_receipts'::regclass) then
    alter table public.customer_receipts add constraint customer_receipts_expiry_not_far
      check (expires_on <= ((paid_at at time zone 'UTC') + interval '3 hours')::date + 1830);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'customer_receipts_valid_until_matches' and conrelid = 'public.customer_receipts'::regclass) then
    alter table public.customer_receipts add constraint customer_receipts_valid_until_matches
      check (valid_until = ((expires_on + 1)::timestamp - interval '3 hours') at time zone 'UTC');
  end if;
end $$;

-- ---- 2. receipts sent through the WhatsApp Business API --------------------------------------------------------------------
create table if not exists public.receipt_messages (
  id             uuid primary key default gen_random_uuid(),
  receipt_id     bigint not null references public.customer_receipts(id) on delete cascade,
  channel        text not null default 'whatsapp' check (channel in ('whatsapp', 'email')),
  recipient      text not null check (btrim(recipient) <> ''),
  template       text,
  wa_message_id  text,
  status         text not null default 'queued' check (status in ('queued', 'accepted', 'sent', 'delivered', 'read', 'failed')),
  error_code     integer,
  error_text     text,
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  sent_at        timestamptz,
  delivered_at   timestamptz,
  read_at        timestamptz,
  failed_at      timestamptz
);
create unique index if not exists receipt_messages_wamid_key on public.receipt_messages (wa_message_id) where wa_message_id is not null;
create index if not exists receipt_messages_receipt_idx on public.receipt_messages (receipt_id, created_at desc);
create index if not exists receipt_messages_user_idx on public.receipt_messages (created_by, created_at desc);

alter table public.receipt_messages enable row level security;
drop policy if exists "receipt_messages_select_admin" on public.receipt_messages;
create policy "receipt_messages_select_admin" on public.receipt_messages for select using (public.is_admin());
-- there is no insert / update / delete policy: only the server (service key, which skips these rules) writes here
revoke all on public.receipt_messages from anon;
revoke insert, update, delete, truncate on public.receipt_messages from authenticated;

-- Starts a send for a receipt. One call at a time per receipt (so a double press cannot send two messages), a message that
-- was handed over less than a minute ago blocks another, and one person cannot start more than 300 an hour.
create or replace function public.begin_receipt_message(p_receipt_id bigint, p_recipient text, p_user uuid default null, p_channel text default 'whatsapp', p_template text default null)
returns jsonb language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(p_receipt_id);
  -- a message nobody ever finished (the server stopped part way) is marked failed so that it cannot block the next try
  update public.receipt_messages
     set status = 'failed', error_text = 'The message was never handed to WhatsApp (the server stopped).', failed_at = now(), updated_at = now()
   where receipt_id = p_receipt_id and status = 'queued' and created_at < now() - interval '2 minutes';
  if exists (select 1 from public.receipt_messages where receipt_id = p_receipt_id and channel = p_channel and status <> 'failed' and created_at > now() - interval '60 seconds') then
    return jsonb_build_object('ok', false, 'reason', 'busy');
  end if;
  if p_user is not null and (select count(*) from public.receipt_messages where created_by = p_user and created_at > now() - interval '1 hour') >= 300 then
    return jsonb_build_object('ok', false, 'reason', 'rate');
  end if;
  insert into public.receipt_messages (receipt_id, channel, recipient, template, created_by)
  values (p_receipt_id, p_channel, p_recipient, p_template, p_user)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- The server's answer for one message: WhatsApp took it (it gave an id) or refused it (a code and a reason).
create or replace function public.finish_receipt_message(p_id uuid, p_wamid text default null, p_code integer default null, p_text text default null)
returns void language plpgsql set search_path = public as $$
begin
  if p_wamid is not null and btrim(p_wamid) <> '' then
    update public.receipt_messages
       set wa_message_id = btrim(p_wamid),
           status = case when status in ('queued', 'failed') then 'accepted' else status end,
           error_code = null, error_text = null, failed_at = null, updated_at = now()
     where id = p_id;
  else
    update public.receipt_messages
       set status = 'failed', error_code = p_code, error_text = left(p_text, 500), failed_at = now(), updated_at = now()
     where id = p_id and status in ('queued', 'failed');
  end if;
end $$;

-- WhatsApp's later news about a message (sent, delivered, read, failed). The news can arrive in any order and more than once,
-- so a message only ever moves forward: read beats delivered beats sent, a delivered or read message is never "failed", and a
-- message that was wrongly marked failed is put right by a delivered / read. Returns 'applied', 'ignored' or 'unknown'
-- (no such message yet).
create or replace function public.record_whatsapp_status(p_wamid text, p_status text, p_at timestamptz default null, p_code integer default null, p_text text default null)
returns text language plpgsql set search_path = public as $$
declare cur text; rank_cur int; rank_new int; at_ts timestamptz := coalesce(p_at, now());
begin
  if p_wamid is null or btrim(p_wamid) = '' or p_status is null or p_status not in ('sent', 'delivered', 'read', 'failed') then
    return 'ignored';
  end if;
  select status into cur from public.receipt_messages where wa_message_id = p_wamid for update;
  if not found then return 'unknown'; end if;

  if p_status = 'failed' then
    if cur in ('queued', 'accepted', 'sent') then
      update public.receipt_messages
         set status = 'failed', error_code = p_code, error_text = left(p_text, 500), failed_at = at_ts, updated_at = now()
       where wa_message_id = p_wamid;
      return 'applied';
    elsif cur = 'failed' then
      update public.receipt_messages
         set error_code = coalesce(error_code, p_code), error_text = coalesce(error_text, left(p_text, 500)), updated_at = now()
       where wa_message_id = p_wamid;
    end if;
    return 'ignored';
  end if;

  rank_cur := case cur when 'queued' then 0 when 'accepted' then 1 when 'sent' then 2 when 'failed' then 2 when 'delivered' then 3 else 4 end;
  rank_new := case p_status when 'sent' then 2 when 'delivered' then 3 else 4 end;
  if rank_new <= rank_cur then return 'ignored'; end if;
  update public.receipt_messages
     set status = p_status,
         sent_at = coalesce(sent_at, at_ts),
         delivered_at = case when p_status in ('delivered', 'read') then coalesce(delivered_at, at_ts) else delivered_at end,
         read_at = case when p_status = 'read' then coalesce(read_at, at_ts) else read_at end,
         error_code = null, error_text = null, failed_at = null,
         updated_at = now()
   where wa_message_id = p_wamid;
  return 'applied';
end $$;

-- no logged-in user (and no visitor) can start, finish or move on a message: only the server's service key can
revoke all on function public.begin_receipt_message(bigint, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.begin_receipt_message(bigint, text, uuid, text, text) to service_role;
revoke all on function public.finish_receipt_message(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.finish_receipt_message(uuid, text, integer, text) to service_role;
revoke all on function public.record_whatsapp_status(text, text, timestamptz, integer, text) from public, anon, authenticated;
grant execute on function public.record_whatsapp_status(text, text, timestamptz, integer, text) to service_role;

-- an admin's screen shows a message moving from "sent" to "delivered" to "read" as it happens (RLS still limits it to admins)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'receipt_messages') then
    alter publication supabase_realtime add table public.receipt_messages;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 50 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   A member must complete their profile before they can file a job
--      * public.profile_missing_fields(user) lists what is still empty in a profile. Every one of these is required:
--        full name, username, contact number, gender, date of birth, national ID number, KRA PIN, SHA number, profile
--        picture, and the four bank details (bank name, account number, account name, branch).
--        Title and the employee number are not required (the admin gives the employee number; only admins show a title).
--        "Empty" means nothing but spaces, tabs and line breaks.
--      * A trigger on jobs stops a member who is not complete from filing a new job, with the message
--        "Please update your profile to file this job." (hint: profile_incomplete). It protects the screens' own check,
--        so an out-of-date copy of the app, or anything else that talks to the database, cannot get round it.
--      * Admins are not held to it, and neither are the server's own key or the SQL editor (nobody is signed in there).
--        An admin can still assign a job to a member whose profile is not complete.
--      * Only filing a NEW job is held back. Editing, completing or deleting a job a member already has is not.
--      * Nothing is changed in anyone's profile. Members who are not complete simply see a banner in the app.
--
--   The same list is in the app (src/lib/profileComplete.js). A test fails if the two ever differ.
-- ============================================================================

-- ---- 1. what is still empty in a profile ----------------------------------------------------------------------------
-- Returns the keys, in this order, or null when there is no such profile.
create or replace function public.profile_missing_fields(p_user uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when coalesce(p.full_name, '')     ~ '^[ \t\r\n]*$' then 'full_name'      end,
    case when coalesce(p.username, '')      ~ '^[ \t\r\n]*$' then 'username'       end,
    case when coalesce(p.contact, '')       ~ '^[ \t\r\n]*$' then 'contact'        end,
    case when coalesce(p.gender, '')        ~ '^[ \t\r\n]*$' then 'gender'         end,
    case when p.date_of_birth is null                         then 'date_of_birth'  end,
    case when coalesce(p.id_number, '')     ~ '^[ \t\r\n]*$' then 'id_number'      end,
    case when coalesce(p.kra_pin, '')       ~ '^[ \t\r\n]*$' then 'kra_pin'        end,
    case when coalesce(p.sha_number, '')    ~ '^[ \t\r\n]*$' then 'sha_number'     end,
    case when coalesce(p.avatar_url, '')    ~ '^[ \t\r\n]*$' then 'avatar'         end,
    case when coalesce(b.bank_name, '')     ~ '^[ \t\r\n]*$' then 'bank_name'      end,
    case when coalesce(b.account_number, '') ~ '^[ \t\r\n]*$' then 'account_number' end,
    case when coalesce(b.account_name, '')  ~ '^[ \t\r\n]*$' then 'account_name'   end,
    case when coalesce(b.branch, '')        ~ '^[ \t\r\n]*$' then 'branch'         end
  ], null)
  from public.profiles p
  left join public.staff_bank_details b on b.member_id = p.id
  where p.id = p_user
$$;

-- ---- 2. the guard on new jobs ---------------------------------------------------------------------------------------
create or replace function public.require_complete_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  missing text[];
begin
  -- Nobody signed in (the server's own key, the SQL editor) and admins are not held to it.
  if me is null or public.is_admin() then return new; end if;
  missing := public.profile_missing_fields(me);
  if missing is null or coalesce(array_length(missing, 1), 0) > 0 then
    raise exception 'Please update your profile to file this job.'
      using detail = 'Still empty: ' || coalesce(array_to_string(missing, ', '), 'the whole profile'),
            hint = 'profile_incomplete';
  end if;
  return new;
end $$;

drop trigger if exists trg_require_complete_profile on public.jobs;
create trigger trg_require_complete_profile before insert on public.jobs
  for each row execute function public.require_complete_profile();

-- The two functions are the database's own business: nobody signed in to the app needs to call them.
revoke all on function public.profile_missing_fields(uuid) from public, anon, authenticated;
grant execute on function public.profile_missing_fields(uuid) to service_role;
revoke all on function public.require_complete_profile() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 51 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   The SHA number is now optional
--      * Update 50 asked for 13 things before a member could file a job. The SHA number is no longer one of them, so it is
--        12: full name, username, contact number, gender, date of birth, national ID number, KRA PIN, profile picture,
--        and the four bank details (bank name, account number, account name, branch).
--        Title, the SHA number and the employee number are not required.
--        "Empty" still means nothing but spaces, tabs and line breaks.
--      * This script is complete in itself. It (re)creates the whole profile check from Update 50 in its new form, so it
--        does not matter whether Update 50 was run first: run on top of Update 50 it just replaces the list; run without
--        it, it installs the check.
--      * Nothing is changed in anyone's profile. A member who was held back only because the SHA number was empty can
--        file jobs again straight away.
--      * Everything else is as in Update 50. Only filing a NEW job is held back (editing, completing or deleting a job a
--        member already has is not). Admins, the server's own key and the SQL editor are not held to it, and an admin can
--        still assign a job to a member whose profile is not complete. The refusal says
--        "Please update your profile to file this job." (hint: profile_incomplete).
--
--   The same list is in the app (src/lib/profileComplete.js). A test fails if the two ever differ.
-- ============================================================================

-- ---- 1. what is still empty in a profile ----------------------------------------------------------------------------
-- Returns the keys, in this order, or null when there is no such profile.
create or replace function public.profile_missing_fields(p_user uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when coalesce(p.full_name, '')     ~ '^[ \t\r\n]*$' then 'full_name'      end,
    case when coalesce(p.username, '')      ~ '^[ \t\r\n]*$' then 'username'       end,
    case when coalesce(p.contact, '')       ~ '^[ \t\r\n]*$' then 'contact'        end,
    case when coalesce(p.gender, '')        ~ '^[ \t\r\n]*$' then 'gender'         end,
    case when p.date_of_birth is null                         then 'date_of_birth'  end,
    case when coalesce(p.id_number, '')     ~ '^[ \t\r\n]*$' then 'id_number'      end,
    case when coalesce(p.kra_pin, '')       ~ '^[ \t\r\n]*$' then 'kra_pin'        end,
    case when coalesce(p.avatar_url, '')    ~ '^[ \t\r\n]*$' then 'avatar'         end,
    case when coalesce(b.bank_name, '')     ~ '^[ \t\r\n]*$' then 'bank_name'      end,
    case when coalesce(b.account_number, '') ~ '^[ \t\r\n]*$' then 'account_number' end,
    case when coalesce(b.account_name, '')  ~ '^[ \t\r\n]*$' then 'account_name'   end,
    case when coalesce(b.branch, '')        ~ '^[ \t\r\n]*$' then 'branch'         end
  ], null)
  from public.profiles p
  left join public.staff_bank_details b on b.member_id = p.id
  where p.id = p_user
$$;

-- ---- 2. the guard on new jobs ---------------------------------------------------------------------------------------
create or replace function public.require_complete_profile()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  missing text[];
begin
  -- Nobody signed in (the server's own key, the SQL editor) and admins are not held to it.
  if me is null or public.is_admin() then return new; end if;
  missing := public.profile_missing_fields(me);
  if missing is null or coalesce(array_length(missing, 1), 0) > 0 then
    raise exception 'Please update your profile to file this job.'
      using detail = 'Still empty: ' || coalesce(array_to_string(missing, ', '), 'the whole profile'),
            hint = 'profile_incomplete';
  end if;
  return new;
end $$;

drop trigger if exists trg_require_complete_profile on public.jobs;
create trigger trg_require_complete_profile before insert on public.jobs
  for each row execute function public.require_complete_profile();

-- The two functions are the database's own business: nobody signed in to the app needs to call them.
revoke all on function public.profile_missing_fields(uuid) from public, anon, authenticated;
grant execute on function public.profile_missing_fields(uuid) to service_role;
revoke all on function public.require_complete_profile() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 52 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   A job card says what the customer reported and how it was solved
--      * Two new columns on jobs: reported_fault (what the customer reported) and resolution (how it was solved). Both are
--        plain text and empty for every job that exists today. Nothing in an existing job changes: "Job details" that were
--        already written stay exactly where they are.
--      * New Installation and Site Survey keep "Job details". Every other job type (Network Troubleshooting, Router /
--        Equipment Repair, Routine Maintenance, Fibre / Cable Repair, Equipment Upgrade, Other) asks for the two new things
--        instead, and they are required. public.job_fault_report_missing(job type, fault, resolution) says which of the two is
--        empty for a job type, as a list of names (an empty list when nothing is missing, and always for the two types above).
--        "Empty" means nothing but spaces, tabs and line breaks, the same as the profile check of Update 50.
--      * A trigger on jobs stops a member from filing a NEW job of one of those types when either is empty, with the message
--        "Please describe the reported fault and how it was solved." (hint: fault_resolution_required). It protects the
--        screen's own check, so an out-of-date copy of the app, or anything else that talks to the database, cannot get
--        round it.
--      * Admins are not held to it, and neither are the server's own key or the SQL editor (nobody is signed in there). An
--        admin can still hand a member a job with guidance only.
--      * Only filing a NEW job is held back. Editing, completing or deleting a job a member already has is not.
--
--   The same list of job types is in the app (src/lib/faultReport.js). A test fails if the two ever differ.
--
--   The rest of Update 52 (the Director's 5:31 pm email, Custom mode, two cards removed from the members' portal) needs
--   nothing in the database.
-- ============================================================================

-- ---- 1. the two new columns -----------------------------------------------------------------------------------------
alter table public.jobs add column if not exists reported_fault text;
alter table public.jobs add column if not exists resolution     text;

-- ---- 2. which of the two is empty for this job type -----------------------------------------------------------------
-- Returns the names, in this order: {} | {reported_fault} | {resolution} | {reported_fault,resolution}.
create or replace function public.job_fault_report_missing(p_job_type text, p_fault text, p_resolution text)
returns text[] language sql immutable as $$
  select case
    when p_job_type in ('New Installation', 'Site Survey') then array[]::text[]
    else array_remove(array[
      case when coalesce(p_fault, '')      ~ '^[ \t\r\n]*$' then 'reported_fault' end,
      case when coalesce(p_resolution, '') ~ '^[ \t\r\n]*$' then 'resolution'     end
    ], null)
  end
$$;

-- ---- 3. the guard on new jobs ---------------------------------------------------------------------------------------
create or replace function public.require_fault_report()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  missing text[];
begin
  -- Nobody signed in (the server's own key, the SQL editor) and admins are not held to it.
  if auth.uid() is null or public.is_admin() then return new; end if;
  missing := public.job_fault_report_missing(new.job_type, new.reported_fault, new.resolution);
  if coalesce(array_length(missing, 1), 0) > 0 then
    raise exception 'Please describe the reported fault and how it was solved.'
      using detail = 'Still empty: ' || array_to_string(missing, ', '),
            hint = 'fault_resolution_required';
  end if;
  return new;
end $$;

drop trigger if exists trg_require_fault_report on public.jobs;
create trigger trg_require_fault_report before insert on public.jobs
  for each row execute function public.require_fault_report();

-- The two functions are the database's own business: nobody signed in to the app needs to call them.
revoke all on function public.job_fault_report_missing(text, text, text) from public, anon, authenticated;
grant execute on function public.job_fault_report_missing(text, text, text) to service_role;
revoke all on function public.require_fault_report() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 53 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   "Other" keeps "Job details", like New Installation and Site Survey
--      * Update 52 asked for a reported fault and how it was solved on every job type except New Installation and Site
--        Survey, and the database refused a member's NEW job of those types when either was empty. "Other" was one of them.
--      * From now on three job types keep "Job details" and are never asked for the two: New Installation, Site Survey and
--        Other. The database follows the app: public.job_fault_report_missing(job type, fault, resolution) answers with an
--        empty list for all three, so a member's new "Other" job is accepted with "Job details" alone. Network
--        Troubleshooting, Router / Equipment Repair, Routine Maintenance, Fibre / Cable Repair and Equipment Upgrade still
--        need both texts, exactly as before ("Empty" still means nothing but spaces, tabs and line breaks).
--      * Everything else about the rule is as in update 52: only a member's NEW job is held back (with the message "Please
--        describe the reported fault and how it was solved.", hint: fault_resolution_required); admins, the server's own key
--        and the SQL editor are not; editing, completing or deleting a job is never blocked.
--      * No job is changed. An "Other" job that was filed under update 52 with a reported fault and a resolution keeps both
--        (the app shows them, read-only, and never erases them).
--      * This file is complete in itself: it also carries the two columns, the two functions and the trigger of update 52, so
--        it works whether or not update 52 was run first. If it was, this replaces its two functions and its trigger with the
--        rule above and changes nothing else.
--
--   The same list of job types is in the app (src/lib/faultReport.js). A test fails if the two ever differ.
--
--   The rest of Update 53 (the Director's 5:31 pm email on every day of the week, Custom mode as the default colour mode)
--   needs nothing in the database.
-- ============================================================================

-- ---- 1. the two columns (as in update 52; nothing happens if they are already there) ---------------------------------------
alter table public.jobs add column if not exists reported_fault text;
alter table public.jobs add column if not exists resolution     text;

-- ---- 2. which of the two is empty for this job type -----------------------------------------------------------------
-- Returns the names, in this order: {} | {reported_fault} | {resolution} | {reported_fault,resolution}.
create or replace function public.job_fault_report_missing(p_job_type text, p_fault text, p_resolution text)
returns text[] language sql immutable as $$
  select case
    when p_job_type in ('New Installation', 'Site Survey', 'Other') then array[]::text[]
    else array_remove(array[
      case when coalesce(p_fault, '')      ~ '^[ \t\r\n]*$' then 'reported_fault' end,
      case when coalesce(p_resolution, '') ~ '^[ \t\r\n]*$' then 'resolution'     end
    ], null)
  end
$$;

-- ---- 3. the guard on new jobs ---------------------------------------------------------------------------------------
create or replace function public.require_fault_report()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  missing text[];
begin
  -- Nobody signed in (the server's own key, the SQL editor) and admins are not held to it.
  if auth.uid() is null or public.is_admin() then return new; end if;
  missing := public.job_fault_report_missing(new.job_type, new.reported_fault, new.resolution);
  if coalesce(array_length(missing, 1), 0) > 0 then
    raise exception 'Please describe the reported fault and how it was solved.'
      using detail = 'Still empty: ' || array_to_string(missing, ', '),
            hint = 'fault_resolution_required';
  end if;
  return new;
end $$;

drop trigger if exists trg_require_fault_report on public.jobs;
create trigger trg_require_fault_report before insert on public.jobs
  for each row execute function public.require_fault_report();

-- The two functions are the database's own business: nobody signed in to the app needs to call them.
revoke all on function public.job_fault_report_missing(text, text, text) from public, anon, authenticated;
grant execute on function public.job_fault_report_missing(text, text, text) to service_role;
revoke all on function public.require_fault_report() from public, anon, authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 54 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. AP Hosts (Customers > AP Hosts)
--      * New table public.ap_hosts: the people who host one of our access points. Each row has a full name, a contact, a
--        location, the AP's name and its serial number (all five must be filled in), and optionally the customer the host is
--        (customer_id; if that customer is deleted the host stays, only the link is cleared).
--      * Only admins can see, add, change or delete hosts. A serial number can be on the list once (capital letters and spaces
--        round it do not matter).
--
--   2. Code of Conduct (a tab in every profile)
--      * New table public.code_of_conduct_acceptances: one signed copy per person and version of the Code (the version is the
--        date on the document, 2026-12-11 for the first one). It keeps the full name, ID number and phone number the member
--        typed, their department and the moment they signed.
--      * The database, not the browser, decides who signed and when: a member can only sign for themselves, the department is
--        read from their account and the time is the database's clock.
--      * After signing nothing can be changed or removed by anyone signed in to the app, admins and the Director included
--        (no update or delete rule, and a trigger that refuses it as well). A genuine typing mistake can still be corrected in
--        the Supabase SQL editor, which is not signed in as a person. Deleting a person's whole account removes their copy with it.
--      * A member sees their own copy; admins see everyone's.
--
--   3. Absence without notice (Leave > Absent without notice)
--      * leave_requests gets one more column, no_notice (false for every leave that already exists).
--      * Only the Director can record an absence without notice. It is leave that has already been taken (today or an earlier
--        day), approved at once and counted against the person's leave days like any other approved leave. The balance, the
--        monthly limit and "already used" are NOT held against it (the person is already away), but it must be real leave
--        time: at least one working day (Sundays, public holidays and, unless the policy counts them, Saturdays do not
--        count), inside one leave year, with no other leave on those days, for someone who has leave days (a 1-year contract).
--      * Like any leave request it cannot be edited afterwards; the Director can cancel it if it was a mistake.
--      * public.leave_absence_preview() lets the screen show the Director what will happen before they save.
--
--   4. A member sees the customers they recorded, but only an admin changes or deletes a customer
--      * The two database rules that let a member update or delete their own customers are replaced by rules for admins only.
--        Recording a new customer, and seeing every customer, are unchanged.
--
--   Custom mode is gone and Light mode is the default colour mode: that is only in the app, nothing in the database.
--
--   Needs the leave and contract updates (40 and 44) and everything before them, as all later updates do.
-- ============================================================================

-- ---- 1. AP hosts ------------------------------------------------------------------------------------------------------------
create table if not exists public.ap_hosts (
  id            bigint generated always as identity primary key,
  full_name     text not null,
  contact       text not null,
  location      text not null,
  ap_name       text not null,
  serial_number text not null,
  customer_id   bigint references public.customers(id) on delete set null,
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  -- "empty" means nothing but spaces, tabs and line breaks (the same meaning as everywhere else in this system)
  constraint ap_hosts_filled check (
    full_name !~ '^[ \t\r\n]*$' and contact !~ '^[ \t\r\n]*$' and location !~ '^[ \t\r\n]*$'
    and ap_name !~ '^[ \t\r\n]*$' and serial_number !~ '^[ \t\r\n]*$')
);
create unique index if not exists ap_hosts_serial_unique on public.ap_hosts (lower(btrim(serial_number)));
create index if not exists ap_hosts_customer_idx on public.ap_hosts (customer_id);

alter table public.ap_hosts enable row level security;
drop policy if exists "ap_hosts_admin_all" on public.ap_hosts;
create policy "ap_hosts_admin_all" on public.ap_hosts for all using (public.is_admin()) with check (public.is_admin());

-- ---- 2. Code of Conduct ------------------------------------------------------------------------------------------------------
create table if not exists public.code_of_conduct_acceptances (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  code_version text not null check (code_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  full_name    text not null,
  id_number    text not null,
  phone        text not null,
  department   text not null check (department in ('sales', 'technical', 'admin')),
  accepted_at  timestamptz not null default now(),
  -- the name and the ID number are measured without the spaces, tabs and line breaks round them; the phone number by its digits
  constraint coc_acceptance_filled check (
    char_length(regexp_replace(full_name, '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g')) >= 3
    and char_length(regexp_replace(id_number, '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g')) between 5 and 20
    and char_length(regexp_replace(phone, '[^0-9]', '', 'g')) >= 9),
  constraint coc_acceptance_once unique (user_id, code_version)
);

alter table public.code_of_conduct_acceptances enable row level security;
drop policy if exists "coc_select_own_or_admin" on public.code_of_conduct_acceptances;
create policy "coc_select_own_or_admin" on public.code_of_conduct_acceptances for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "coc_insert_own" on public.code_of_conduct_acceptances;
create policy "coc_insert_own" on public.code_of_conduct_acceptances for insert with check (auth.uid() is not null and user_id = auth.uid());
-- (there is deliberately no update rule and no delete rule)

-- Who signed, in what department and when is the database's word, not the browser's. Nobody signed in (the SQL editor, the server's
-- own key) can load or correct a copy as it is.
create or replace function public.coc_acceptance_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); dept text;
begin
  if me is null then return new; end if;
  if new.user_id is distinct from me then raise exception 'You can only sign the Code of Conduct for yourself.'; end if;
  select department into dept from public.profiles where id = me;
  new.department := coalesce(dept, new.department);
  new.accepted_at := now();
  return new;
end $$;
drop trigger if exists trg_coc_acceptance_before_insert on public.code_of_conduct_acceptances;
create trigger trg_coc_acceptance_before_insert before insert on public.code_of_conduct_acceptances
  for each row execute function public.coc_acceptance_before_insert();

-- A signed copy cannot be edited or removed by anyone signed in. The one exception is the clean-up that follows deleting the person's
-- whole account (their profile is already gone by then); nothing signed in can reach that by deleting a copy directly.
create or replace function public.coc_acceptance_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from public.profiles where id = old.user_id) then
    raise exception 'A signed Code of Conduct cannot be changed or removed.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists trg_coc_acceptance_locked on public.code_of_conduct_acceptances;
create trigger trg_coc_acceptance_locked before update or delete on public.code_of_conduct_acceptances
  for each row execute function public.coc_acceptance_locked();

revoke all on function public.coc_acceptance_before_insert() from public, anon, authenticated;
revoke all on function public.coc_acceptance_locked() from public, anon, authenticated;

-- ---- 3. an absence without notice -------------------------------------------------------------------------------------------
alter table public.leave_requests add column if not exists no_notice boolean not null default false;

-- The rules for such an absence, in one place (the trigger below and the preview both use it). Returns the number of days that will
-- be counted, or refuses in plain words. "Today" is Kenya's today (UTC+3), whatever time zone the database is set to.
create or replace function public.leave_absence_check(p_member uuid, p_start date, p_end date, p_exclude bigint default null)
returns integer language plpgsql stable security definer set search_path = public as $$
declare d int; today_ke date := ((now() at time zone 'UTC') + interval '3 hours')::date;
begin
  if p_member is null or not exists (select 1 from public.profiles where id = p_member) then raise exception 'Choose who was absent.'; end if;
  if p_start is null or p_end is null then raise exception 'Choose the first and the last day of the absence.'; end if;
  if p_end < p_start then raise exception 'The last day of the absence cannot be before the first day.'; end if;
  if p_end > today_ke then raise exception 'An absence without notice can only be recorded for today or for days that have passed.'; end if;
  if not public.leave_eligible(p_member) then
    if exists (select 1 from public.staff_contracts where member_id = p_member) then
      raise exception 'This person is on a short-term contract, which has no leave days, so there is nothing to take the absence from.';
    else
      raise exception 'No contract is on file for this person yet, so they have no leave days. Enter the contract first.';
    end if;
  end if;
  if public.leave_year_of(p_start) <> public.leave_year_of(p_end) then
    raise exception 'An absence cannot run past the end of the leave year. Please record it in two parts.';
  end if;
  d := public.leave_working_days(p_start, p_end);
  if d = 0 then raise exception 'These dates have no working days (Sundays and public holidays do not count).'; end if;
  if exists (select 1 from public.leave_requests r where r.member_id = p_member and r.status in ('pending', 'approved')
             and (p_exclude is null or r.id <> p_exclude) and r.start_date <= p_end and r.end_date >= p_start) then
    raise exception 'There is already leave, pending or approved, that overlaps these dates.';
  end if;
  return d;
end $$;

-- the live check for the screen: never raises, always answers (and says how many days the person will have left)
create or replace function public.leave_absence_preview(p_member uuid, p_start date, p_end date)
returns json language plpgsql stable security definer set search_path = public as $$
declare d int; yr int; pol record; used int; pend int; adj int;
begin
  if not public.is_director() then
    return json_build_object('ok', false, 'message', 'Only the Director can record an absence without notice.', 'days', null, 'left_after', null);
  end if;
  begin
    d := public.leave_absence_check(p_member, p_start, p_end, null);
  exception when others then
    return json_build_object('ok', false, 'message', sqlerrm, 'left_after', null,
      'days', case when p_start is null or p_end is null or p_end < p_start then null else public.leave_working_days(p_start, p_end) end);
  end;
  select * into pol from public.app_settings where id = true;
  yr := public.leave_year_of(p_start);
  select coalesce(sum(days), 0) into used from public.leave_requests where member_id = p_member and leave_year = yr and status = 'approved';
  select coalesce(sum(days), 0) into pend from public.leave_requests where member_id = p_member and leave_year = yr and status = 'pending';
  select coalesce(sum(days), 0) into adj  from public.leave_adjustments where member_id = p_member and leave_year = yr;
  return json_build_object('ok', true, 'days', d, 'message', null, 'left_after', pol.annual_leave_days - used - pend - adj - d);
end $$;
revoke all on function public.leave_absence_preview(uuid, date, date) from public, anon;
grant execute on function public.leave_absence_preview(uuid, date, date) to authenticated;
revoke all on function public.leave_absence_check(uuid, date, date, bigint) from public, anon, authenticated;
grant execute on function public.leave_absence_check(uuid, date, date, bigint) to service_role;

create or replace function public.leave_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); is_dir boolean := public.is_director();
begin
  new.leave_year := public.leave_year_of(new.start_date);
  new.days := public.leave_working_days(new.start_date, new.end_date);      -- never trust the browser's count
  -- Update 54: an absence without notice is the Director's to record. It is leave that has already been taken, so it is approved at once.
  -- (A cancelled one can only come from a restored backup: nothing is counted for it and nothing is checked.)
  if new.no_notice then
    if me is not null and not is_dir then raise exception 'Only the Director can record an absence without notice.'; end if;
    if me is not null then new.created_by := me; end if;
    if new.status is distinct from 'cancelled' then
      new.status := 'approved';
      if me is not null then new.decided_by := me; new.decided_at := now(); else new.decided_at := coalesce(new.decided_at, now()); end if;
      new.cancelled_by := null; new.cancelled_at := null;
      perform public.leave_absence_check(new.member_id, new.start_date, new.end_date, null);
    end if;
    return new;
  end if;
  if me is not null then
    if new.member_id <> me and not is_dir then raise exception 'You can only apply for your own leave.'; end if;
    new.created_by := me;
    if is_dir then
      if new.member_id = me then new.status := 'approved'; end if;           -- the Director's own leave needs no one else
      if new.status in ('approved', 'rejected') then new.decided_by := me; new.decided_at := now(); end if;
    else
      new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.decision_note := null;
      new.cancelled_by := null; new.cancelled_at := null;
      if new.start_date < current_date then raise exception 'Leave cannot start in the past. Ask the Director to record it.'; end if;
    end if;
  end if;
  -- history recorded by the Director is not re-judged against today's rules
  if new.status in ('pending', 'approved') and not ((is_dir or me is null) and new.status = 'approved' and new.end_date < current_date) then
    perform public.leave_check(new.member_id, new.start_date, new.end_date, null);
  end if;
  return new;
end $$;
drop trigger if exists trg_leave_before_insert on public.leave_requests;
create trigger trg_leave_before_insert before insert on public.leave_requests
  for each row execute function public.leave_before_insert();

create or replace function public.leave_before_update()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); is_dir boolean := public.is_director();
begin
  if me is null then return new; end if;                                      -- the SQL editor can always correct things
  if new.member_id is distinct from old.member_id or new.start_date is distinct from old.start_date
     or new.end_date is distinct from old.end_date or new.leave_year is distinct from old.leave_year
     or new.reason is distinct from old.reason or new.requested_at is distinct from old.requested_at
     or new.created_by is distinct from old.created_by or new.no_notice is distinct from old.no_notice then
    raise exception 'A leave request cannot be edited. Cancel it and send a new one.';
  end if;
  if new.status = old.status then
    if new.decision_note is distinct from old.decision_note or new.decided_by is distinct from old.decided_by
       or new.decided_at is distinct from old.decided_at or new.cancelled_by is distinct from old.cancelled_by then
      if not is_dir then raise exception 'Only the Director can change a decision.'; end if;
    end if;
    new.days := old.days;
    return new;
  end if;
  if old.status in ('rejected', 'cancelled') then raise exception 'This request is already closed.'; end if;
  if new.status = 'pending' then raise exception 'A decided request cannot go back to pending.'; end if;
  if new.status in ('approved', 'rejected') then
    if old.status <> 'pending' then raise exception 'Only a pending request can be approved or rejected.'; end if;
    if not is_dir then raise exception 'Only the Director can approve or reject leave.'; end if;
    new.decided_by := me; new.decided_at := now();
    if new.status = 'approved' then
      new.days := public.leave_working_days(new.start_date, new.end_date);    -- counted again with today's holidays
      perform public.leave_check(new.member_id, new.start_date, new.end_date, new.id);
    else
      new.days := old.days;
    end if;
  elsif new.status = 'cancelled' then
    if old.status = 'pending' then
      if not (old.member_id = me or is_dir) then raise exception 'You can only cancel your own request.'; end if;
    elsif old.status = 'approved' then
      if not (is_dir or (old.member_id = me and old.start_date > current_date)) then
        raise exception 'Approved leave that has already started can only be cancelled by the Director.';
      end if;
    end if;
    new.days := old.days; new.cancelled_by := me; new.cancelled_at := now();
  end if;
  return new;
end $$;
drop trigger if exists trg_leave_before_update on public.leave_requests;
create trigger trg_leave_before_update before update on public.leave_requests
  for each row execute function public.leave_before_update();

-- ---- 4. a member sees the customers they recorded; only an admin changes or deletes a customer ----------------------------------
drop policy if exists "customers_update_own_or_admin" on public.customers;
drop policy if exists "customers_update_admin" on public.customers;
create policy "customers_update_admin" on public.customers for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists "customers_delete_own_or_admin" on public.customers;
drop policy if exists "customers_delete_admin" on public.customers;
create policy "customers_delete_admin" on public.customers for delete using (public.is_admin());

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 55 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. "Disagree" on the Code of Conduct is recorded
--      * New table public.code_of_conduct_disagreements: one row per person and version of the Code, with an optional short
--        reason (500 letters at most), the person's department and the moment they ticked Disagree.
--      * Like a signed copy, the database (not the browser) decides who answered, in what department and when: a person can only
--        record their own answer, the department is read from their account and the time is the database's clock.
--      * After it is recorded nothing can be changed or removed by anyone signed in (no update rule, no delete rule, and a trigger
--        that refuses it as well). Someone who signed cannot record a disagreement afterwards. A person who disagreed can still
--        change their mind and sign later; the disagreement stays in the record.
--      * A member sees their own answer; admins see everyone's.
--
--   2. Warning letters (only the Director can issue one)
--      * New table public.warning_letters: the letter itself (the choices and the words the Director filled in, kept as they were
--        when it was issued), who it is for, who issued it and when, when the member first opened it, and what happened to the
--        email. New table public.warning_letter_counters hands out the reference number (SNS/HR/WL/<year>/<number>, one counter
--        per year, no two letters can share a number).
--      * Only the Director can create a letter (the database refuses everybody else, admins included). The database writes the
--        date of the letter (Kenya's today), the reference number, who issued it and the member's name, department and employee
--        number as they are in the system.
--      * A letter that has been issued can never be edited or deleted by anyone signed in: not by the member, not by an admin, not
--        by the Director. Only two things are ever added to it, each through its own function below: the member opening it
--        (mark_warning_letter_viewed) and the Director withdrawing it with a reason (withdraw_warning_letter). A withdrawn letter
--        stays in the profile, marked as withdrawn, and no longer counts. The server's own key writes the email result.
--      * A member sees their own letters; the Director sees everyone's. Other admins cannot read a letter.
--      * A warning counts for the months written in its Section 7 (6 or 12) from the date of the letter, and then no longer counts
--        for the member's standing (the letter itself stays in the profile). warning_standing() answers: 0 = good standing,
--        1 = first warning in force, 2 = second, 3 = third (final) warning in force. A new letter must be above the standing, so the
--        same warning cannot be issued twice (a double click, a second tab), and nothing is issued after the third.
--      * The database also checks the words of the letter: only the fields of that kind of letter, no empty or oversized field,
--        only characters the printed letter can show, dates that make sense, so a letter always fits its one page.
--      * Deleting a person's account keeps their letters (the link to the person is cleared and the name, department and employee
--        number on the letter remain), because a disciplinary record may be needed after someone leaves.
--
--   Needs updates 40 and 44 and everything before them (like every later update), and update 54 for the Code of Conduct.
-- ============================================================================

-- ---- 1. Disagree is recorded ------------------------------------------------------------------------------------------------
create table if not exists public.code_of_conduct_disagreements (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  code_version  text not null check (code_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  reason        text,
  department    text not null check (department in ('sales', 'technical', 'admin')),
  disagreed_at  timestamptz not null default now(),
  constraint coc_disagreement_reason check (reason is null or char_length(reason) between 1 and 500),
  constraint coc_disagreement_once unique (user_id, code_version)
);

alter table public.code_of_conduct_disagreements enable row level security;
-- least privilege, whatever the project hands out by default: a signed-in person can read answers (the rules below say whose) and add their own, nothing else
revoke all on public.code_of_conduct_disagreements from anon, authenticated;
grant select, insert on public.code_of_conduct_disagreements to authenticated;
drop policy if exists "coc_disagree_select_own_or_admin" on public.code_of_conduct_disagreements;
create policy "coc_disagree_select_own_or_admin" on public.code_of_conduct_disagreements for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "coc_disagree_insert_own" on public.code_of_conduct_disagreements;
create policy "coc_disagree_insert_own" on public.code_of_conduct_disagreements for insert with check (auth.uid() is not null and user_id = auth.uid());
-- (there is deliberately no update rule and no delete rule)

create or replace function public.coc_disagreement_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); dept text; r text;
begin
  -- the reason is one tidy line: spaces, tabs and line breaks round it are taken off and inside it become single spaces; nothing typed = no reason
  r := nullif(regexp_replace(regexp_replace(coalesce(new.reason, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
  if r is not null and char_length(r) > 500 then raise exception 'Please keep the reason to 500 letters or fewer.'; end if;
  new.reason := r;
  if me is null then return new; end if;                 -- the SQL editor and the server's own key can load or correct a row as it is
  if new.user_id is distinct from me then raise exception 'You can only record your own answer to the Code of Conduct.'; end if;
  if exists (select 1 from public.code_of_conduct_acceptances a where a.user_id = me and a.code_version = new.code_version) then
    raise exception 'You have already signed this Code of Conduct.';
  end if;
  select department into dept from public.profiles where id = me;
  new.department := coalesce(dept, new.department);
  new.disagreed_at := now();
  return new;
end $$;
drop trigger if exists trg_coc_disagreement_before_insert on public.code_of_conduct_disagreements;
create trigger trg_coc_disagreement_before_insert before insert on public.code_of_conduct_disagreements
  for each row execute function public.coc_disagreement_before_insert();

create or replace function public.coc_disagreement_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from public.profiles where id = old.user_id) then
    raise exception 'A recorded answer to the Code of Conduct cannot be changed or removed.';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
drop trigger if exists trg_coc_disagreement_locked on public.code_of_conduct_disagreements;
create trigger trg_coc_disagreement_locked before update or delete on public.code_of_conduct_disagreements
  for each row execute function public.coc_disagreement_locked();

revoke all on function public.coc_disagreement_before_insert() from public, anon, authenticated;
revoke all on function public.coc_disagreement_locked() from public, anon, authenticated;

-- ---- 2. Warning letters -----------------------------------------------------------------------------------------------------
-- one counter per year: the next reference number is handed out inside the same transaction that saves the letter, so two letters can
-- never get the same number and a letter that fails to save does not use one up
create table if not exists public.warning_letter_counters (
  ref_year int primary key,
  last_no  int not null default 0
);
alter table public.warning_letter_counters enable row level security;
revoke all on public.warning_letter_counters from anon, authenticated;
-- (no rule at all: only the functions below, which run with the owner's rights, and the server's own key touch it)

create table if not exists public.warning_letters (
  id                bigint generated always as identity primary key,
  member_id         uuid references public.profiles(id) on delete set null,
  ref_year          int not null,
  ref_no            int not null check (ref_no > 0),
  level             smallint not null check (level in (1, 2, 3)),
  nature            text not null check (nature in ('attendance', 'performance', 'misconduct', 'insubordination')),
  months            smallint not null check (months in (6, 12)),
  letter_date       date not null,
  -- the last day the warning counts: "for 6 months from the date of this letter" (21 Dec + 6 months = 21 Jun, so the last day is 20 Jun)
  valid_until       date generated always as ((letter_date + make_interval(months => months::int))::date - 1) stored,
  template_version  text not null default '2026-12-21',
  member_name       text not null check (char_length(member_name) > 0),
  member_department text check (member_department is null or member_department in ('sales', 'technical', 'admin')),
  member_number     text,
  content           jsonb not null check (jsonb_typeof(content) = 'object'),
  issued_by         uuid references public.profiles(id) on delete set null,
  issued_at         timestamptz not null default now(),
  viewed_at         timestamptz,
  withdrawn_at      timestamptz,
  withdrawn_by      uuid references public.profiles(id) on delete set null,
  withdraw_reason   text,
  emailed_at        timestamptz,
  email_to          text,
  email_error       text,
  email_attempts    int not null default 0,
  constraint warning_letters_ref_unique unique (ref_year, ref_no),
  constraint warning_letters_withdrawn_whole check ((withdrawn_at is null) = (withdraw_reason is null))
);
create index if not exists warning_letters_member_idx on public.warning_letters (member_id, issued_at desc);

alter table public.warning_letters enable row level security;
-- least privilege, whatever the project hands out by default: a signed-in person can read letters (the rules below say whose) and the Director can add one; nothing
-- else reaches the table directly (a letter is changed only by the functions below, which run with the owner's rights); the server's own key can read it to email it
revoke all on public.warning_letters from anon, authenticated;
grant select, insert on public.warning_letters to authenticated;
grant select on public.warning_letters to service_role;
drop policy if exists "wl_select_member_or_director" on public.warning_letters;
create policy "wl_select_member_or_director" on public.warning_letters for select using (member_id = auth.uid() or public.is_director());
drop policy if exists "wl_insert_director" on public.warning_letters;
create policy "wl_insert_director" on public.warning_letters for insert with check (public.is_director() and member_id is not null);
-- (there is deliberately no update rule and no delete rule: a letter is changed only by the two functions below)

-- ---- what makes a letter valid -----------------------------------------------------------------------------------------------
-- Kenya's today, whatever time zone the database is set to
create or replace function public.kenya_today() returns date language sql stable as $$
  select ((now() at time zone 'UTC') + interval '3 hours')::date
$$;

-- The words of a letter. Raises, in plain words, when anything is wrong; returns when it is fine. Fields are named as in the app
-- (src/lib/warningLetter.js, which has the same lists and limits and is checked against this function by the tests).
create or replace function public.warning_letter_check(p_level int, p_nature text, p_months int, p_content jsonb, p_on date)
returns void language plpgsql set search_path = public as $$
declare
  limits constant jsonb := '{
    "first_name": 40, "job_title": 60, "issue": 60,
    "c_earlier_dates": 120,
    "att_dates": 200,
    "perf_dates": 80, "perf_what": 260, "perf_impact": 160,
    "mis_act": 260, "mis_policy": 140, "mis_reason": 160,
    "ins_supervisor": 60, "ins_instruction": 260,
    "d_dates": 90, "d_place": 90, "d_witnesses": 120, "d_raised": 90, "d_explanation": 200, "d_previous": 120,
    "r_where": 70,
    "e1": 120, "e2": 120, "e3": 120, "review_by": 60,
    "sign_name": 60, "sign_title": 80
  }'::jsonb;
  past_dates constant text[] := array['a_verbal_date', 'b_first_date', 'mis_date', 'ins_date', 'r_date'];
  -- a letter shows what the font has: the printable ASCII, Latin-1 and the extra characters of Windows-1252 (curly quotes, dashes, the euro sign ...)
  printable constant text := '^[\u0020-\u007e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$';
  need text[] := array['delivery', 'job_title', 'first_name', 'issue', 'd_dates', 'd_place', 'd_witnesses', 'd_raised', 'd_explanation', 'd_previous',
                       'r_date', 'r_where', 'r_finding', 'r_days', 'e1', 'review_date', 'review_by', 'support', 'sign_name', 'sign_title'];
  may  text[] := array['e2', 'e3'];
  k text; v jsonb; s text; d date; lim int; el text; seen text[];
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object' then raise exception 'The warning letter is incomplete.'; end if;
  if p_level = 1 then need := need || array['a_basis'];
    if p_content ->> 'a_basis' = 'verbal' then need := need || array['a_verbal_date']; end if;
  elsif p_level = 2 then need := need || array['b_first_date'];
  elsif p_level = 3 then need := need || array['c_earlier_dates'];
  else raise exception 'The warning level must be 1, 2 or 3.'; end if;
  if p_nature = 'attendance' then need := need || array['att_dates', 'att_not'];
  elsif p_nature = 'performance' then need := need || array['perf_dates', 'perf_what', 'perf_impact'];
  elsif p_nature = 'misconduct' then need := need || array['mis_date', 'mis_act', 'mis_policy', 'mis_reason'];
  elsif p_nature = 'insubordination' then need := need || array['ins_date', 'ins_how', 'ins_supervisor', 'ins_instruction'];
  else raise exception 'The nature of the concern must be chosen.'; end if;
  if p_months not in (6, 12) then raise exception 'The warning must stay on the file for 6 or 12 months.'; end if;

  for k in select jsonb_object_keys(p_content) loop
    if not (k = any(need) or k = any(may)) then raise exception 'The warning letter has a part that does not belong to this kind of letter: %.', k; end if;
  end loop;
  foreach k in array need loop
    if not (p_content ? k) or p_content -> k = 'null'::jsonb then raise exception 'The warning letter is incomplete: % is missing.', k; end if;
  end loop;
  if p_content ? 'e3' and not (p_content ? 'e2') then raise exception 'Fill in the second expectation before the third.'; end if;

  for k, v in select key, value from jsonb_each(p_content) loop
    if limits ? k then                                                     -- a line of words
      if jsonb_typeof(v) <> 'string' then raise exception 'The part % of the letter must be text.', k; end if;
      s := v #>> '{}';
      lim := (limits ->> k)::int;
      if s !~ '^[^ \t\r\n]+( [^ \t\r\n]+)*$' then raise exception 'The part % of the letter is empty or has stray spaces or line breaks.', k; end if;
      if char_length(s) > lim then raise exception 'The part % of the letter is too long (% letters at most).', k, lim; end if;
      if s !~ printable then raise exception 'The part % of the letter has a character that cannot be printed in the letter.', k; end if;
    elsif k = any(past_dates) or k = 'review_date' then                    -- a date
      if jsonb_typeof(v) <> 'string' or (v #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'The date % is not a date.', k; end if;
      begin d := (v #>> '{}')::date; exception when others then raise exception 'The date % is not a real date.', k; end;
      if to_char(d, 'YYYY-MM-DD') <> (v #>> '{}') then raise exception 'The date % is not a real date.', k; end if;
      if k = 'review_date' then
        if d < p_on or d > (p_on + interval '24 months')::date then raise exception 'The review date must be between the date of the letter and two years after it.'; end if;
      elsif d > p_on or d < date '2000-01-01' then raise exception 'The date % cannot be in the future.', k; end if;
    elsif k = 'delivery' then
      if v #>> '{}' not in ('email', 'hand', 'hand_email') then raise exception 'Choose how the letter is delivered.'; end if;
    elsif k = 'a_basis' then
      if v #>> '{}' not in ('verbal', 'observed') then raise exception 'Choose what the first warning follows.'; end if;
    elsif k = 'r_finding' then
      if v #>> '{}' not in ('inadequate', 'substantiated') then raise exception 'Choose what the Company found.'; end if;
    elsif k = 'ins_how' then
      if v #>> '{}' not in ('refused', 'failed') then raise exception 'Choose whether the instruction was refused or not followed.'; end if;
    elsif k = 'r_days' then
      if jsonb_typeof(v) <> 'number' or (v #>> '{}') !~ '^[0-9]{1,2}$' or (v #>> '{}')::int not between 1 and 30 then raise exception 'The days to respond must be a whole number from 1 to 30.'; end if;
    elsif k in ('att_not', 'support') then                                 -- a list of ticks
      if jsonb_typeof(v) <> 'array' or jsonb_array_length(v) = 0 then raise exception 'Tick at least one choice for %.', k; end if;
      seen := array[]::text[];
      for el in select jsonb_array_elements_text(v) loop
        if not (el = any(case when k = 'att_not' then array['notify', 'reason', 'documentation'] else array['coaching', 'training', 'checkins'] end)) then
          raise exception 'The choice % is not one of the choices for %.', el, k;
        end if;
        if el = any(seen) then raise exception 'The choice % is ticked twice.', el; end if;
        seen := seen || el;
      end loop;
    else
      raise exception 'The warning letter has a part the system does not know: %.', k;
    end if;
  end loop;
end $$;

-- how far a member's warnings have got: 0 none in force, 1 / 2 / 3 the highest level in force (not withdrawn, and still inside its months)
create or replace function public.warning_standing(p_member uuid, p_on date default null)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(max(level), 0)::int from public.warning_letters
  where member_id = p_member and withdrawn_at is null and valid_until >= coalesce(p_on, public.kenya_today())
$$;

-- ---- who may create a letter, and what the database writes itself ------------------------------------------------------------
create or replace function public.warning_letter_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today_ke date := public.kenya_today(); p record; n int; standing int;
begin
  if me is not null then
    if not public.is_director() then raise exception 'Only the Director can issue a warning letter.'; end if;
    if new.member_id is null then raise exception 'Choose who the warning letter is for.'; end if;
    if new.member_id = me then raise exception 'You cannot issue a warning letter to yourself.'; end if;
    -- these are the database's to write, whatever the browser sent
    new.issued_by := me; new.issued_at := now(); new.letter_date := today_ke;
    new.viewed_at := null; new.withdrawn_at := null; new.withdrawn_by := null; new.withdraw_reason := null;
    new.emailed_at := null; new.email_to := null; new.email_error := null; new.email_attempts := 0;
    new.ref_year := null; new.ref_no := null;
  end if;
  if new.letter_date is null then new.letter_date := today_ke; end if;
  if new.member_id is not null then
    select * into p from public.profiles where id = new.member_id;
    if not found then raise exception 'That person is not in the system.'; end if;
    if me is not null or new.member_name is null then
      new.member_name := left(p.full_name, 80); new.member_department := p.department; new.member_number := left(p.employee_number, 30);
    end if;
  end if;
  if me is not null then
    standing := public.warning_standing(new.member_id, new.letter_date);
    if standing >= 3 then raise exception 'This person already has a final (third) warning in force. No further warning letter can be issued.'; end if;
    if new.level <= standing then
      raise exception 'This person already has a % warning letter in force. A new letter must be a higher warning.', case standing when 1 then 'first' else 'second' end;
    end if;
  end if;
  perform public.warning_letter_check(new.level, new.nature, new.months, new.content, new.letter_date);
  if new.ref_year is null then new.ref_year := extract(year from new.letter_date)::int; end if;
  if new.ref_no is null then
    insert into public.warning_letter_counters as c (ref_year, last_no) values (new.ref_year, 1)
      on conflict (ref_year) do update set last_no = c.last_no + 1
      returning last_no into n;
    new.ref_no := n;
  else
    -- a number written by hand (the SQL editor): the counter moves past it so the next letter cannot clash
    insert into public.warning_letter_counters as c (ref_year, last_no) values (new.ref_year, new.ref_no)
      on conflict (ref_year) do update set last_no = greatest(c.last_no, new.ref_no);
  end if;
  return new;
end $$;
drop trigger if exists trg_warning_letter_before_insert on public.warning_letters;
create trigger trg_warning_letter_before_insert before insert on public.warning_letters
  for each row execute function public.warning_letter_before_insert();

-- ---- a letter cannot be edited or deleted -------------------------------------------------------------------------------------
-- Nobody signed in can change or remove a letter. The only changes are the two below (each sets the flag for its own statement) and
-- the server's own work: the email result (written with the server key, which is not a signed-in person) and the clean-up that
-- clears the link to a person whose account was deleted. The SQL editor can still correct a genuine mistake.
create or replace function public.warning_letter_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'A warning letter cannot be changed or removed.'; end if;
  if current_setting('sns.warning_letter_change', true) is distinct from 'ok' then raise exception 'A warning letter cannot be changed or removed.'; end if;
  -- (valid_until is worked out from letter_date and months after this check, so it is not compared; those two are)
  if (to_jsonb(new) - 'viewed_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason' - 'valid_until')
     is distinct from (to_jsonb(old) - 'viewed_at' - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason' - 'valid_until') then
    raise exception 'A warning letter cannot be changed or removed.';
  end if;
  return new;
end $$;
drop trigger if exists trg_warning_letter_locked on public.warning_letters;
create trigger trg_warning_letter_locked before update or delete on public.warning_letters
  for each row execute function public.warning_letter_locked();

-- The member opening their letter: remembers the FIRST time (a later opening changes nothing) and answers with it.
create or replace function public.mark_warning_letter_viewed(p_id bigint)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v timestamptz;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  perform set_config('sns.warning_letter_change', 'ok', true);
  update public.warning_letters set viewed_at = now() where id = p_id and member_id = me and viewed_at is null returning viewed_at into v;
  perform set_config('sns.warning_letter_change', '', true);
  if v is null then select viewed_at into v from public.warning_letters where id = p_id and member_id = me; end if;
  return v;
end $$;

-- The Director withdrawing a letter (issued by mistake, for example). It stays in the profile, marked as withdrawn, and no longer counts.
create or replace function public.withdraw_warning_letter(p_id bigint, p_reason text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r text; v timestamptz;
begin
  if me is null or not public.is_director() then raise exception 'Only the Director can withdraw a warning letter.'; end if;
  r := nullif(regexp_replace(regexp_replace(coalesce(p_reason, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
  if r is null or char_length(r) < 5 then raise exception 'Say why the letter is being withdrawn (at least 5 letters).'; end if;
  if char_length(r) > 300 then raise exception 'Please keep the reason to 300 letters or fewer.'; end if;
  perform set_config('sns.warning_letter_change', 'ok', true);
  update public.warning_letters set withdrawn_at = now(), withdrawn_by = me, withdraw_reason = r
    where id = p_id and withdrawn_at is null returning withdrawn_at into v;
  perform set_config('sns.warning_letter_change', '', true);
  if v is null then raise exception 'This letter is already withdrawn, or it does not exist.'; end if;
  return v;
end $$;

revoke all on function public.kenya_today() from public, anon;
grant execute on function public.kenya_today() to authenticated, service_role;
revoke all on function public.warning_letter_check(int, text, int, jsonb, date) from public, anon, authenticated;
grant execute on function public.warning_letter_check(int, text, int, jsonb, date) to service_role;
revoke all on function public.warning_standing(uuid, date) from public, anon, authenticated;
grant execute on function public.warning_standing(uuid, date) to service_role;
revoke all on function public.warning_letter_before_insert() from public, anon, authenticated;
revoke all on function public.warning_letter_locked() from public, anon, authenticated;
revoke all on function public.mark_warning_letter_viewed(bigint) from public, anon;
grant execute on function public.mark_warning_letter_viewed(bigint) to authenticated;
revoke all on function public.withdraw_warning_letter(bigint, text) from public, anon;
grant execute on function public.withdraw_warning_letter(bigint, text) to authenticated;

-- The server (with its own key, never a signed-in person) writes down what happened to the email of a letter: when it went and to whom, or why it did
-- not. It counts the tries, so a second "send again" is a second try.
create or replace function public.record_warning_letter_email(p_id bigint, p_to text, p_error text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then raise exception 'Only the server records the email of a warning letter.'; end if;
  update public.warning_letters set
    emailed_at     = case when p_error is null then now() else emailed_at end,
    email_to       = coalesce(nullif(left(p_to, 200), ''), email_to),
    email_error    = case when p_error is null then null else left(p_error, 400) end,
    email_attempts = email_attempts + 1
  where id = p_id;
end $$;
revoke all on function public.record_warning_letter_email(bigint, text, text) from public, anon, authenticated;
grant execute on function public.record_warning_letter_email(bigint, text, text) to service_role;

-- a letter issued (or opened, or withdrawn) shows up for the person it concerns without a reload (the screen still works without this)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'warning_letters') then
    alter publication supabase_realtime add table public.warning_letters;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 56 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   Communications (the Director's "Warning letters" section becomes "Communications", and every member gets a Communications tab)
--      * Seven kinds: official letters, internal memos, notices and announcements, circulars, management directives, other official
--        documents (only the Director can send these six) and news and updates (any admin can post these). A warning letter is still
--        issued from the member's page and stays in its own table (update 55); it shows beside the official letters in the Communications
--        list.
--      * New table public.communications: the paper itself (the kind, the subject, the message, who signs it), who it was sent to
--        (everybody, one department, or chosen people), who sent it and when. The six official kinds get a reference number
--        (SNS/LET/2026/001, SNS/MEMO/..., SNS/NOT/..., SNS/CIR/..., SNS/DIR/..., SNS/DOC/...), one counter for each kind and year, so no
--        two papers of a kind can share a number; news has no number.
--      * New table public.communication_recipients: one row for each person a paper was sent to, with the moment they first opened
--        it. This is what makes the unread badge and the notice in the member's portal, and what tells the Director who has read it.
--      * Nothing is written directly into these tables. Three functions do it, each checking who is asking:
--          issue_communication     sends a paper (the Director for the six official kinds, any admin for news). The database checks every
--                                  word again, writes the date, the number, the sender's name and the list of people it goes to.
--          mark_communication_viewed   the person opening a paper (remembers the first time only).
--          withdraw_communication  takes a paper back with a reason (the Director any paper, an admin their own news). It stays in the
--                                  list, marked as withdrawn, and the reason is shown.
--      * A paper that has been sent can never be edited or deleted by anyone signed in (no update rule, no delete rule, and a trigger
--        that refuses it as well). The SQL editor can still correct a genuine mistake.
--      * Who can read what: a person reads the papers sent to them and the ones they sent; the Director reads every paper and who
--        opened it. Other admins read news and what was sent to them, not other people's letters.
--      * News and updates are seen live: a paper sent to a person appears for them without a reload (the screen still works without it).
--
--   No other database change: the job title list in the warning letter form, the new letterhead, the page layout, the note about the
--   router on receipts and the four tabs of the portal are all in the app.
--
--   Needs update 55 (and everything before it).
-- ============================================================================

-- ---- the numbers: one counter for each kind of paper and year -----------------------------------------------------------------
create table if not exists public.communication_counters (
  kind     text not null,
  ref_year int  not null,
  last_no  int  not null default 0,
  primary key (kind, ref_year)
);
alter table public.communication_counters enable row level security;
revoke all on public.communication_counters from anon, authenticated;
-- (no rule at all: only the function below, which runs with the owner's rights, touches it)

-- ---- the papers ---------------------------------------------------------------------------------------------------------------
create table if not exists public.communications (
  id              bigint generated always as identity primary key,
  kind            text not null check (kind in ('letter', 'memo', 'notice', 'circular', 'directive', 'document', 'news')),
  title           text not null check (char_length(title) between 3 and 150),
  body            text not null check (char_length(body) between 1 and 8000),
  audience        text not null check (audience in ('all', 'department', 'members')),
  department      text check (department is null or department in ('sales', 'technical', 'admin')),
  addressee       text not null check (char_length(addressee) between 1 and 400),     -- who it is addressed to, as printed (written when it is sent)
  ref_year        int,
  ref_no          int check (ref_no is null or ref_no > 0),
  letter_date     date not null,
  sign_name       text,
  sign_title      text,
  issued_by       uuid references public.profiles(id) on delete set null,
  issued_by_name  text not null check (char_length(issued_by_name) > 0),
  issued_at       timestamptz not null default now(),
  recipient_count int not null default 0 check (recipient_count >= 0),
  withdrawn_at    timestamptz,
  withdrawn_by    uuid references public.profiles(id) on delete set null,
  withdraw_reason text,
  constraint communications_department_whole check ((audience = 'department') = (department is not null)),
  constraint communications_number_whole check ((kind = 'news') = (ref_no is null) and (ref_no is null) = (ref_year is null)),
  constraint communications_signed check (kind = 'news' or (sign_name is not null and sign_title is not null)),
  constraint communications_withdrawn_whole check ((withdrawn_at is null) = (withdraw_reason is null))
);
create unique index if not exists communications_ref_unique on public.communications (kind, ref_year, ref_no) where ref_no is not null;
create index if not exists communications_issued_idx on public.communications (issued_at desc);

create table if not exists public.communication_recipients (
  id               bigint generated always as identity primary key,
  communication_id bigint not null references public.communications(id) on delete cascade,
  member_id        uuid   not null references public.profiles(id) on delete cascade,
  member_name      text   not null,
  viewed_at        timestamptz,
  constraint communication_recipients_once unique (communication_id, member_id)
);
create index if not exists communication_recipients_member_idx on public.communication_recipients (member_id, communication_id);

-- Two questions the rules below ask about the other table. They are functions that run with the owner's rights, so that the rule on one table
-- does not have to read the other table through its own rule (which would never end).
create or replace function public.communication_is_mine(p_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.communication_recipients r where r.communication_id = p_id and r.member_id = auth.uid())
$$;
create or replace function public.communication_issued_by_me(p_id bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.communications c where c.id = p_id and c.issued_by = auth.uid())
$$;

alter table public.communications enable row level security;
alter table public.communication_recipients enable row level security;
-- least privilege, whatever the project hands out by default: a signed-in person can read (the rules below say whose); nothing is written directly
revoke all on public.communications from anon, authenticated;
revoke all on public.communication_recipients from anon, authenticated;
grant select on public.communications to authenticated;
grant select on public.communication_recipients to authenticated;
grant select on public.communications to service_role;
grant select on public.communication_recipients to service_role;
drop policy if exists "comm_select" on public.communications;
create policy "comm_select" on public.communications for select
  using (public.is_director() or issued_by = auth.uid() or public.communication_is_mine(id));
drop policy if exists "comm_recipients_select" on public.communication_recipients;
create policy "comm_recipients_select" on public.communication_recipients for select
  using (member_id = auth.uid() or public.is_director() or public.communication_issued_by_me(communication_id));
-- (there is deliberately no insert, update or delete rule: papers are written and changed only by the functions below)

-- ---- what makes a paper valid ----------------------------------------------------------------------------------------------------
-- The words of a paper. Returns the cleaned title and message through the two OUT values; raises, in plain words, when anything is wrong.
-- The limits are the same as in src/lib/communications.js (the tests compare the two).
create or replace function public.communication_clean(p_kind text, p_title text, p_body text, p_sign_name text, p_sign_title text,
                                                      out c_title text, out c_body text, out c_sign_name text, out c_sign_title text)
language plpgsql immutable set search_path = public as $$
declare
  limits constant jsonb := '{"title": 150, "body": 8000, "lines": 150, "sign_name": 60, "sign_title": 80}'::jsonb;
  -- a printed paper shows what the font has: the printable ASCII, Latin-1 and the extra characters of Windows-1252 (curly quotes, dashes, the euro sign ...)
  printable constant text := '^[\u0020-\u007e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$';
  printable_body constant text := '^[\n\u0020-\u007e\u00a0-\u00ff\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178]*$';
  formal boolean := p_kind <> 'news';
begin
  -- the subject: one line, single spaces
  c_title := nullif(regexp_replace(regexp_replace(coalesce(p_title, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
  if c_title is null then raise exception 'Write the subject.'; end if;
  if char_length(c_title) < 3 then raise exception 'The subject is too short (3 letters at least).'; end if;
  if char_length(c_title) > (limits ->> 'title')::int then raise exception 'The subject is too long (% letters at most).', (limits ->> 'title')::int; end if;

  -- the message: line breaks as \n, no spaces at the start or the end of a line, no more than one blank line in a row, nothing blank at either end
  c_body := regexp_replace(coalesce(p_body, ''), '\r\n?', E'\n', 'g');
  c_body := regexp_replace(c_body, '[ \t]+(\n|$)', '\1', 'g');
  c_body := regexp_replace(c_body, '(^|\n)[ \t]+', '\1', 'g');
  c_body := regexp_replace(c_body, '\n{3,}', E'\n\n', 'g');
  c_body := regexp_replace(c_body, '^\n+|\n+$', '', 'g');
  if c_body = '' then raise exception 'Write the message.'; end if;
  if char_length(c_body) > (limits ->> 'body')::int then raise exception 'The message is too long (% letters at most).', (limits ->> 'body')::int; end if;
  if char_length(c_body) - char_length(replace(c_body, E'\n', '')) + 1 > (limits ->> 'lines')::int then
    raise exception 'The message has too many lines (% at most).', (limits ->> 'lines')::int;
  end if;
  if formal then
    if c_title !~ printable then raise exception 'The subject has a character that cannot be printed in the paper.'; end if;
    if c_body !~ printable_body then raise exception 'The message has a character that cannot be printed in the paper.'; end if;
  else
    if c_title ~ '[\u0001-\u001f\u007f]' or c_body ~ '[\u0001-\u0009\u000b-\u001f\u007f]' then raise exception 'The news has a character that cannot be shown.'; end if;
  end if;

  if formal then
    c_sign_name := nullif(regexp_replace(regexp_replace(coalesce(p_sign_name, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
    c_sign_title := nullif(regexp_replace(regexp_replace(coalesce(p_sign_title, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
    if c_sign_name is null then raise exception 'Write the name of the person who signs.'; end if;
    if c_sign_title is null then raise exception 'Write the title of the person who signs.'; end if;
    if char_length(c_sign_name) > (limits ->> 'sign_name')::int then raise exception 'The name of the person who signs is too long (% letters at most).', (limits ->> 'sign_name')::int; end if;
    if char_length(c_sign_title) > (limits ->> 'sign_title')::int then raise exception 'The title of the person who signs is too long (% letters at most).', (limits ->> 'sign_title')::int; end if;
    if c_sign_name !~ printable or c_sign_title !~ printable then raise exception 'The signature has a character that cannot be printed in the paper.'; end if;
  else
    c_sign_name := null; c_sign_title := null;
  end if;
end $$;

-- ---- sending a paper ---------------------------------------------------------------------------------------------------------------
create or replace function public.issue_communication(p_kind text, p_title text, p_body text, p_audience text, p_department text, p_members uuid[],
                                                      p_sign_name text, p_sign_title text)
returns public.communications language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); mp record; today_ke date := public.kenya_today();
  cl record; lp record; ids uuid[]; found_n int; n int; y int; addr text; dept_name text; made public.communications;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into mp from public.profiles where id = me;
  if not found then raise exception 'Please sign in again.'; end if;
  if p_kind is null or p_kind not in ('letter', 'memo', 'notice', 'circular', 'directive', 'document', 'news') then raise exception 'Choose what you are sending.'; end if;
  if p_kind = 'news' then
    if not public.is_admin() then raise exception 'Only an admin can post news and updates.'; end if;
  elsif not public.is_director() then
    raise exception 'Only the Director can send official letters, memos, notices, circulars, directives and other official documents.';
  end if;

  select * into cl from public.communication_clean(p_kind, p_title, p_body, p_sign_name, p_sign_title);

  -- who it goes to
  if p_audience is null or p_audience not in ('all', 'department', 'members') then raise exception 'Choose who it is for.'; end if;
  if p_kind = 'letter' and p_audience <> 'members' then raise exception 'An official letter is written to one person.'; end if;
  if p_audience = 'all' then
    select coalesce(array_agg(id order by full_name), array[]::uuid[]) into ids from public.profiles where id <> me;
  elsif p_audience = 'department' then
    if p_department is null or p_department not in ('sales', 'technical', 'admin') then raise exception 'Choose the department.'; end if;
    select coalesce(array_agg(id order by full_name), array[]::uuid[]) into ids from public.profiles where id <> me and department = p_department;
  else
    if p_department is not null then raise exception 'A department can only be chosen when the paper is for a department.'; end if;
    select coalesce(array_agg(distinct m), array[]::uuid[]) into ids from unnest(coalesce(p_members, array[]::uuid[])) as m;
    if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'Choose who it is for.'; end if;
    if me = any(ids) then raise exception 'You cannot send a paper to yourself.'; end if;
    select count(*) into found_n from public.profiles where id = any(ids);
    if found_n <> array_length(ids, 1) then raise exception 'That person is not in the system.'; end if;
    if p_kind = 'letter' and array_length(ids, 1) <> 1 then raise exception 'An official letter is written to one person.'; end if;
  end if;
  if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'There is nobody to send it to.'; end if;

  -- who it is addressed to, as it is printed: the person (a letter), everybody, a department, or the names
  dept_name := case p_department when 'sales' then 'Sales & Marketing' when 'technical' then 'Technical' else 'Admin' end;
  if p_kind = 'letter' then
    select p.full_name, nullif(btrim(coalesce(p.title, '')), '') as title, p.department into lp from public.profiles p where p.id = ids[1];
    addr := left(lp.full_name, 80) || E'\n' || coalesce(lp.title || ', ', '')
            || case lp.department when 'sales' then 'Sales & Marketing' when 'technical' then 'Technical' else 'Admin' end || ' Department';
  elsif p_audience = 'all' then addr := 'All staff';
  elsif p_audience = 'department' then addr := 'All staff, ' || dept_name || ' Department';
  elsif array_length(ids, 1) <= 4 then
    select string_agg(left(p.full_name, 80), ', ' order by p.full_name) into addr from public.profiles p where p.id = any(ids);
  else addr := 'Selected staff (' || array_length(ids, 1) || ' people)';
  end if;

  -- the number (the six official kinds only)
  if p_kind <> 'news' then
    y := extract(year from today_ke)::int;
    -- (the counter moves past any number the SQL editor wrote by hand, so the next paper cannot clash with it)
    insert into public.communication_counters as c (kind, ref_year, last_no)
      values (p_kind, y, coalesce((select max(m.ref_no) from public.communications m where m.kind = p_kind and m.ref_year = y), 0) + 1)
      on conflict (kind, ref_year) do update
        set last_no = greatest(c.last_no, coalesce((select max(m.ref_no) from public.communications m where m.kind = p_kind and m.ref_year = y), 0)) + 1
      returning last_no into n;
  end if;

  insert into public.communications (kind, title, body, audience, department, addressee, ref_year, ref_no, letter_date, sign_name, sign_title, issued_by, issued_by_name, issued_at, recipient_count)
  values (p_kind, cl.c_title, cl.c_body, p_audience, case when p_audience = 'department' then p_department end, addr, y, n, today_ke, cl.c_sign_name, cl.c_sign_title,
          me, left(mp.full_name, 80), now(), array_length(ids, 1))
  returning * into made;
  insert into public.communication_recipients (communication_id, member_id, member_name)
    select made.id, p.id, left(p.full_name, 80) from public.profiles p where p.id = any(ids);
  return made;
end $$;

-- ---- a paper cannot be edited or deleted ---------------------------------------------------------------------------------------------
-- Nobody signed in can change or remove a paper or a recipient row. The only changes are the two below (each sets the flag for its own statement)
-- and the clean-up that clears the link to a person whose account was deleted. The SQL editor can still correct a genuine mistake.
create or replace function public.communication_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' or current_setting('sns.communication_change', true) is distinct from 'ok' then raise exception 'A paper that has been sent cannot be changed or removed.'; end if;
  if tg_table_name = 'communications' then
    if (to_jsonb(new) - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason') is distinct from (to_jsonb(old) - 'withdrawn_at' - 'withdrawn_by' - 'withdraw_reason') then
      raise exception 'A paper that has been sent cannot be changed or removed.';
    end if;
  elsif (to_jsonb(new) - 'viewed_at') is distinct from (to_jsonb(old) - 'viewed_at') then
    raise exception 'A paper that has been sent cannot be changed or removed.';
  end if;
  return new;
end $$;
drop trigger if exists trg_communication_locked on public.communications;
create trigger trg_communication_locked before update or delete on public.communications
  for each row execute function public.communication_locked();
drop trigger if exists trg_communication_recipient_locked on public.communication_recipients;
create trigger trg_communication_recipient_locked before update or delete on public.communication_recipients
  for each row execute function public.communication_locked();

-- The person opening a paper: remembers the FIRST time (a later opening changes nothing) and answers with it.
create or replace function public.mark_communication_viewed(p_id bigint)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v timestamptz;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  perform set_config('sns.communication_change', 'ok', true);
  update public.communication_recipients set viewed_at = now() where communication_id = p_id and member_id = me and viewed_at is null returning viewed_at into v;
  perform set_config('sns.communication_change', '', true);
  if v is null then select viewed_at into v from public.communication_recipients where communication_id = p_id and member_id = me; end if;
  return v;
end $$;

-- Taking a paper back (sent by mistake, for example): the Director any paper, an admin their own news. It stays in the list, marked as withdrawn, with the reason.
create or replace function public.withdraw_communication(p_id bigint, p_reason text)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c record; r text; v timestamptz;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into c from public.communications where id = p_id;
  if not found then raise exception 'This paper is already withdrawn, or it does not exist.'; end if;
  if not (public.is_director() or (c.kind = 'news' and c.issued_by = me and public.is_admin())) then
    raise exception 'Only the Director can withdraw this paper.';
  end if;
  r := nullif(regexp_replace(regexp_replace(coalesce(p_reason, ''), '^[ \t\r\n]+|[ \t\r\n]+$', '', 'g'), '[ \t\r\n]+', ' ', 'g'), '');
  if r is null or char_length(r) < 5 then raise exception 'Say why the paper is being withdrawn (at least 5 letters).'; end if;
  if char_length(r) > 300 then raise exception 'Please keep the reason to 300 letters or fewer.'; end if;
  perform set_config('sns.communication_change', 'ok', true);
  update public.communications set withdrawn_at = now(), withdrawn_by = me, withdraw_reason = r where id = p_id and withdrawn_at is null returning withdrawn_at into v;
  perform set_config('sns.communication_change', '', true);
  if v is null then raise exception 'This paper is already withdrawn, or it does not exist.'; end if;
  return v;
end $$;

revoke all on function public.communication_is_mine(bigint) from public, anon;
grant execute on function public.communication_is_mine(bigint) to authenticated, service_role;
revoke all on function public.communication_issued_by_me(bigint) from public, anon;
grant execute on function public.communication_issued_by_me(bigint) to authenticated, service_role;
revoke all on function public.communication_clean(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.communication_clean(text, text, text, text, text) to service_role;
revoke all on function public.issue_communication(text, text, text, text, text, uuid[], text, text) from public, anon;
grant execute on function public.issue_communication(text, text, text, text, text, uuid[], text, text) to authenticated;
revoke all on function public.communication_locked() from public, anon, authenticated;
revoke all on function public.mark_communication_viewed(bigint) from public, anon;
grant execute on function public.mark_communication_viewed(bigint) to authenticated;
revoke all on function public.withdraw_communication(bigint, text) from public, anon;
grant execute on function public.withdraw_communication(bigint, text) to authenticated;

-- a paper sent to (or opened by, or withdrawn for) a person shows up for them without a reload (the screen still works without this)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'communications') then
      alter publication supabase_realtime add table public.communications;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'communication_recipients') then
      alter publication supabase_realtime add table public.communication_recipients;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 57 -- safe to run more than once. Run it BEFORE deploying the new code.
--
--   1. Receipts      customer_receipts gets one more column, account_expired: the tick the admin makes when sending a receipt to say that the customer's
--                    subscription had expired when they paid. Only then does the receipt carry the line about switching the router off and on.
--   2. News photo    Any admin can add ONE photo (a JPEG of 400 KB at the most) to a news post.
--                      * communications.has_photo: says that a paper has a photo.
--                      * communication_photos: the picture itself, in its own table (read by whoever can read the paper, written only by
--                        issue_communication, never changed or deleted afterwards).
--                      * communication_photo_problem(): the rules for a picture, written once (the app has the same rules).
--                      * issue_communication gets a ninth value, p_photo (news only); the old eight-value one is dropped.
--   3. Job titles    Every member now has a job title, chosen from a shared list.
--                      * job_titles: the list. It starts with ICT Support & Network Officer, Office Administrator / Secretary, Fiber Technician and
--                        Sales & Marketing Representative; "Managing Director" is in it too, reserved for the Director (SNS001).
--                      * Existing members are given their titles once: SNS001 Managing Director, SNS002 ICT Support & Network Officer, the Sales &
--                        Marketing department Sales & Marketing Representative, the Technical department Fiber Technician.
--                      * A person who types a title that is not on the list ("Other") adds it for the next person (trigger job_title_rules).
--                      * job_title_choices(): the list the sign-up page and the profile show (it answers before anyone has signed in).
--                      * profile_missing_fields() now also asks for the title (the 13th field, after the contact number), so a member without
--                        one is asked to choose one before filing a job.
--
--   No other database change: the 2-page limit on a warning letter, the collapsing Communications in the members' portal and the official
--   WhatsApp number are all in the app and its guides.
--
--   Needs update 56 (and everything before it). Run the updates in the order they were made. If you ever run update 56 again after this one, run this
--   one again straight after it: update 56 puts back the older eight-value issue_communication, and this update removes it.
-- ============================================================================

-- ============================================================================
-- 1. RECEIPTS: did the customer's subscription have expired when they paid?
-- ============================================================================
-- The admin ticks "The subscription had expired" when sending a receipt. The receipt then carries the line about switching the router off and
-- on; without the tick it does not. The tick is kept with the receipt, so a copy made again later says what the first one said. A receipt sent
-- before this update has no tick (false). Nobody can change it afterwards: receipts cannot be updated (update 48).
alter table public.customer_receipts add column if not exists account_expired boolean not null default false;

-- ============================================================================
-- 2. NEWS: an optional photo
-- ============================================================================
-- Any admin who posts news can add ONE photo to it. The app shrinks the photo to a JPEG of about 300 KB and sends it with the news; it is kept here, in its
-- own table, so that the list of papers (which is read all the time and arrives live) never carries a picture. The news opens with its photo when it is opened.
--   * communications.has_photo says that a paper has a photo (so the list can show a "Photo" mark without reading the picture).
--   * communication_photos holds the picture, as text ("data:image/jpeg;base64,..."), one row for a paper. A person can read the photo of a paper they can
--     read (the people it was sent to, the person who sent it, the Director); nobody can write to the table directly, and a photo that has been posted can
--     never be changed or deleted by anyone signed in (the SQL editor can still correct a genuine mistake).
--   * issue_communication takes one more value, p_photo (news only). It checks the picture again (communication_photo_problem) and writes the paper, its
--     recipients and its photo in one step, so a post never exists without the photo it was sent with.
alter table public.communications add column if not exists has_photo boolean not null default false;

-- Is this a picture the database will keep? '' when it is, otherwise the sentence to show. A JPEG (it starts FF D8 FF and ends FF D9) written as plain base64
-- text, 400,000 bytes at the most. src/lib/newsPhoto.js has the same rules (photoProblem); the tests compare the two.
create or replace function public.communication_photo_problem(p_photo text)
returns text language plpgsql immutable set search_path = public as $$
declare
  prefix    constant text := 'data:image/jpeg;base64,';
  max_bytes constant int  := 400000;
  max_chars constant int  := ((400000 + 2) / 3) * 4;
  b64 text; raw bytea; n int;
begin
  if p_photo is null or left(p_photo, char_length(prefix)) <> prefix then return 'The photo must be a JPEG picture.'; end if;
  b64 := substr(p_photo, char_length(prefix) + 1);
  if char_length(b64) > max_chars then return 'The photo is too large (400 KB at most). Choose a smaller picture.'; end if;
  if char_length(b64) < 8 or char_length(b64) % 4 <> 0 or b64 !~ '^[A-Za-z0-9+/]+={0,2}$' then return 'The photo is not a picture that can be kept. Choose it again.'; end if;
  begin
    raw := decode(b64, 'base64');
  exception when others then
    return 'The photo is not a picture that can be kept. Choose it again.';
  end;
  n := length(raw);
  if n < 100 or get_byte(raw, 0) <> 255 or get_byte(raw, 1) <> 216 or get_byte(raw, 2) <> 255 or get_byte(raw, n - 2) <> 255 or get_byte(raw, n - 1) <> 217 then
    return 'The photo is not a picture that can be kept. Choose it again.';
  end if;
  if n > max_bytes then return 'The photo is too large (400 KB at most). Choose a smaller picture.'; end if;
  return '';
end $$;

create table if not exists public.communication_photos (
  communication_id bigint primary key references public.communications(id) on delete cascade,
  photo            text not null,
  constraint communication_photos_valid check (public.communication_photo_problem(photo) = '')
);

alter table public.communication_photos enable row level security;
-- least privilege, whatever the project hands out by default: a signed-in person can read (the rule below says whose); nothing is written directly
revoke all on public.communication_photos from anon, authenticated;
grant select on public.communication_photos to authenticated;
grant select on public.communication_photos to service_role;
drop policy if exists "comm_photos_select" on public.communication_photos;
create policy "comm_photos_select" on public.communication_photos for select
  using (exists (select 1 from public.communications c where c.id = communication_photos.communication_id));
-- (the subquery reads the papers through THEIR rule, so a photo can be read by exactly the people who can read its paper;
--  there is deliberately no insert, update or delete rule: a photo is written only by issue_communication)

-- A photo that has been posted cannot be changed or removed by anyone signed in. The SQL editor (nobody signed in) can still correct a genuine mistake.
create or replace function public.communication_photo_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'A photo that has been posted cannot be changed or removed.';
end $$;
drop trigger if exists trg_communication_photo_locked on public.communication_photos;
create trigger trg_communication_photo_locked before update or delete on public.communication_photos
  for each row execute function public.communication_photo_locked();

-- ---- sending a paper, now with an optional photo --------------------------------------------------------------------------------------
-- The function has one more value, so the old one is dropped first: two functions with the same name would make every call ambiguous.
drop function if exists public.issue_communication(text, text, text, text, text, uuid[], text, text);
create or replace function public.issue_communication(p_kind text, p_title text, p_body text, p_audience text, p_department text, p_members uuid[],
                                                      p_sign_name text, p_sign_title text, p_photo text default null)
returns public.communications language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); mp record; today_ke date := public.kenya_today();
  cl record; lp record; ids uuid[]; found_n int; n int; y int; addr text; dept_name text; made public.communications; photo_why text;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into mp from public.profiles where id = me;
  if not found then raise exception 'Please sign in again.'; end if;
  if p_kind is null or p_kind not in ('letter', 'memo', 'notice', 'circular', 'directive', 'document', 'news') then raise exception 'Choose what you are sending.'; end if;
  if p_kind = 'news' then
    if not public.is_admin() then raise exception 'Only an admin can post news and updates.'; end if;
  elsif not public.is_director() then
    raise exception 'Only the Director can send official letters, memos, notices, circulars, directives and other official documents.';
  end if;

  select * into cl from public.communication_clean(p_kind, p_title, p_body, p_sign_name, p_sign_title);

  -- the photo (update 57): news only, optional; a JPEG of at most 400 KB (the app shrinks every photo to about 300 KB before it is sent)
  p_photo := nullif(p_photo, '');
  if p_photo is not null then
    if p_kind <> 'news' then raise exception 'Only news and updates can have a photo.'; end if;
    photo_why := public.communication_photo_problem(p_photo);
    if photo_why <> '' then raise exception '%', photo_why; end if;
  end if;

  -- who it goes to
  if p_audience is null or p_audience not in ('all', 'department', 'members') then raise exception 'Choose who it is for.'; end if;
  if p_kind = 'letter' and p_audience <> 'members' then raise exception 'An official letter is written to one person.'; end if;
  if p_audience = 'all' then
    select coalesce(array_agg(id order by full_name), array[]::uuid[]) into ids from public.profiles where id <> me;
  elsif p_audience = 'department' then
    if p_department is null or p_department not in ('sales', 'technical', 'admin') then raise exception 'Choose the department.'; end if;
    select coalesce(array_agg(id order by full_name), array[]::uuid[]) into ids from public.profiles where id <> me and department = p_department;
  else
    if p_department is not null then raise exception 'A department can only be chosen when the paper is for a department.'; end if;
    select coalesce(array_agg(distinct m), array[]::uuid[]) into ids from unnest(coalesce(p_members, array[]::uuid[])) as m;
    if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'Choose who it is for.'; end if;
    if me = any(ids) then raise exception 'You cannot send a paper to yourself.'; end if;
    select count(*) into found_n from public.profiles where id = any(ids);
    if found_n <> array_length(ids, 1) then raise exception 'That person is not in the system.'; end if;
    if p_kind = 'letter' and array_length(ids, 1) <> 1 then raise exception 'An official letter is written to one person.'; end if;
  end if;
  if coalesce(array_length(ids, 1), 0) = 0 then raise exception 'There is nobody to send it to.'; end if;

  -- who it is addressed to, as it is printed: the person (a letter), everybody, a department, or the names
  dept_name := case p_department when 'sales' then 'Sales & Marketing' when 'technical' then 'Technical' else 'Admin' end;
  if p_kind = 'letter' then
    select p.full_name, nullif(btrim(coalesce(p.title, '')), '') as title, p.department into lp from public.profiles p where p.id = ids[1];
    addr := left(lp.full_name, 80) || E'\n' || coalesce(lp.title || ', ', '')
            || case lp.department when 'sales' then 'Sales & Marketing' when 'technical' then 'Technical' else 'Admin' end || ' Department';
  elsif p_audience = 'all' then addr := 'All staff';
  elsif p_audience = 'department' then addr := 'All staff, ' || dept_name || ' Department';
  elsif array_length(ids, 1) <= 4 then
    select string_agg(left(p.full_name, 80), ', ' order by p.full_name) into addr from public.profiles p where p.id = any(ids);
  else addr := 'Selected staff (' || array_length(ids, 1) || ' people)';
  end if;

  -- the number (the six official kinds only)
  if p_kind <> 'news' then
    y := extract(year from today_ke)::int;
    -- (the counter moves past any number the SQL editor wrote by hand, so the next paper cannot clash with it)
    insert into public.communication_counters as c (kind, ref_year, last_no)
      values (p_kind, y, coalesce((select max(m.ref_no) from public.communications m where m.kind = p_kind and m.ref_year = y), 0) + 1)
      on conflict (kind, ref_year) do update
        set last_no = greatest(c.last_no, coalesce((select max(m.ref_no) from public.communications m where m.kind = p_kind and m.ref_year = y), 0)) + 1
      returning last_no into n;
  end if;

  insert into public.communications (kind, title, body, audience, department, addressee, ref_year, ref_no, letter_date, sign_name, sign_title, issued_by, issued_by_name, issued_at, recipient_count, has_photo)
  values (p_kind, cl.c_title, cl.c_body, p_audience, case when p_audience = 'department' then p_department end, addr, y, n, today_ke, cl.c_sign_name, cl.c_sign_title,
          me, left(mp.full_name, 80), now(), array_length(ids, 1), p_photo is not null)
  returning * into made;
  if p_photo is not null then
    insert into public.communication_photos (communication_id, photo) values (made.id, p_photo);
  end if;
  insert into public.communication_recipients (communication_id, member_id, member_name)
    select made.id, p.id, left(p.full_name, 80) from public.profiles p where p.id = any(ids);
  return made;
end $$;

revoke all on function public.communication_photo_problem(text) from public, anon, authenticated;
grant execute on function public.communication_photo_problem(text) to service_role;
revoke all on function public.communication_photo_locked() from public, anon, authenticated;
revoke all on function public.issue_communication(text, text, text, text, text, uuid[], text, text, text) from public, anon;
grant execute on function public.issue_communication(text, text, text, text, text, uuid[], text, text, text) to authenticated;

-- ============================================================================
-- 3. JOB TITLES: a required field of the profile, and a shared list that learns
-- ============================================================================
-- Every member now has a job title, chosen from one shared list when they sign up or fill in their profile.
--   * public.job_titles is the list. It starts with the four titles the company has: ICT Support & Network Officer, Office Administrator / Secretary,
--     Fiber Technician and Sales & Marketing Representative. "Managing Director" is in it too but RESERVED: it is not offered to anybody, and only the
--     Director (employee number SNS001) can hold it.
--   * "Other": a person who types a title that is not in the list adds it. A trigger on profiles tidies the title, keeps one spelling for it (so
--     "fibre technician" and "Fibre Technician" are one title), adds a new title to the list for the next person to sign up, and refuses a title that
--     cannot be right (too short or too long, odd characters, the reserved one, a list that is already full).
--   * The list is read through job_title_choices(), which the sign-up page can call before anyone is signed in (it holds nothing but titles).
--   * Existing members are given the titles the company set, ONCE, when this list is first created: the Sales & Marketing department is
--     "Sales & Marketing Representative", the Technical department is "Fiber Technician", SNS002 is "ICT Support & Network Officer" and SNS001 is
--     "Managing Director" (the two numbers win over the departments). A title a person had already typed that is not one of these is kept for anybody the
--     rules above do not cover.
--   * The title joins the profile fields a member must fill in (profile_missing_fields), so a member without one is asked to choose one before filing a job.
do $$
declare first_run boolean := to_regclass('public.job_titles') is null;
begin
  create table if not exists public.job_titles (
    id         bigint generated always as identity primary key,
    title      text not null check (char_length(title) between 3 and 60),
    reserved   boolean not null default false,
    added_by   uuid,                                          -- who typed it first (no link: it is added while their profile is still being written)
    created_at timestamptz not null default now()
  );
  create unique index if not exists job_titles_title_key on public.job_titles (lower(title));
  insert into public.job_titles (title, reserved) values
    ('ICT Support & Network Officer', false), ('Office Administrator / Secretary', false), ('Fiber Technician', false),
    ('Sales & Marketing Representative', false), ('Managing Director', true)
  on conflict (lower(title)) do nothing;
  if first_run then
    -- the two numbers first, then the departments, each only for people whose title is not already one of the list
    update public.profiles p set title = 'Managing Director'
     where upper(btrim(coalesce(p.employee_number, ''))) = 'SNS001' and not exists (select 1 from public.job_titles j where lower(j.title) = lower(btrim(coalesce(p.title, ''))));
    update public.profiles p set title = 'ICT Support & Network Officer'
     where upper(btrim(coalesce(p.employee_number, ''))) = 'SNS002' and not exists (select 1 from public.job_titles j where lower(j.title) = lower(btrim(coalesce(p.title, ''))));
    update public.profiles p set title = 'Sales & Marketing Representative'
     where p.department = 'sales' and not exists (select 1 from public.job_titles j where lower(j.title) = lower(btrim(coalesce(p.title, ''))));
    update public.profiles p set title = 'Fiber Technician'
     where p.department = 'technical' and not exists (select 1 from public.job_titles j where lower(j.title) = lower(btrim(coalesce(p.title, ''))));
  end if;
end $$;

alter table public.job_titles enable row level security;
revoke all on public.job_titles from anon, authenticated;
grant select on public.job_titles to service_role;
-- (no rule at all: the list is read through job_title_choices() and written only by the trigger below)

-- The titles to offer, in the order they were added (the four of the company first). Nobody has to be signed in: the sign-up page shows them.
create or replace function public.job_title_choices()
returns table (title text) language sql stable security definer set search_path = public as $$
  select j.title from public.job_titles j where not j.reserved order by j.id
$$;

-- What happens when a profile gets a job title (a new person signs up, or a title is changed).
create or replace function public.job_title_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare t text; known record; total int; words text[]; i int;
begin
  if tg_op = 'UPDATE' and new.title is not distinct from old.title then return new; end if;
  -- one line, single spaces
  t := nullif(regexp_replace(btrim(coalesce(new.title, '')), '[ \t\r\n]+', ' ', 'g'), '');
  if t is null then new.title := null; return new; end if;
  if char_length(t) < 3 then raise exception 'The job title is too short (3 letters at least).'; end if;
  if char_length(t) > 60 then raise exception 'The job title is too long (60 letters at most).'; end if;
  if t !~ '^[A-Za-z][A-Za-z0-9 &/,.()''-]*$' or t !~ '[A-Za-z].*[A-Za-z]' then
    raise exception 'The job title can only have letters, numbers, spaces and the signs & / , . ( ) - in it.';
  end if;
  -- the choice "Other" in the list opens a box for the title; the bare word is not a title (the form says the same)
  if lower(t) = 'other' then raise exception 'Type the job title itself, not the word "Other".'; end if;
  -- a title typed in small letters only gets a capital letter on each word ("customer care officer" becomes "Customer Care Officer"); the small joining
  -- words stay small ("Head of Sales"). A title with any capital letter in it is left as typed, so "ICT Officer" stays "ICT Officer".
  if t = lower(t) then
    words := string_to_array(initcap(t), ' ');
    for i in 2 .. coalesce(array_length(words, 1), 0) loop
      if lower(words[i]) in ('and', 'or', 'of', 'the', 'for', 'to', 'in', 'at', 'on', 'a', 'an') then words[i] := lower(words[i]); end if;
    end loop;
    t := array_to_string(words, ' ');
  end if;
  select * into known from public.job_titles where lower(title) = lower(t);
  if found then
    if known.reserved and not (coalesce(new.is_director, false) or upper(btrim(coalesce(new.employee_number, ''))) = 'SNS001') then
      raise exception 'That job title is only for the Managing Director. Choose another one.';
    end if;
    new.title := known.title;                                   -- the spelling the list has
  else
    select count(*) into total from public.job_titles;
    if total >= 60 then raise exception 'The list of job titles is full. Choose one from the list.'; end if;
    insert into public.job_titles (title, added_by) values (t, new.id) on conflict (lower(title)) do nothing;
    select * into known from public.job_titles where lower(title) = lower(t);
    new.title := known.title;
  end if;
  return new;
end $$;
drop trigger if exists trg_job_title_rules on public.profiles;
create trigger trg_job_title_rules before insert or update of title on public.profiles
  for each row execute function public.job_title_rules();

-- ---- the profile fields a member must fill in: the title comes after the contact number (src/lib/profileComplete.js has the same list; a test compares them)
create or replace function public.profile_missing_fields(p_user uuid)
returns text[] language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when coalesce(p.full_name, '')     ~ '^[ \t\r\n]*$' then 'full_name'      end,
    case when coalesce(p.username, '')      ~ '^[ \t\r\n]*$' then 'username'       end,
    case when coalesce(p.contact, '')       ~ '^[ \t\r\n]*$' then 'contact'        end,
    case when coalesce(p.title, '')         ~ '^[ \t\r\n]*$' then 'title'          end,
    case when coalesce(p.gender, '')        ~ '^[ \t\r\n]*$' then 'gender'         end,
    case when p.date_of_birth is null                         then 'date_of_birth'  end,
    case when coalesce(p.id_number, '')     ~ '^[ \t\r\n]*$' then 'id_number'      end,
    case when coalesce(p.kra_pin, '')       ~ '^[ \t\r\n]*$' then 'kra_pin'        end,
    case when coalesce(p.avatar_url, '')    ~ '^[ \t\r\n]*$' then 'avatar'         end,
    case when coalesce(b.bank_name, '')     ~ '^[ \t\r\n]*$' then 'bank_name'      end,
    case when coalesce(b.account_number, '') ~ '^[ \t\r\n]*$' then 'account_number' end,
    case when coalesce(b.account_name, '')  ~ '^[ \t\r\n]*$' then 'account_name'   end,
    case when coalesce(b.branch, '')        ~ '^[ \t\r\n]*$' then 'branch'         end
  ], null)
  from public.profiles p
  left join public.staff_bank_details b on b.member_id = p.id
  where p.id = p_user
$$;

revoke all on function public.job_title_choices() from public;
grant execute on function public.job_title_choices() to anon, authenticated, service_role;
revoke all on function public.job_title_rules() from public, anon, authenticated;
revoke all on function public.profile_missing_fields(uuid) from public, anon, authenticated;
grant execute on function public.profile_missing_fields(uuid) to service_role;

notify pgrst, 'reload schema';

-- ============================================================================
-- UPDATE 59 -- safe to run more than once. Run it BEFORE deploying the new code.
--
-- Signatures on warning letters.
--
--   1. What a signature is   signature_ok(): the rules for a drawn signature, written once (the app has the same numbers, and the tests check the two
--                            against each other). A signature is the pen strokes, not a picture, so it is drawn sharp on the screen and in the PDF.
--   2. Saved signatures      saved_signatures: each person (the Director, an admin, a member) can keep up to 5 signatures to use again on later
--                            letters. Only the owner can see, add or delete their own; nobody else, not even the Director, can read them.
--   3. The letter            warning_letters gets: the Director's signature and when he signed, the date the letter was received, the member's
--                            signature, the date the member says they acknowledged it, and when they sent it.
--                              * The Director must sign to issue a letter (the database refuses an unsigned one from the app).
--                              * A letter issued before this update can be signed afterwards: sign_warning_letter().
--                              * The member signs once to confirm receipt: acknowledge_warning_letter(). The date can be any day from the date the
--                                letter was received up to today, never later. A signature, once given, can never be changed or removed.
--                              * "Date received" is the day the email was first sent (record_warning_letter_email writes it on the first success).
--                                A letter whose email never went counts as received on the day it was issued, and that is fixed the moment the
--                                member acknowledges it. Letters already emailed get their date from the time of their last email.
--
--   Needs update 55 (and everything before it). Run the updates in the order they were made.
-- ============================================================================

-- ============================================================================
-- 1. THE RULES FOR A SIGNATURE
--    { "v": 1, "w": <width>, "h": <height>, "strokes": [ [x1, y1, x2, y2, ...], ... ] }
--    Whole numbers only. Every x is from 0 to w and every y from 0 to h. The width is at most 1200 and the height at most 600. At most 40
--    strokes, each of at least one point (two numbers) and at most 400, and at most 1200 points in all. The ink must reach at least 20 units across
--    or down, so a stray dot or tick is not a signature.
-- ============================================================================
create or replace function public.signature_ok(p jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare
  k text; st jsonb; e jsonb; w int; h int; n int; i int; v int; total int := 0; strokes int;
  minx int := 1000000; maxx int := -1; miny int := 1000000; maxy int := -1;
begin
  if p is null or jsonb_typeof(p) is distinct from 'object' then return false; end if;
  for k in select jsonb_object_keys(p) loop
    if k not in ('v', 'w', 'h', 'strokes') then return false; end if;
  end loop;
  if jsonb_typeof(p -> 'v') is distinct from 'number' or (p ->> 'v') <> '1' then return false; end if;
  if jsonb_typeof(p -> 'w') is distinct from 'number' or (p ->> 'w') !~ '^[0-9]{1,4}$' then return false; end if;
  if jsonb_typeof(p -> 'h') is distinct from 'number' or (p ->> 'h') !~ '^[0-9]{1,4}$' then return false; end if;
  w := (p ->> 'w')::int; h := (p ->> 'h')::int;
  if w < 1 or w > 1200 or h < 1 or h > 600 then return false; end if;
  if jsonb_typeof(p -> 'strokes') is distinct from 'array' then return false; end if;
  strokes := jsonb_array_length(p -> 'strokes');
  if strokes < 1 or strokes > 40 then return false; end if;
  for st in select value from jsonb_array_elements(p -> 'strokes') loop
    if jsonb_typeof(st) is distinct from 'array' then return false; end if;
    n := jsonb_array_length(st);
    if n < 2 or n > 800 or n % 2 <> 0 then return false; end if;
    total := total + n;
    if total > 2400 then return false; end if;
    for i in 0 .. n - 1 loop
      e := st -> i;
      if jsonb_typeof(e) is distinct from 'number' or (e #>> '{}') !~ '^[0-9]{1,4}$' then return false; end if;
      v := (e #>> '{}')::int;
      if i % 2 = 0 then
        if v > w then return false; end if;
        minx := least(minx, v); maxx := greatest(maxx, v);
      else
        if v > h then return false; end if;
        miny := least(miny, v); maxy := greatest(maxy, v);
      end if;
    end loop;
  end loop;
  return greatest(maxx - minx, maxy - miny) >= 20;
end $$;

-- (a CHECK on a table is run with the rights of the person adding the row, so the people who add rows need to be able to run it)
revoke all on function public.signature_ok(jsonb) from public, anon;
grant execute on function public.signature_ok(jsonb) to authenticated, service_role;

-- ============================================================================
-- 2. SAVED SIGNATURES: up to 5 for each person, to use again on later letters
-- ============================================================================
create table if not exists public.saved_signatures (
  id         bigint generated always as identity primary key,
  owner_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  label      text not null default '' check (char_length(label) <= 40),
  signature  jsonb not null check (public.signature_ok(signature)),
  created_at timestamptz not null default now()
);
create index if not exists saved_signatures_owner_idx on public.saved_signatures (owner_id, created_at desc);

alter table public.saved_signatures enable row level security;
-- least privilege, whatever the project hands out by default: a signed-in person can read, add and delete their own, and nothing else
revoke all on public.saved_signatures from anon, authenticated;
grant select, insert, delete on public.saved_signatures to authenticated;
drop policy if exists "ss_select_own" on public.saved_signatures;
create policy "ss_select_own" on public.saved_signatures for select using (owner_id = auth.uid());
drop policy if exists "ss_insert_own" on public.saved_signatures;
create policy "ss_insert_own" on public.saved_signatures for insert with check (owner_id = auth.uid());
drop policy if exists "ss_delete_own" on public.saved_signatures;
create policy "ss_delete_own" on public.saved_signatures for delete using (owner_id = auth.uid());
-- (there is deliberately no update rule: to change a signature, delete it and save the new one)

create or replace function public.saved_signature_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n int;
begin
  -- the owner is the person signed in, whatever the browser sent
  if me is not null then new.owner_id := me; end if;
  if new.owner_id is null then raise exception 'Please sign in again.'; end if;
  new.label := left(btrim(regexp_replace(coalesce(new.label, ''), '[[:space:]]+', ' ', 'g')), 40);
  -- two saves at the same moment must not slip past the limit of 5
  perform pg_advisory_xact_lock(hashtextextended('saved_signatures:' || new.owner_id::text, 59));
  select count(*) into n from public.saved_signatures where owner_id = new.owner_id;
  if n >= 5 then raise exception 'You can keep up to 5 saved signatures. Delete one first, then save this one.'; end if;
  return new;
end $$;
drop trigger if exists trg_saved_signature_before_insert on public.saved_signatures;
create trigger trg_saved_signature_before_insert before insert on public.saved_signatures
  for each row execute function public.saved_signature_before_insert();
revoke all on function public.saved_signature_before_insert() from public, anon, authenticated;

-- ============================================================================
-- 3. THE LETTER: the two signatures and the two dates
-- ============================================================================
alter table public.warning_letters
  add column if not exists director_signature jsonb,
  add column if not exists director_signed_at timestamptz,
  add column if not exists director_signed_by uuid references public.profiles(id) on delete set null,
  add column if not exists received_on        date,
  add column if not exists member_signature   jsonb,
  add column if not exists acknowledged_on    date,
  add column if not exists acknowledged_at    timestamptz;

alter table public.warning_letters drop constraint if exists warning_letters_director_signature_ok;
alter table public.warning_letters add constraint warning_letters_director_signature_ok
  check (director_signature is null or public.signature_ok(director_signature));
alter table public.warning_letters drop constraint if exists warning_letters_director_signed_whole;
alter table public.warning_letters add constraint warning_letters_director_signed_whole
  check ((director_signature is null) = (director_signed_at is null));
alter table public.warning_letters drop constraint if exists warning_letters_member_signature_ok;
alter table public.warning_letters add constraint warning_letters_member_signature_ok
  check (member_signature is null or public.signature_ok(member_signature));
alter table public.warning_letters drop constraint if exists warning_letters_acknowledged_whole;
alter table public.warning_letters add constraint warning_letters_acknowledged_whole
  check ((member_signature is null) = (acknowledged_on is null) and (member_signature is null) = (acknowledged_at is null));
alter table public.warning_letters drop constraint if exists warning_letters_received_not_before_letter;
alter table public.warning_letters add constraint warning_letters_received_not_before_letter
  check (received_on is null or received_on >= letter_date);
-- the day the member says they acknowledged it is never before the day it was received and never later than the day they sent it
alter table public.warning_letters drop constraint if exists warning_letters_acknowledged_dates;
alter table public.warning_letters add constraint warning_letters_acknowledged_dates
  check (member_signature is null
         or (received_on is not null and acknowledged_on >= received_on
             and acknowledged_on <= ((acknowledged_at at time zone 'UTC') + interval '3 hours')::date));

-- letters already emailed: the date received is the day of the last email that went (an earlier one is not kept)
update public.warning_letters
   set received_on = greatest(letter_date, ((emailed_at at time zone 'UTC') + interval '3 hours')::date)
 where emailed_at is not null and received_on is null;

-- ---- issuing a letter: the Director signs it; the database writes who signed and when, and leaves the member's part empty -----------
create or replace function public.warning_letter_before_insert()
returns trigger language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); today_ke date := public.kenya_today(); p record; n int; standing int;
begin
  if me is not null then
    if not public.is_director() then raise exception 'Only the Director can issue a warning letter.'; end if;
    if new.member_id is null then raise exception 'Choose who the warning letter is for.'; end if;
    if new.member_id = me then raise exception 'You cannot issue a warning letter to yourself.'; end if;
    -- these are the database's to write, whatever the browser sent
    new.issued_by := me; new.issued_at := now(); new.letter_date := today_ke;
    new.viewed_at := null; new.withdrawn_at := null; new.withdrawn_by := null; new.withdraw_reason := null;
    new.emailed_at := null; new.email_to := null; new.email_error := null; new.email_attempts := 0;
    new.ref_year := null; new.ref_no := null;
    new.received_on := null; new.member_signature := null; new.acknowledged_on := null; new.acknowledged_at := null;
    -- the Director signs the letter to issue it
    if new.director_signature is null then raise exception 'Sign the letter before you issue it.'; end if;
    if not public.signature_ok(new.director_signature) then raise exception 'The signature could not be read. Please draw it again.'; end if;
    new.director_signed_at := now(); new.director_signed_by := me;
  end if;
  if new.director_signature is not null and new.director_signed_at is null then new.director_signed_at := now(); end if;
  if new.letter_date is null then new.letter_date := today_ke; end if;
  if new.member_id is not null then
    select * into p from public.profiles where id = new.member_id;
    if not found then raise exception 'That person is not in the system.'; end if;
    if me is not null or new.member_name is null then
      new.member_name := left(p.full_name, 80); new.member_department := p.department; new.member_number := left(p.employee_number, 30);
    end if;
  end if;
  if me is not null then
    standing := public.warning_standing(new.member_id, new.letter_date);
    if standing >= 3 then raise exception 'This person already has a final (third) warning in force. No further warning letter can be issued.'; end if;
    if new.level <= standing then
      raise exception 'This person already has a % warning letter in force. A new letter must be a higher warning.', case standing when 1 then 'first' else 'second' end;
    end if;
  end if;
  perform public.warning_letter_check(new.level, new.nature, new.months, new.content, new.letter_date);
  if new.ref_year is null then new.ref_year := extract(year from new.letter_date)::int; end if;
  if new.ref_no is null then
    insert into public.warning_letter_counters as c (ref_year, last_no) values (new.ref_year, 1)
      on conflict (ref_year) do update set last_no = c.last_no + 1
      returning last_no into n;
    new.ref_no := n;
  else
    -- a number written by hand (the SQL editor): the counter moves past it so the next letter cannot clash
    insert into public.warning_letter_counters as c (ref_year, last_no) values (new.ref_year, new.ref_no)
      on conflict (ref_year) do update set last_no = greatest(c.last_no, new.ref_no);
  end if;
  return new;
end $$;
drop trigger if exists trg_warning_letter_before_insert on public.warning_letters;
create trigger trg_warning_letter_before_insert before insert on public.warning_letters
  for each row execute function public.warning_letter_before_insert();

-- ---- a letter still cannot be edited or deleted; only the functions below add a signature, and a signature is never changed or taken away --------
create or replace function public.warning_letter_locked()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'DELETE' then raise exception 'A warning letter cannot be changed or removed.'; end if;
  if current_setting('sns.warning_letter_change', true) is distinct from 'ok' then raise exception 'A warning letter cannot be changed or removed.'; end if;
  -- (valid_until is worked out from letter_date and months after this check, so it is not compared; those two are)
  if (to_jsonb(new) - array['viewed_at', 'withdrawn_at', 'withdrawn_by', 'withdraw_reason', 'valid_until',
                            'director_signature', 'director_signed_at', 'director_signed_by', 'received_on', 'member_signature', 'acknowledged_on', 'acknowledged_at'])
     is distinct from (to_jsonb(old) - array['viewed_at', 'withdrawn_at', 'withdrawn_by', 'withdraw_reason', 'valid_until',
                            'director_signature', 'director_signed_at', 'director_signed_by', 'received_on', 'member_signature', 'acknowledged_on', 'acknowledged_at']) then
    raise exception 'A warning letter cannot be changed or removed.';
  end if;
  -- what was signed or fixed stays: a value can be added once, never changed and never taken away
  if (old.director_signature is not null and new.director_signature is distinct from old.director_signature)
     or (old.director_signed_at is not null and new.director_signed_at is distinct from old.director_signed_at)
     or (old.member_signature is not null and new.member_signature is distinct from old.member_signature)
     or (old.acknowledged_on is not null and new.acknowledged_on is distinct from old.acknowledged_on)
     or (old.acknowledged_at is not null and new.acknowledged_at is distinct from old.acknowledged_at)
     or (old.received_on is not null and new.received_on is distinct from old.received_on) then
    raise exception 'A signature on a warning letter cannot be changed or removed.';
  end if;
  return new;
end $$;
drop trigger if exists trg_warning_letter_locked on public.warning_letters;
create trigger trg_warning_letter_locked before update or delete on public.warning_letters
  for each row execute function public.warning_letter_locked();

-- ---- the Director signs a letter that was issued without his signature (every letter issued before this update) --------------------------------------
create or replace function public.sign_warning_letter(p_id bigint, p_signature jsonb)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); l public.warning_letters; v timestamptz;
begin
  if me is null or not public.is_director() then raise exception 'Only the Director can sign a warning letter.'; end if;
  select * into l from public.warning_letters where id = p_id for update;
  if not found then raise exception 'This letter does not exist.'; end if;
  if l.withdrawn_at is not null then raise exception 'This letter has been withdrawn. It cannot be signed.'; end if;
  if l.director_signature is not null then raise exception 'This letter is already signed.'; end if;
  if not public.signature_ok(p_signature) then raise exception 'The signature could not be read. Please draw it again.'; end if;
  perform set_config('sns.warning_letter_change', 'ok', true);
  update public.warning_letters set director_signature = p_signature, director_signed_at = now(), director_signed_by = me
    where id = p_id returning director_signed_at into v;
  perform set_config('sns.warning_letter_change', '', true);
  return v;
end $$;

-- ---- the member confirms receipt: a signature and the date, once ----------------------------------------------------------------------------------
-- The date can be any day from the day the letter was received up to today. A letter whose email never went counts as received on the day it was
-- issued, and that is fixed here, so a later email cannot move it.
create or replace function public.acknowledge_warning_letter(p_id bigint, p_signature jsonb, p_date date)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); l public.warning_letters; first_day date; v timestamptz;
begin
  if me is null then raise exception 'Please sign in again.'; end if;
  select * into l from public.warning_letters where id = p_id and member_id = me for update;
  if not found then raise exception 'This letter is not addressed to you, or it does not exist.'; end if;
  if l.withdrawn_at is not null then raise exception 'This letter has been withdrawn. It no longer needs your signature.'; end if;
  if l.member_signature is not null then raise exception 'You have already acknowledged this letter.'; end if;
  if not public.signature_ok(p_signature) then raise exception 'The signature could not be read. Please draw it again.'; end if;
  if p_date is null then raise exception 'Choose the date you acknowledge the letter.'; end if;
  first_day := coalesce(l.received_on, l.letter_date);
  if p_date < first_day then raise exception 'The date cannot be before the day you received the letter (%).', to_char(first_day, 'FMDD FMMonth YYYY'); end if;
  if p_date > public.kenya_today() then raise exception 'The date cannot be later than today.'; end if;
  perform set_config('sns.warning_letter_change', 'ok', true);
  update public.warning_letters
     set received_on = first_day, member_signature = p_signature, acknowledged_on = p_date, acknowledged_at = now(), viewed_at = coalesce(viewed_at, now())
   where id = p_id returning acknowledged_at into v;
  perform set_config('sns.warning_letter_change', '', true);
  return v;
end $$;

revoke all on function public.warning_letter_before_insert() from public, anon, authenticated;
revoke all on function public.warning_letter_locked() from public, anon, authenticated;
revoke all on function public.sign_warning_letter(bigint, jsonb) from public, anon;
grant execute on function public.sign_warning_letter(bigint, jsonb) to authenticated;
revoke all on function public.acknowledge_warning_letter(bigint, jsonb, date) from public, anon;
grant execute on function public.acknowledge_warning_letter(bigint, jsonb, date) to authenticated;

-- ---- the email result: the first email that goes also fixes the date received ----------------------------------------------------------------------
-- The server passes the day it printed on the copy it emailed, so the copy and the record agree even at midnight. The old three-value version is removed
-- (two versions of one function make the call ambiguous).
drop function if exists public.record_warning_letter_email(bigint, text, text);
create or replace function public.record_warning_letter_email(p_id bigint, p_to text, p_error text, p_received_on date default null)
returns void language plpgsql security definer set search_path = public as $$
declare day date := coalesce(p_received_on, public.kenya_today());
begin
  if auth.uid() is not null then raise exception 'Only the server records the email of a warning letter.'; end if;
  update public.warning_letters set
    emailed_at     = case when p_error is null then now() else emailed_at end,
    received_on    = case when p_error is null then coalesce(received_on, greatest(letter_date, least(day, public.kenya_today()))) else received_on end,
    email_to       = coalesce(nullif(left(p_to, 200), ''), email_to),
    email_error    = case when p_error is null then null else left(p_error, 400) end,
    email_attempts = email_attempts + 1
  where id = p_id;
end $$;
revoke all on function public.record_warning_letter_email(bigint, text, text, date) from public, anon, authenticated;
grant execute on function public.record_warning_letter_email(bigint, text, text, date) to service_role;

notify pgrst, 'reload schema';
