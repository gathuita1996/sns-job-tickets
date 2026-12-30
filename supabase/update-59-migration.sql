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
