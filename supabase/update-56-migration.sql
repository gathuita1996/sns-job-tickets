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
