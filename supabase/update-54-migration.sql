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
