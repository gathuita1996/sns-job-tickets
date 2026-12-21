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
