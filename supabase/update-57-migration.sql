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
