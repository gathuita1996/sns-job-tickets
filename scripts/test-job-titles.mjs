// Update 57: every member has a job title, chosen from one shared list that learns.
// Plain logic and the shape of the screens and the database script only (no browser, no database): the rules for a title (src/lib/jobTitles.js), which are the same
// rules as the database trigger job_title_rules (compared below, character for character where it can be and on a long list of sample titles where it cannot), the
// list and how it is read, and the screens that use it: sign-up, the profile and the letter form. (The same rules are also run against a real PostgreSQL by the
// maintainer's database tests; those are not part of the shipped app.)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  DEPARTMENT_JOB_TITLE, JOB_TITLE_BLANK, JOB_TITLE_LIMITS, JOB_TITLE_OTHER, RESERVED_JOB_TITLES, STANDARD_JOB_TITLES,
  checkJobTitle, defaultTitleFor, isReservedTitle, sameTitle, tidyTitle, titleChoices, titleFromSelection, titleProblem, titleSelection,
} from '../src/lib/jobTitles.js'
import { fetchJobTitles } from '../src/lib/jobTitlesApi.js'
import { JOB_TITLES, jobTitleChoice, listedJobTitle, startingDraft } from '../src/lib/warningLetter.js'
import { REQUIRED_PROFILE_FIELDS, missingProfileFields } from '../src/lib/profileComplete.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('--')).join('\n')
const fn = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = text.indexOf(to, a + from.length); return text.slice(a, b < 0 ? text.length : b) }

// ======================================================================================================================
// 1. The list and the rules
// ======================================================================================================================
await ok('the titles the company has so far, in the order it gave them; the Director\'s title is reserved; two departments have a title of their own', () => {
  assert.deepEqual(STANDARD_JOB_TITLES, ['ICT Support & Network Officer', 'Office Administrator / Secretary', 'Fiber Technician', 'Sales & Marketing Representative'])
  assert.deepEqual(RESERVED_JOB_TITLES, ['Managing Director'])
  assert.deepEqual(DEPARTMENT_JOB_TITLE, { sales: 'Sales & Marketing Representative', technical: 'Fiber Technician' })
  assert.equal(defaultTitleFor('sales'), 'Sales & Marketing Representative')
  assert.equal(defaultTitleFor('technical'), 'Fiber Technician')
  for (const other of ['admin', '', undefined, null, 'accounts', 'SALES']) assert.equal(defaultTitleFor(other), '', String(other))
  assert.equal(JOB_TITLE_OTHER, 'Other')
  assert.deepEqual(JOB_TITLE_LIMITS, { min: 3, max: 60, list: 60 })
  // every title the company gave passes its own rules, and the department titles are on the list
  for (const t of STANDARD_JOB_TITLES) assert.equal(checkJobTitle(t).ok, true, t)
  for (const t of Object.values(DEPARTMENT_JOB_TITLE)) assert.ok(STANDARD_JOB_TITLES.includes(t))
  // the letter form's own list is the same four, from the same place
  assert.deepEqual(JOB_TITLES, STANDARD_JOB_TITLES)
})

await ok('tidy and same: capitals and extra spaces never make two titles different', () => {
  assert.equal(tidyTitle('  Fiber \t  Technician \n'), 'Fiber Technician')
  assert.equal(tidyTitle(null), ''); assert.equal(tidyTitle(undefined), ''); assert.equal(tidyTitle('   '), '')
  assert.equal(sameTitle('fiber   technician', ' Fiber Technician '), true)
  assert.equal(sameTitle('Fibre Technician', 'Fiber Technician'), false, 'a different spelling is a different title')
  assert.equal(sameTitle('', ''), false, 'nothing is not the same as nothing')
  assert.equal(isReservedTitle('managing   DIRECTOR'), true)
  assert.equal(isReservedTitle('Director'), false)
  assert.equal(isReservedTitle(''), false)
})

await ok('a title typed after "Other": 3 to 60 characters, starting with a letter, with letters, numbers, spaces and & / , . ( ) \' - in it, and not the Director\'s title', () => {
  const good = ['Customer Care Officer', 'ICT Officer', 'Sales & Marketing Rep.', 'Head of Sales (North)', 'Field/Site Supervisor', "O'Brien Coordinator", 'Network Engineer II', 'Accounts - Junior', 'Driver, Technical Team', 'abc', 'A'.repeat(59) + 'B']
  for (const t of good) assert.deepEqual(checkJobTitle(t), { ok: true, value: tidyTitle(t), error: '' }, t)
  assert.equal(checkJobTitle('  Customer   Care  Officer ').value, 'Customer Care Officer', 'the words are tidied')
  const bad = [
    ['', JOB_TITLE_BLANK], ['   ', JOB_TITLE_BLANK], [null, JOB_TITLE_BLANK], [undefined, JOB_TITLE_BLANK],
    ['ab', 'The job title is too short (3 letters at least).'], ['  a ', 'The job title is too short (3 letters at least).'],
    ['A'.repeat(61), 'The job title is too long (60 letters at most).'],
    ['1st Officer', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'], ['-Officer', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'],
    ['Bad <script>', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'], ['Officer @ home', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'],
    ['Officer 😀', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'], ['Chef;DROP', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'],
    ['A-1', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'], ['Q 12', 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.'],
    ['Managing Director', 'That job title is only for the Managing Director. Choose another one.'], ['managing  director', 'That job title is only for the Managing Director. Choose another one.'],
    ['Other', 'Type the job title itself, not the word "Other".'], ['  other ', 'Type the job title itself, not the word "Other".'],
  ]
  for (const [text, error] of bad) { const r = checkJobTitle(text); assert.equal(r.ok, false, String(text)); assert.equal(r.error, error, String(text)) }
})

await ok('the list to offer: the four first in their own order, then the others as they were added, no repeats, nothing reserved; the four when nothing could be read', () => {
  assert.deepEqual(titleChoices([]), STANDARD_JOB_TITLES)
  assert.deepEqual(titleChoices(undefined), STANDARD_JOB_TITLES)
  assert.deepEqual(titleChoices(null), STANDARD_JOB_TITLES)
  assert.deepEqual(titleChoices('nonsense'), STANDARD_JOB_TITLES)
  const rows = [{ title: 'Sales & Marketing Representative' }, { title: 'Customer Care Officer' }, { title: 'fiber technician' }, { title: 'Managing Director' }, { title: '  ' }, { title: 'customer  care officer' }, { title: 'Accounts Clerk' }, { title: null }]
  assert.deepEqual(titleChoices(rows), [...STANDARD_JOB_TITLES, 'Customer Care Officer', 'Accounts Clerk'])
  assert.deepEqual(titleChoices(['Driver', 'Driver', 'Cleaner']), [...STANDARD_JOB_TITLES, 'Driver', 'Cleaner'], 'plain words work too')
  assert.ok(!titleChoices(rows).includes('Managing Director'), 'the Director\'s title is never offered')
})

await ok('what the box shows for a title that is already set, and what it saves', () => {
  const list = [...STANDARD_JOB_TITLES, 'Customer Care Officer']
  assert.deepEqual(titleSelection('', list), { choice: '', other: '' })
  assert.deepEqual(titleSelection(null, list), { choice: '', other: '' })
  assert.deepEqual(titleSelection('  ', list), { choice: '', other: '' })
  assert.deepEqual(titleSelection('Fiber Technician', list), { choice: 'Fiber Technician', other: '' })
  assert.deepEqual(titleSelection(' fiber   technician ', list), { choice: 'Fiber Technician', other: '' }, 'the list\'s own spelling')
  assert.deepEqual(titleSelection('customer care officer', list), { choice: 'Customer Care Officer', other: '' })
  assert.deepEqual(titleSelection('Director', list), { choice: 'Other', other: 'Director' }, 'a title typed before this update shows as Other')
  assert.deepEqual(titleSelection('Managing Director', list), { choice: 'Other', other: 'Managing Director' }, 'the Director\'s own title is offered to the Director in the profile form')
  assert.deepEqual(titleSelection('Managing Director', [...list, 'Managing Director']), { choice: 'Managing Director', other: '' })
  assert.equal(titleFromSelection('', 'anything'), '')
  assert.equal(titleFromSelection('Fiber Technician', 'ignored'), 'Fiber Technician')
  assert.equal(titleFromSelection('Other', '  Customer   Care '), 'Customer Care')
  assert.equal(titleFromSelection('Other', ''), '')
})

await ok('what is said under the box: nothing chosen, a title of the list is always fine, one typed is checked, and the Director\'s title only for the person who may hold it', () => {
  const list = titleChoices([])
  assert.equal(titleProblem('', list), JOB_TITLE_BLANK)
  assert.equal(titleProblem('   ', list), JOB_TITLE_BLANK)
  assert.equal(titleProblem('Fiber Technician', list), '')
  assert.equal(titleProblem('fiber technician', list), '')
  assert.equal(titleProblem('Customer Care Officer', list), '', 'a new title is fine: it is added to the list')
  assert.equal(titleProblem('ab', list), 'The job title is too short (3 letters at least).')
  assert.equal(titleProblem('Managing Director', list), 'That job title is only for the Managing Director. Choose another one.')
  assert.equal(titleProblem('Managing Director', list, RESERVED_JOB_TITLES), '', 'the Director\'s own profile offers it')
  assert.equal(titleProblem('Other', list), 'Type the job title itself, not the word "Other".')
})

await ok('the list is read through job_title_choices, and any trouble leaves the four standard titles in place', async () => {
  const calls = []
  const client = (result) => ({ rpc: async (name, args) => { calls.push([name, args]); if (result instanceof Error) throw result; return result } })
  const fallback = { ok: false, titles: STANDARD_JOB_TITLES }
  let r = await fetchJobTitles(client({ data: [{ title: 'ICT Support & Network Officer' }, { title: 'Customer Care Officer' }], error: null }))
  assert.deepEqual(r, { ok: true, titles: [...STANDARD_JOB_TITLES, 'Customer Care Officer'] })
  assert.deepEqual(calls, [['job_title_choices', undefined]], 'one call, no arguments')
  assert.deepEqual(await fetchJobTitles(client({ data: null, error: { message: 'Could not find the function public.job_title_choices' } })), fallback, 'update 57 not run yet')
  assert.deepEqual(await fetchJobTitles(client({ data: 'oops', error: null })), fallback)
  assert.deepEqual(await fetchJobTitles(client({ data: [{ title: 'Customer Care Officer' }], error: { message: 'permission denied' } })), fallback, 'a list that came with an error is not trusted')
  assert.deepEqual(await fetchJobTitles(client(new Error('network down'))), fallback)
  assert.deepEqual(await fetchJobTitles(null), fallback)
  assert.deepEqual(await fetchJobTitles({}), fallback)
  assert.deepEqual(await fetchJobTitles(client({ data: [], error: null })), { ok: true, titles: STANDARD_JOB_TITLES })
})

// ======================================================================================================================
// 2. The database says the same
// ======================================================================================================================
const mig = read('supabase/update-57-migration.sql')
const sql = code(mig)
const jobTitleSection = fn(mig, '-- 3. JOB TITLES', 'notify pgrst')

await ok('the database starts the list with the same titles, in the same order, and reserves the Director\'s', () => {
  const seed = sql.match(/insert into public\.job_titles \(title, reserved\) values\s+([\s\S]*?)\s+on conflict/)
  assert.ok(seed, 'the list is seeded')
  const rows = [...seed[1].matchAll(/\('((?:[^']|'')+)', (true|false)\)/g)].map((m) => ({ title: m[1].replace(/''/g, "'"), reserved: m[2] === 'true' }))
  assert.deepEqual(rows.filter((r) => !r.reserved).map((r) => r.title), STANDARD_JOB_TITLES)
  assert.deepEqual(rows.filter((r) => r.reserved).map((r) => r.title), RESERVED_JOB_TITLES)
  assert.deepEqual(rows.map((r) => r.reserved), [false, false, false, false, true], 'the reserved one comes last, so the choices start with the four')
  assert.match(sql, /create unique index if not exists job_titles_title_key on public\.job_titles \(lower\(title\)\);/, 'two spellings that differ only in capitals cannot both be on the list')
  assert.match(sql, /title\s+text not null check \(char_length\(title\) between 3 and 60\)/)
})

await ok('existing members get their titles once: SNS001 and SNS002 by number, the Sales and Technical departments by department, and nobody is given one twice', () => {
  const fill = fn(jobTitleSection, 'declare first_run', 'end $$;')
  assert.match(fill, /first_run boolean := to_regclass\('public\.job_titles'\) is null;/, 'only when the list is created')
  assert.match(fill, /if first_run then/)
  const updates = [...fill.matchAll(/update public\.profiles p set title = '([^']+)'\s+where ([^;]+);/g)].map((m) => ({ title: m[1], where: m[2] }))
  assert.deepEqual(updates.map((u) => u.title), ['Managing Director', 'ICT Support & Network Officer', 'Sales & Marketing Representative', 'Fiber Technician'], 'the two numbers first, so they win over the departments')
  assert.match(updates[0].where, /upper\(btrim\(coalesce\(p\.employee_number, ''\)\)\) = 'SNS001'/)
  assert.match(updates[1].where, /upper\(btrim\(coalesce\(p\.employee_number, ''\)\)\) = 'SNS002'/)
  assert.match(updates[2].where, /p\.department = 'sales'/); assert.match(updates[3].where, /p\.department = 'technical'/)
  for (const u of updates) assert.match(u.where, /not exists \(select 1 from public\.job_titles j where lower\(j\.title\) = lower\(btrim\(coalesce\(p\.title, ''\)\)\)\)/, 'a person who already has a title of the list keeps it')
  // the title is the first thing the trigger sees, so the backfill comes before the trigger exists
  assert.ok(jobTitleSection.indexOf('declare first_run') < jobTitleSection.indexOf('create trigger trg_job_title_rules'))
})

await ok('the list is read through one function that anybody can call and that never shows the reserved title; nobody can write to the list directly', () => {
  const choices = fn(jobTitleSection, 'create or replace function public.job_title_choices()', '$$;')
  assert.match(choices, /returns table \(title text\) language sql stable security definer set search_path = public/)
  assert.match(choices, /select j\.title from public\.job_titles j where not j\.reserved order by j\.id/)
  assert.match(sql, /revoke all on function public\.job_title_choices\(\) from public;\s*grant execute on function public\.job_title_choices\(\) to anon, authenticated, service_role;/, 'the sign-up page can read it before anybody has signed in')
  assert.match(sql, /alter table public\.job_titles enable row level security;\s*revoke all on public\.job_titles from anon, authenticated;\s*grant select on public\.job_titles to service_role;/)
  assert.ok(!/create policy[^;]*job_titles/i.test(sql), 'no rule: the table is reached only through the function and the trigger')
  assert.match(sql, /revoke all on function public\.job_title_rules\(\) from public, anon, authenticated;/)
})

await ok('the trigger applies the same rules as the form, with the same words, and the same pattern for what a title may contain', () => {
  const rules = fn(jobTitleSection, 'create or replace function public.job_title_rules()', 'end $$;')
  assert.match(sql, /create trigger trg_job_title_rules before insert or update of title on public\.profiles\s+for each row execute function public\.job_title_rules\(\);/)
  assert.match(rules, /if tg_op = 'UPDATE' and new\.title is not distinct from old\.title then return new; end if;/, 'a save that leaves the title alone is never refused for it')
  assert.match(rules, /t := nullif\(regexp_replace\(btrim\(coalesce\(new\.title, ''\)\), '\[ \\t\\r\\n\]\+', ' ', 'g'\), ''\);/)
  assert.match(rules, /if t is null then new\.title := null; return new; end if;/, 'an empty title is stored as nothing (the profile rule asks for one separately)')
  assert.match(rules, new RegExp(`char_length\\(t\\) < ${JOB_TITLE_LIMITS.min} then raise exception 'The job title is too short \\(${JOB_TITLE_LIMITS.min} letters at least\\)\\.'`))
  assert.match(rules, new RegExp(`char_length\\(t\\) > ${JOB_TITLE_LIMITS.max} then raise exception 'The job title is too long \\(${JOB_TITLE_LIMITS.max} letters at most\\)\\.'`))
  assert.match(rules, new RegExp(`total >= ${JOB_TITLE_LIMITS.list} then raise exception 'The list of job titles is full\\. Choose one from the list\\.'`))
  assert.ok(rules.includes("raise exception 'That job title is only for the Managing Director. Choose another one.'"))
  assert.ok(rules.includes("raise exception 'The job title can only have letters, numbers, spaces and the signs & / , . ( ) - in it.'"))
  assert.match(rules, /known\.reserved and not \(coalesce\(new\.is_director, false\) or upper\(btrim\(coalesce\(new\.employee_number, ''\)\)\) = 'SNS001'\)/, 'only the Director may hold the reserved title')
  assert.match(rules, /insert into public\.job_titles \(title, added_by\) values \(t, new\.id\) on conflict \(lower\(title\)\) do nothing;/, 'a new title joins the list')
  assert.match(rules, /new\.title := known\.title;\s+-- the spelling the list has|new\.title := known\.title;/, 'and an old one is written the way the list has it')
  assert.match(rules, /language plpgsql security definer set search_path = public/)
  // the two patterns, tried on the same long list of titles
  const m = rules.match(/if t !~ '([^\n]+?)' or t !~ '([^\n]+?)' then/)
  assert.ok(m, 'the two patterns are in the trigger')
  const sqlShape = new RegExp(m[1].replace(/''/g, "'")), sqlLetters = new RegExp(m[2])
  const corpus = ['Customer Care Officer', 'ICT Officer', 'Sales & Marketing Rep.', 'Head of Sales (North)', 'Field/Site Supervisor', "O'Brien Coordinator", 'Network Engineer II', 'Accounts - Junior', 'Driver, Technical Team',
    'abc', '1st Officer', '-Officer', ' Officer', 'Bad <script>', 'Officer @ home', 'Officer 😀', 'Chef;DROP', 'A-1', 'Q 12', 'A', 'AB', 'a b', 'x'.repeat(60), 'Ünïcode Officer', 'Officer_Two', 'Tech*', 'Tech?', 'Tech!', 'Tech:', 'Tech#', 'Tech%', 'A1B', 'AbC', '(Officer)', '&Officer', 'Officer\u00a0Two', 'Officer\tTwo']
  for (const t of corpus) {
    const sqlOk = sqlShape.test(t) && sqlLetters.test(t)
    const tidy = tidyTitle(t)
    const formShape = tidy.length >= 1 && /^[A-Za-z][A-Za-z0-9 &/,.()'-]*$/.test(tidy) && /[A-Za-z].*[A-Za-z]/.test(tidy)
    if (tidy === t) assert.equal(formShape, sqlOk, `the form and the database agree about ${JSON.stringify(t)}`)
    if (checkJobTitle(t).ok) assert.equal(sqlShape.test(tidyTitle(t)) && sqlLetters.test(tidyTitle(t)), true, `the database lets through everything the form does: ${JSON.stringify(t)}`)
  }
  // the capital letters: only a title with no capital letter at all is changed ("customer care officer" -> "Customer Care Officer"), and the small joining words stay small
  assert.match(rules, /if t = lower\(t\) then\s+words := string_to_array\(initcap\(t\), ' '\);/)
  assert.match(rules, /lower\(words\[i\]\) in \('and', 'or', 'of', 'the', 'for', 'to', 'in', 'at', 'on', 'a', 'an'\)/)
})

await ok('the profile rule asks for the title, in the same place as the screens', () => {
  const body = fn(jobTitleSection, 'create or replace function public.profile_missing_fields', '$$;')
  const keys = [...body.matchAll(/then '(\w+)'\s+end/g)].map((m) => m[1])
  assert.deepEqual(keys, REQUIRED_PROFILE_FIELDS.map((f) => f.key))
  assert.equal(keys[3], 'title', 'after the contact number')
  assert.ok(body.includes("case when coalesce(p.title, '')         ~ '^[ \\t\\r\\n]*$' then 'title'          end"))
  assert.equal(REQUIRED_PROFILE_FIELDS.find((f) => f.key === 'title').label, 'Job title')
  // a member with no title is missing it; an admin is not held to it
  const member = { id: 'm', role: 'member', fullName: 'A', username: 'a', contact: '1', title: '' }
  assert.ok(missingProfileFields(member, {}, { bankKnown: false }).some((f) => f.key === 'title'))
  assert.deepEqual(missingProfileFields({ ...member, role: 'admin' }, {}, { bankKnown: false }), [])
  assert.match(sql, /revoke all on function public\.profile_missing_fields\(uuid\) from public, anon, authenticated;\s*grant execute on function public\.profile_missing_fields\(uuid\) to service_role;/)
})

// ======================================================================================================================
// 3. The screens
// ======================================================================================================================
await ok('one box for every form: a drop-down of the list with a placeholder, Other at the end, and a box that opens for Other; the list is read when the page opens', () => {
  const field = code(read('src/components/JobTitleField.jsx'))
  assert.match(field, /export function JobTitlesProvider\(\{ client, children \}\)/)
  assert.match(field, /const next = await fetchJobTitles\(client\)/)
  assert.match(field, /if \(alive\.current && next\.ok\) setTitles\(/, 'a list that could not be read leaves the four in place')
  assert.match(field, /useEffect\(\(\) => \{ reload\(\) \}, \[reload\]\)/, 'read when the page opens')
  assert.match(field, /<option value="" disabled>Choose your job title<\/option>/)
  assert.match(field, /\{list\.map\(\(t\) => <option key=\{t\} value=\{t\}>\{t\}<\/option>\)\}/)
  assert.match(field, /<option value=\{JOB_TITLE_OTHER\}>Other \(type your job title\)<\/option>/)
  assert.match(field, /data-job-title-select="true"/); assert.match(field, /data-job-title-other="true"/)
  assert.match(field, /\{showsOther && \(\s*<input id=\{`\$\{id\}-other`\}/)
  assert.match(field, /if \(choice === JOB_TITLE_OTHER\) \{ setChosenOther\(true\); onChange\(''\) \}/, 'choosing Other starts with an empty box')
  assert.match(field, /setTouched\(true\); setChosenOther\(true\); onChange\(e\.target\.value\)/, 'typing keeps Other open')
  const main = read('src/main.jsx')
  assert.match(main, /import \{ JobTitlesProvider \} from '\.\/components\/JobTitleField\.jsx'/)
  assert.match(main, /<JobTitlesProvider client=\{supabase\}>\s*<App \/>\s*<\/JobTitlesProvider>/)
})

await ok('sign-up: the department first, its title chosen for the person, the title required, and the typed title sent tidied', () => {
  const auth = code(read('src/components/Auth.jsx'))
  const signup = auth.slice(auth.indexOf('export function SignupView'), auth.indexOf('export function ForgotPasswordView'))
  assert.ok(signup.indexOf('label="Department"') < signup.indexOf('<JobTitleField'), 'the department comes first')
  assert.match(signup, /<JobTitleField id="signup-job-title" value=\{form\.title\} onChange=\{pickTitle\} error=\{fieldErrors\.title\}/)
  assert.ok(!/Title \(optional\)/.test(signup), 'the title is no longer optional')
  assert.match(signup, /title: titleChosen \? f\.title : defaultTitleFor\(department\)/, 'the department\'s title, until the person chooses one')
  assert.match(signup, /const titleError = titleProblem\(form\.title, titles\)\s+if \(titleError\) fe\.title = titleError/)
  assert.match(signup, /useEffect\(\(\) => \{ reloadTitles\(\) \}, \[reloadTitles\]\)/, 'the list is read again when the page opens')
  assert.match(signup, /onChange=\{\(e\) => pickDepartment\(e\.target\.value\)\}/)
  const app = code(read('src/App.jsx'))
  assert.match(app, /title: tidyTitle\(form\.title\) \|\| null,\s+access_code/)
})

await ok('the profile: the title is chosen from the list, required when you fill in your own profile, only the Director is offered the Director\'s title, and a new title refreshes the list', () => {
  const pf = code(read('src/components/ProfileForm.jsx'))
  assert.match(pf, /import JobTitleField, \{ useJobTitles \} from '\.\/JobTitleField'/)
  assert.match(pf, /<JobTitleField id="profile-job-title" value=\{form\.title\} onChange=\{\(t\) => update\('title', t\)\} error=\{errors\.title\} extra=\{extraTitles\}/)
  assert.ok(!/Title \(optional\)/.test(pf))
  assert.match(pf, /if \(isSelf \|\| tidyTitle\(form\.title\) !== ''\) \{ const problem = titleProblem\(form\.title, titles, extraTitles\); if \(problem\) e\.title = problem \}/, 'required for your own profile, checked (not required) when an admin edits somebody else\'s')
  assert.match(pf, /const mayHoldReserved = \(profile\) => Boolean\(profile\) && \(profile\.isDirector === true \|\| String\(profile\.employeeNumber \|\| ''\)\.trim\(\)\.toUpperCase\(\) === 'SNS001'\)/)
  assert.match(pf, /const extraTitles = mayHoldReserved\(profile\) \? RESERVED_JOB_TITLES : undefined/)
  assert.match(pf, /title: tidyTitle\(form\.title\) \|\| null,/)
  assert.match(pf, /All fields are required, except SHA number\./)
  const app = code(read('src/App.jsx'))
  const upd = app.slice(app.indexOf('async function handleUpdateProfile'), app.indexOf('async function handleDeleteJob'))
  assert.match(upd, /: \/job title\/i\.test\(text\) \? text/, 'the database\'s own words about a title are shown')
  assert.match(upd, /await readBack\(\)\s+reloadJobTitles\(\)/, 'a title typed after Other is on the list for the next person')
  assert.match(app, /const \{ reload: reloadJobTitles \} = useJobTitles\(\)/)
})

await ok('the letter form offers the same list; Other there is for one letter and is not added to the list', () => {
  const form = code(read('src/components/WarningLetterForm.jsx'))
  assert.match(form, /import \{ useJobTitles \} from '\.\/JobTitleField'/)
  assert.match(form, /const \{ titles \} = useJobTitles\(\)/)
  assert.match(form, /startingDraft\(\{ member, letters, today, titles \}\)/)
  assert.match(form, /jobTitleChoice\(initial\.content\.job_title, titles\)/)
  assert.match(form, /\{titles\.map\(\(t\) => <option key=\{t\} value=\{t\}>\{t\}<\/option>\)\}/)
  assert.ok(!/JOB_TITLES/.test(form), 'the form no longer reads the fixed four')
  assert.ok(!/job_title_choices|job_titles/.test(code(read('src/lib/letterApi.js'))), 'nothing is written to the list from the letter')
  // with the shared list a learned title is a listed title in the letter, and the draft starts with the member\'s own
  const list = [...STANDARD_JOB_TITLES, 'Customer Care Officer']
  assert.equal(listedJobTitle('customer care officer', list), 'Customer Care Officer')
  assert.equal(listedJobTitle('customer care officer'), '', 'and without the shared list it is not')
  assert.equal(jobTitleChoice('Customer Care Officer', list), 'Customer Care Officer')
  assert.equal(jobTitleChoice('Customer Care Officer'), 'Other')
  const member = { id: 'm1', fullName: 'Amina Hassan', title: 'customer care officer', department: 'sales', employeeNumber: 'SNS007' }
  assert.equal(startingDraft({ member, letters: [], today: '2026-12-22', titles: list }).content.job_title, 'Customer Care Officer')
  assert.equal(startingDraft({ member, letters: [], today: '2026-12-22' }).content.job_title, 'customer care officer', 'as before when there is no shared list')
  assert.equal(startingDraft({ member: { ...member, title: 'fiber technician' }, letters: [], today: '2026-12-22' }).content.job_title, 'Fiber Technician')
})

await ok('the test chain runs this file, and the guide for the update is in the README', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.scripts.test, /node scripts\/test-job-titles\.mjs/)
  const readme = read('README.md')
  assert.match(readme, /## Update 57/)
  assert.match(readme, /Job title/)
  assert.match(readme, /Managing Director/)
})

console.log(`${n} job title checks passed`)
