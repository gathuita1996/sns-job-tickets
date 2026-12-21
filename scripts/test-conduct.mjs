// Update 54: the Code of Conduct. Every member reads it (from "My profile"), ticks Agree or Disagree, and if they agree types their full name,
// ID number and phone number and submits. Once submitted it cannot be edited. The typed details are written at the bottom of the Code like a
// signature, with the department, and the Code keeps the company's own font (Calibri, or Carlito where Calibri is missing).
// Plain logic and plain files only (no browser, no database):
//   1. the words of the Code (src/lib/codeOfConduct.js) as a fingerprint, so that nobody changes a version people have signed by accident;
//   2. the rules for signing, and what a signed copy is;
//   3. the SQL that gives the real database the same rules (supabase/update-54-migration.sql), compared with the numbers in the app;
//   4. the screens and the app: what a member sees, what an admin sees, and that a signed copy has no way to be edited from anywhere.
// The same rules are also run against a real PostgreSQL by the maintainer's database tests (they run the app's own form rules next to the
// database and compare), and the screens are driven in a real browser by the maintainer's UI tests; those are not part of the shipped app.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CODE_VERSIONS, COMPANY, CONDUCT_NEEDS_UPDATE, CURRENT_CODE_VERSION, SIGNATURE_LIMITS, cleanSignature, codeForVersion, codeLines, conductErrorMessage,
  conductLoadMessage, conductState, conductSummary, currentCode, departmentBoxes, isPhoneNumber, signedCopy, signedDayKey, signedOnLabel,
  startingSignature, validateSignature,
} from '../src/lib/codeOfConduct.js'
import { conductAcceptanceToDbFields, mapConductAcceptance } from '../src/lib/mappers.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const here = (p) => fileURLToPath(new URL('../' + p, import.meta.url))
const read = (p) => readFileSync(here(p), 'utf8')
const section = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = to ? text.indexOf(to, a + from.length) : text.length; return text.slice(a, b < 0 ? text.length : b) }
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
const walk = (dir) => readdirSync(here(dir)).flatMap((f) => { const p = `${dir}/${f}`; return statSync(here(p)).isDirectory() ? walk(p) : [p] })
const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex')

// The words of the version that was delivered, as lines (title, subtitle, every heading, paragraph, bullet and numbered item, then the
// acknowledgement). If this changes, a version that people have signed has been edited: add a NEW version instead (see CODE_VERSIONS).
const FINGERPRINTS = { '2026-12-11': { lines: 91, sha256: '335850b2fdcea76f391edfc056f4a9f702f353d8cc35b56500915a2aea420396' } }

const TIM = { id: 'u-tim', role: 'member', department: 'technical', fullName: 'Tim Technician', idNumber: '12345678', contact: '0712 345 678' }
const SAM = { id: 'u-sam', role: 'member', department: 'sales', fullName: 'Sam Seller', idNumber: '', contact: 'n/a' }
const ANN = { id: 'u-ann', role: 'admin', department: 'admin', fullName: 'Ann Admin', idNumber: '', contact: '' }
const copyOf = (user, over = {}) => ({ id: 1, userId: user.id, codeVersion: CURRENT_CODE_VERSION, fullName: user.fullName, idNumber: '12345678', phone: '0712 345 678', department: user.department, acceptedAt: '2026-12-14T09:45:00+00:00', ...over })

// ======================================================================================================================
// 1. The words
// ======================================================================================================================
await ok('the Code is the company\'s own document of 11th December 2026: the same title, subtitle and fourteen numbered sections, then the acknowledgement as number 15', () => {
  const c = currentCode()
  assert.equal(c.version, '2026-12-11')
  assert.equal(c.dateLabel, '11th December 2026')
  assert.equal(c.title, 'Swahili Net Solution – Code of Conduct')
  assert.equal(c.subtitle, 'Applies to all staff in the Technical Department and the Sales & Marketing Department')
  assert.deepEqual(c.sections.map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  assert.deepEqual(c.sections.map((s) => s.heading), [
    'Purpose', 'Scope', 'Our Core Values', 'General Conduct for All Staff', 'Customer Interaction', 'Data Protection and Confidentiality',
    'Technical Department Standards', 'Sales & Marketing Standards', 'Working Together: Technical and Sales & Marketing',
    'Conflict of Interest, Gifts and Corruption', 'Use of Technology and Social Media', 'Reporting Concerns', 'Breaches and Disciplinary Action', 'Review',
  ])
  assert.deepEqual(c.acknowledgement, { n: 15, heading: 'Acknowledgement', text: 'I have read and understood the Swahili Net Solution Code of Conduct and agree to follow it.' })
})

await ok('its blocks are what the document has: paragraphs, bold sub-headings, bullets and numbered lists, in the same numbers', () => {
  const shape = currentCode().sections.map((s) => s.blocks.map((b) => b.t + (b.items ? b.items.length : '')).join(','))
  assert.deepEqual(shape, ['p', 'p', 'ul6', 'ol7', 'ul5', 'ul5', 'sub,ul4,sub,ul4,sub,ul3', 'sub,ul4,sub,ul3,sub,ul3', 'ul5', 'ul3', 'ul4', 'p', 'p,ol5,p', 'p'])
  const subs = currentCode().sections.flatMap((s) => s.blocks.filter((b) => b.t === 'sub').map((b) => b.text))
  assert.deepEqual(subs, ['Network security and access', 'Quality of work', 'Equipment and safety', 'Honest selling', 'Fair marketing', 'Money and records'])
  const values = currentCode().sections[2].blocks[0].items
  assert.deepEqual(values.map((i) => i.lead), ['Integrity:', 'Reliability:', 'Respect:', 'Teamwork:', 'Accountability:', 'Customer First:'], 'the core values have a bold lead each')
})

await ok('every word of every version that was delivered is exactly as it was (a fingerprint of the text): change the wording and this fails', () => {
  assert.deepEqual(Object.keys(CODE_VERSIONS).sort(), Object.keys(FINGERPRINTS).sort(), 'every version has its fingerprint here, and none is missing')
  for (const [version, expected] of Object.entries(FINGERPRINTS)) {
    const lines = codeLines(CODE_VERSIONS[version])
    assert.equal(lines.length, expected.lines, `${version}: the number of lines`)
    assert.equal(sha256(lines.join('\n')), expected.sha256, `${version}: the words have been changed. A version that people have signed must never be edited: add a NEW version to CODE_VERSIONS and make it the CURRENT_CODE_VERSION.`)
  }
})

await ok('the lines are the plain text of the document, in reading order (the same text the screen and the printout show)', () => {
  const lines = codeLines(currentCode())
  assert.equal(lines[0], 'Swahili Net Solution – Code of Conduct')
  assert.equal(lines[2], '1. Purpose')
  assert.ok(lines.includes('• Integrity: We are honest with customers, colleagues and the company.'))
  assert.ok(lines.includes('1. Report to work on time, dressed neatly, and wear company ID when meeting customers.'))
  assert.ok(lines.includes('Network security and access'))
  assert.ok(lines.includes('5. Legal action, where the law has been broken'))
  assert.equal(lines[lines.length - 2], '15. Acknowledgement')
  assert.equal(lines[lines.length - 1], 'I have read and understood the Swahili Net Solution Code of Conduct and agree to follow it.')
  assert.ok(lines.join('\n').includes('Kenya Data Protection Act, 2019'))
})

await ok('versions are kept for good: the current one is one of them, an unknown one is "none", and every version is dated like the database wants', () => {
  assert.ok(CODE_VERSIONS[CURRENT_CODE_VERSION])
  assert.equal(currentCode(), CODE_VERSIONS[CURRENT_CODE_VERSION])
  assert.equal(codeForVersion(CURRENT_CODE_VERSION), currentCode())
  assert.equal(codeForVersion('1999-01-01'), null)
  assert.equal(codeForVersion(undefined), null)
  for (const [key, code] of Object.entries(CODE_VERSIONS)) {
    assert.equal(code.version, key)
    assert.match(key, /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, 'the database accepts only a date as the version')
  }
})

await ok('the letterhead and footer are the company\'s own', () => {
  assert.deepEqual(COMPANY, {
    name: 'Swahili Net Solution', location: 'Ukunda, Kenya', email: 'swahilinet25@gmail.com', phones: ['0119 995 491', '0710 995 041'], website: 'swahilinetsolution.co.ke',
    tagline: { blue: 'Fast. Reliable.', orange: 'Always Connected.' }, footerLine: 'Ukunda, Kenya | 0119 995 491 (Call / WhatsApp) | swahilinet25@gmail.com',
  })
})

// ======================================================================================================================
// 2. Signing
// ======================================================================================================================
await ok('what is typed is saved as inserted: the spaces round each answer are taken off, and runs of spaces inside the name and ID number become one; capitals stay', () => {
  assert.deepEqual(cleanSignature({ fullName: '  tim   TECHNICIAN \t', idNumber: ' ab 12   345 ', phone: '  0712 345 678  ' }), { fullName: 'tim TECHNICIAN', idNumber: 'ab 12 345', phone: '0712 345 678' })
  assert.deepEqual(cleanSignature(null), { fullName: '', idNumber: '', phone: '' })
  assert.deepEqual(cleanSignature({ fullName: 'Tim\nTechnician' }), { fullName: 'Tim Technician', idNumber: '', phone: '' })
})

await ok('a phone number is one number: a Kenyan mobile in any of its usual writings, or a number from abroad with its +', () => {
  for (const good of ['0712 345 678', '0712345678', '+254 712 345 678', '+254712345678', '254712345678', '712345678', '0112345678', '(0712) 345-678', '0712.345.678', '+1 202 555 0147', '+44 7911 123456']) assert.equal(isPhoneNumber(good), true, good)
  for (const bad of ['', '   ', 'abc', '0712 34', '071234567', '0812345678', '0712345678901', '0712 345 678 / 0722 111 222', '+254', '+254 12', '1234567890123456', 'n/a', null, undefined]) assert.equal(isPhoneNumber(bad), false, String(bad))
})

await ok('the name, the ID number and the phone number are each checked, each with its own message, all at once', () => {
  assert.deepEqual(validateSignature({ fullName: 'Tim Technician', idNumber: '12345678', phone: '0712 345 678' }), {
    ok: true, errors: {}, clean: { fullName: 'Tim Technician', idNumber: '12345678', phone: '0712 345 678' },
  })
  const empty = validateSignature({ fullName: '', idNumber: '', phone: '' })
  assert.equal(empty.ok, false)
  assert.deepEqual(empty.errors, { fullName: 'Type your full name.', idNumber: 'Type your ID number.', phone: 'Type your phone number, for example 0712 345 678.' })
  assert.equal(validateSignature({ fullName: 'Tim', idNumber: '12345678', phone: '0712345678' }).errors.fullName, 'Type your full name: at least your first and last name.')
  assert.equal(validateSignature({ fullName: 'Tim 3 Technician', idNumber: '12345678', phone: '0712345678' }).errors.fullName, 'A name can only have letters, spaces, hyphens, apostrophes and full stops.')
  assert.match(validateSignature({ fullName: 'A'.repeat(60) + ' ' + 'B'.repeat(60), idNumber: '12345678', phone: '0712345678' }).errors.fullName, /^The name is too long \(100 letters at most\)\.$/)
  assert.equal(validateSignature({ fullName: 'Tim Technician', idNumber: '1234', phone: '0712345678' }).errors.idNumber, 'The ID number must be 5 to 20 letters or digits.')
  assert.equal(validateSignature({ fullName: 'Tim Technician', idNumber: '1'.repeat(21), phone: '0712345678' }).errors.idNumber, 'The ID number must be 5 to 20 letters or digits.')
  assert.equal(validateSignature({ fullName: 'Tim Technician', idNumber: '12345678', phone: '12345' }).errors.phone, 'This does not look like a phone number. Write it like 0712 345 678 or +254 712 345 678.')
  for (const name of ["Mary-Jane O'Neil Jr.", 'Wanjiru Njeri Kamau', 'ÑANDÚ Çelik', "D’Souza Ali"]) assert.equal(validateSignature({ fullName: name, idNumber: '12345678', phone: '0712345678' }).ok, true, name)
  for (const id of ['A123/456', '12 345 678', 'AB-12345', '12345']) assert.equal(validateSignature({ fullName: 'Tim Technician', idNumber: id, phone: '0712345678' }).ok, true, id)
  assert.equal(validateSignature({ fullName: 'Tim Technician', idNumber: '12345678-', phone: '0712345678' }).ok, false, 'an ID number cannot end with a symbol')
})

await ok('the limits the screen uses are the limits the database holds (checked against the SQL below)', () => {
  assert.deepEqual(SIGNATURE_LIMITS, { nameMin: 3, nameMax: 100, idMin: 5, idMax: 20, phoneDigitsMin: 9 })
})

await ok('the form starts with what the profile already knows, and the person can change every one', () => {
  assert.deepEqual(startingSignature(TIM), { fullName: 'Tim Technician', idNumber: '12345678', phone: '0712 345 678' })
  assert.deepEqual(startingSignature(SAM), { fullName: 'Sam Seller', idNumber: '', phone: '' }, 'a contact that is not a phone number is not put in the phone box')
  assert.deepEqual(startingSignature({}), { fullName: '', idNumber: '', phone: '' })
  assert.deepEqual(startingSignature(null), { fullName: '', idNumber: '', phone: '' })
})

await ok('the department boxes at the bottom are the document\'s own (Technical, Sales & Marketing), with the person\'s ticked, and Admin only for an admin department', () => {
  assert.deepEqual(departmentBoxes('technical'), [{ key: 'technical', label: 'Technical', ticked: true }, { key: 'sales', label: 'Sales & Marketing', ticked: false }])
  assert.deepEqual(departmentBoxes('sales'), [{ key: 'technical', label: 'Technical', ticked: false }, { key: 'sales', label: 'Sales & Marketing', ticked: true }])
  assert.deepEqual(departmentBoxes('admin').map((d) => [d.key, d.ticked]), [['technical', false], ['sales', false], ['admin', true]])
  assert.deepEqual(departmentBoxes(undefined).map((d) => d.ticked), [false, false], 'nobody is shown a department that is not theirs')
})

await ok('who has signed: a copy belongs to a person and a version; a member without one is "unsigned", an admin without one is "none" (nothing is asked of an admin)', () => {
  const rows = [copyOf(TIM), copyOf(SAM, { id: 2, codeVersion: '2025-01-01' })]
  assert.equal(signedCopy(rows, TIM.id).fullName, 'Tim Technician')
  assert.equal(signedCopy(rows, SAM.id), null, 'Sam signed only an older version')
  assert.equal(signedCopy(rows, SAM.id, '2025-01-01').id, 2)
  assert.equal(signedCopy(null, TIM.id), null)
  assert.equal(conductState(TIM, rows), 'signed')
  assert.equal(conductState(SAM, rows), 'unsigned')
  assert.equal(conductState(ANN, rows), 'none')
  assert.equal(conductState(ANN, [copyOf(ANN)]), 'signed', 'an admin who signs is signed')
  assert.equal(conductState(null, rows), 'none')
  assert.equal(conductState(SAM, [], CURRENT_CODE_VERSION), 'unsigned')
})

await ok('the count counts members only, and lists who has not signed', () => {
  const s = conductSummary([TIM, SAM, ANN], [copyOf(TIM)])
  assert.equal(s.total, 2)
  assert.equal(s.signed, 1)
  assert.deepEqual(s.unsigned.map((p) => p.id), ['u-sam'])
  assert.deepEqual(conductSummary([ANN], []), { signed: 0, unsigned: [], disagreed: [], total: 0 })
  assert.deepEqual(conductSummary(null, null), { signed: 0, unsigned: [], disagreed: [], total: 0 })
})

await ok('the moment of signing is shown in Kenya time (UTC+3), whatever the device\'s own time zone is', () => {
  assert.equal(signedOnLabel('2026-12-14T09:45:00+00:00'), '14 Dec 2026, 12:45 PM')
  assert.equal(signedOnLabel('2026-12-14T21:30:00Z'), '15 Dec 2026, 12:30 AM', 'across midnight in Kenya')
  assert.equal(signedDayKey('2026-12-14T21:30:00Z'), '2026-12-15')
  assert.equal(signedDayKey('2026-12-14T20:59:59Z'), '2026-12-14')
  assert.equal(signedOnLabel(''), '')
  assert.equal(signedOnLabel(null), '')
  assert.equal(signedDayKey(null), '')
})

await ok('what the database says is turned into plain words, and a missing update says so', () => {
  assert.equal(conductErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "coc_acceptance_once"' }), 'You have already signed this Code of Conduct.')
  assert.equal(conductErrorMessage({ message: 'duplicate key value violates unique constraint "coc_acceptance_once"' }), 'You have already signed this Code of Conduct.')
  assert.equal(conductErrorMessage({ message: 'You can only sign the Code of Conduct for yourself.' }), 'You can only sign the Code of Conduct for yourself.')
  assert.equal(conductErrorMessage({ code: '42501', message: 'new row violates row-level security policy for table "code_of_conduct_acceptances"' }), 'You can only sign the Code of Conduct for yourself.')
  assert.equal(conductErrorMessage({ message: 'A signed Code of Conduct cannot be changed or removed.' }), 'A signed Code of Conduct cannot be changed or removed.')
  assert.equal(conductErrorMessage({ code: '23514', message: 'new row for relation "code_of_conduct_acceptances" violates check constraint "coc_acceptance_filled"' }), 'Please check your full name, ID number and phone number, then submit again.')
  assert.equal(conductErrorMessage({ code: 'PGRST205', message: "Could not find the table 'public.code_of_conduct_acceptances' in the schema cache" }), CONDUCT_NEEDS_UPDATE)
  assert.equal(conductErrorMessage({ code: '42P01', message: 'relation "public.code_of_conduct_acceptances" does not exist' }), CONDUCT_NEEDS_UPDATE)
  // the code alone is enough (PostgREST and PostgreSQL always send it; the words can change between versions) ...
  assert.equal(conductErrorMessage({ code: 'PGRST205', message: 'whatever the words are' }), CONDUCT_NEEDS_UPDATE)
  assert.equal(conductErrorMessage({ code: '42P01', message: '' }), CONDUCT_NEEDS_UPDATE)
  assert.equal(conductErrorMessage({ code: 'PGRST205' }), CONDUCT_NEEDS_UPDATE)
  // ... and so are the words alone (an Error thrown while reading a table carries no code)
  assert.equal(conductErrorMessage({ message: "Could not find the table 'public.code_of_conduct_acceptances' in the schema cache" }), CONDUCT_NEEDS_UPDATE)
  assert.equal(conductErrorMessage({ message: 'relation "public.code_of_conduct_acceptances" does not exist' }), CONDUCT_NEEDS_UPDATE)
  // a table of another name is not this one
  assert.equal(conductErrorMessage({ message: "Could not find the table 'public.something_else' in the schema cache" }), 'Your signature could not be saved. Please try again.')
  assert.equal(conductErrorMessage({ message: 'boom' }), 'Your signature could not be saved. Please try again.')
  assert.equal(conductErrorMessage(null), '')
  assert.equal(CONDUCT_NEEDS_UPDATE, 'This needs update 54 in the database: run supabase/update-54-migration.sql first.')
  assert.equal(conductLoadMessage(new Error('code_of_conduct_acceptances: relation "public.code_of_conduct_acceptances" does not exist')), CONDUCT_NEEDS_UPDATE, 'reading the copies throws an Error with the database\'s words')
  assert.equal(conductLoadMessage(new Error('code_of_conduct_acceptances: Failed to fetch')), 'The Code of Conduct could not be loaded. Check the connection and try again.')
})

await ok('the app reads a signed copy as the database holds it, and writes only what the person typed (the department and the time are the database\'s)', () => {
  const row = { id: 3, user_id: 'u-tim', code_version: '2026-12-11', full_name: 'Tim Technician', id_number: '12345678', phone: '0712 345 678', department: 'technical', accepted_at: '2026-12-14T09:45:00+00:00' }
  assert.deepEqual(mapConductAcceptance(row), { id: 3, userId: 'u-tim', codeVersion: '2026-12-11', fullName: 'Tim Technician', idNumber: '12345678', phone: '0712 345 678', department: 'technical', acceptedAt: '2026-12-14T09:45:00+00:00' })
  const fields = conductAcceptanceToDbFields('u-tim', '2026-12-11', { fullName: ' Tim Technician ', idNumber: '12345678', phone: ' 0712 345 678 ' })
  assert.deepEqual(fields, { user_id: 'u-tim', code_version: '2026-12-11', full_name: 'Tim Technician', id_number: '12345678', phone: '0712 345 678' })
  assert.ok(!('department' in fields) && !('accepted_at' in fields), 'the browser never says which department or when')
})

// ======================================================================================================================
// 3. The SQL: the same rules in the real database
// ======================================================================================================================
const mig = read('supabase/update-54-migration.sql')
const code = noComments(mig)
const table = section(code, 'create table if not exists public.code_of_conduct_acceptances', 'alter table public.code_of_conduct_acceptances enable row level security;')

await ok('a signed copy keeps who, which version, the three things typed, the department and the moment, all required; deleting the account removes its copy', () => {
  assert.match(table, /user_id\s+uuid not null references public\.profiles\(id\) on delete cascade/)
  assert.match(table, /code_version text not null check \(code_version ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$'\)/)
  for (const col of ['full_name', 'id_number', 'phone']) assert.match(table, new RegExp(`${col}\\s+text not null`), col)
  assert.match(table, /department\s+text not null check \(department in \('sales', 'technical', 'admin'\)\)/)
  assert.match(table, /accepted_at\s+timestamptz not null default now\(\)/)
})

await ok('the database asks for no more than the screen does, and for the same numbers: a name, an ID number of 5 to 20 and a phone number of at least 9 digits', () => {
  const check = section(table, 'constraint coc_acceptance_filled check (', 'constraint coc_acceptance_once')
  const L = SIGNATURE_LIMITS
  assert.match(check, new RegExp(`full_name, '\\^\\[ \\\\t\\\\r\\\\n\\]\\+\\|\\[ \\\\t\\\\r\\\\n\\]\\+\\$', '', 'g'\\)\\) >= ${L.nameMin}\\b`), 'name: at least the shortest name')
  assert.match(check, new RegExp(`id_number, '[^']+', '', 'g'\\)\\) between ${L.idMin} and ${L.idMax}\\b`), 'ID number: the shortest to the longest')
  assert.match(check, new RegExp(`phone, '\\[\\^0-9\\]', '', 'g'\\)\\) >= ${L.phoneDigitsMin}\\b`), 'phone: its digits')
  assert.match(table, /constraint coc_acceptance_once unique \(user_id, code_version\)/, 'one signed copy per person and version')
})

await ok('a person reads their own copy and an admin reads everyone\'s; a person can add a copy for themselves only; there is NO rule to change or delete one', () => {
  assert.match(code, /alter table public\.code_of_conduct_acceptances enable row level security;/)
  assert.match(code, /create policy "coc_select_own_or_admin" on public\.code_of_conduct_acceptances for select using \(user_id = auth\.uid\(\) or public\.is_admin\(\)\);/)
  assert.match(code, /create policy "coc_insert_own" on public\.code_of_conduct_acceptances for insert with check \(auth\.uid\(\) is not null and user_id = auth\.uid\(\)\);/)
  const policies = code.match(/create policy "[^"]+" on public\.code_of_conduct_acceptances for (\w+)/g) || []
  assert.deepEqual(policies.map((p) => p.split(' ').pop()).sort(), ['insert', 'select'], 'two rules, and neither is an update or a delete or "all"')
})

await ok('the database, not the browser, says who signed, which department and when; and signing for somebody else is refused', () => {
  const fn = section(code, 'create or replace function public.coc_acceptance_before_insert()', 'create trigger trg_coc_acceptance_before_insert')
  assert.match(fn, /security definer set search_path = public/)
  assert.match(fn, /if me is null then return new; end if;/, 'only the SQL editor and the server\'s own key (nobody signed in) can load a copy as it is')
  assert.match(fn, /new\.user_id is distinct from me then raise exception 'You can only sign the Code of Conduct for yourself\.'/)
  assert.match(fn, /select department into dept from public\.profiles where id = me;\s+new\.department := coalesce\(dept, new\.department\);/)
  assert.match(fn, /new\.accepted_at := now\(\);/)
  assert.match(code, /create trigger trg_coc_acceptance_before_insert before insert on public\.code_of_conduct_acceptances\s+for each row execute function public\.coc_acceptance_before_insert\(\);/)
})

await ok('after signing nothing can be changed or removed by anyone signed in, an admin or the Director included (a trigger, as well as having no rule)', () => {
  const fn = section(code, 'create or replace function public.coc_acceptance_locked()', 'create trigger trg_coc_acceptance_locked')
  assert.match(fn, /security definer set search_path = public/)
  assert.match(fn, /if auth\.uid\(\) is not null and exists \(select 1 from public\.profiles where id = old\.user_id\) then\s+raise exception 'A signed Code of Conduct cannot be changed or removed\.';/)
  assert.match(fn, /if tg_op = 'DELETE' then return old; end if;/)
  assert.match(code, /create trigger trg_coc_acceptance_locked before update or delete on public\.code_of_conduct_acceptances\s+for each row execute function public\.coc_acceptance_locked\(\);/)
  assert.ok(!/\bis_admin\(\)/.test(fn), 'and there is no way round it for an admin')
})

await ok('the two functions are the database\'s own business, and the script can be run again', () => {
  for (const f of ['coc_acceptance_before_insert', 'coc_acceptance_locked']) {
    assert.match(code, new RegExp(`revoke all on function public\\.${f}\\(\\) from public, anon, authenticated;`), f)
    assert.ok(!new RegExp(`grant execute on function public\\.${f}`).test(code), `${f} is never granted to anyone`)
  }
  assert.match(code, /drop trigger if exists trg_coc_acceptance_before_insert on public\.code_of_conduct_acceptances;/)
  assert.match(code, /drop trigger if exists trg_coc_acceptance_locked on public\.code_of_conduct_acceptances;/)
  assert.match(code, /drop policy if exists "coc_select_own_or_admin" on public\.code_of_conduct_acceptances;/)
  assert.match(code, /drop policy if exists "coc_insert_own" on public\.code_of_conduct_acceptances;/)
  assert.ok(!/delete\s+from\s+public\.code_of_conduct_acceptances|update\s+public\.code_of_conduct_acceptances|truncate/i.test(code), 'the script never touches a signed copy')
})

// ======================================================================================================================
// 4. The screens and the app
// ======================================================================================================================
await ok('"My profile" has a Code of Conduct tab after Leave, for every kind of person; it opens the reader', () => {
  const pf = read('src/components/ProfileForm.jsx')
  const leave = pf.indexOf("key: 'leave'"), conduct = pf.indexOf("key: 'conduct'")
  assert.ok(leave > 0 && conduct > leave, 'after Leave')
  assert.match(pf, /if \(conduct\) tabs\.push\(\{ key: 'conduct', label: 'Code of Conduct', badge: conductBadge, badgeClass: 'sns-badge-progress' \}\)/)
  assert.match(pf, /tab === 'conduct' && conduct \?/)
  assert.match(read('src/components/Header.jsx'), /conduct=\{profileExtras\.conduct\} conductBadge=\{profileExtras\.conductBadge\}/)
  const app = read('src/App.jsx')
  assert.match(app, /conduct: <ConductTab profile=\{currentUser\} acceptances=\{conductRows\} disagreements=\{disagreeRows\} loaded=\{conductLoaded\} error=\{conductError\} onSign=\{handleSignConduct\} onDisagree=\{handleDisagreeConduct\} \/>/)
  assert.match(app, /conductBadge: conductLoaded && !conductError && conductState\(currentUser, conductRows\) === 'unsigned' \? '1' : undefined/, 'a small badge on the tab until a member has signed, and never for an admin')
})

await ok('the reader shows the whole Code, with Agree and Disagree under the acknowledgement; Agree asks for Full Name, ID Number and Phone Number; Submit asks "are you sure"', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  assert.match(src, /<input type="checkbox" checked=\{choice === 'agree'\} onChange=\{\(\) => pick\('agree'\)\} \/>[^\n]*<span>Agree<\/span>/)
  assert.match(src, /<input type="checkbox" checked=\{choice === 'disagree'\} disabled=\{recorded\} onChange=\{\(\) => pick\('disagree'\)\} \/>[^\n]*<span>Disagree<\/span>/)
  assert.match(src, /setChoice\(\(c\) => \(c === which \? null : which\)\)/, 'one or the other, never both')
  for (const label of ['Full Name', 'ID Number', 'Phone Number']) assert.ok(src.includes(`label="${label}"`), label)
  assert.match(src, /choice === 'agree' && \(\s+<form/, 'the three boxes only appear after Agree')
  assert.match(src, /<button type="submit" ref=\{submitRef\} className="sns-coc-submit" disabled=\{busy\}>\{busy \? 'Submitting…' : 'Submit'\}<\/button>/)
  assert.match(src, /title="Sign the Code of Conduct\?"\s+confirmLabel="Submit"/, 'one more "are you sure", because it cannot be changed afterwards')
  assert.match(src, /Once you submit, this is your signed copy and it cannot be edited or removed\./)
  assert.match(src, /setConfirm\(result\.clean\)/, 'only what passed the checks reaches the question')
})

await ok('Disagree is recorded (Update 55): a reason box, a button, one more "are you sure", and a recorded notice; it is sent from exactly one place', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  const form = section(src, "{choice === 'disagree' && !recorded && (", "{choice === 'agree' && (")
  assert.match(form, /<form ref=\{disagreeFormRef\} onSubmit=\{submitDisagree\}/)
  assert.match(form, /What do you disagree with\? \(optional\)/, 'the reason is optional')
  assert.match(form, /Record that I disagree/)
  assert.ok(!/onSign/.test(form), 'recording a disagreement is not signing')
  assert.match(src, /title="Record that you disagree\?"\s+confirmLabel="Record"/, 'one more "are you sure", because it cannot be changed afterwards')
  assert.equal((src.match(/await onDisagree\(/g) || []).length, 1, 'recorded from exactly one place: after the confirmation')
  assert.match(src, /async function recorded_\(\)[\s\S]*answer = await onDisagree\(clean\)/)
  assert.equal((src.match(/await onSign\(/g) || []).length, 1, 'a signature is sent from exactly one place: after the confirmation')
  assert.match(src, /async function confirmed\(\)[\s\S]*answer = await onSign\(clean\)/)
  assert.ok(!/nothing has been saved/.test(src), 'the old words, which said nothing is saved, are gone')
  // once recorded: a notice with the date and the reason, Disagree locked, Agree still possible
  const notice = section(src, '{recorded && (', "{choice === 'disagree' && !recorded && (")
  assert.match(notice, /You recorded that you disagree<\/strong> on \{signedOnLabel\(disagreement\.disagreedAt\)\}/)
  assert.match(notice, /If you change your mind, tick Agree and sign\. Your earlier answer stays on record\./)
})

await ok('the details typed are written at the bottom of the Code like a signature: Full Name, ID Number, Phone Number, the department, and when', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  const lines = section(src, 'function SignedLines({ copy })', '// code : a version')
  for (const dt of ['Full Name:', 'ID Number:', 'Phone Number:', 'Department:', 'Signed:']) assert.ok(lines.includes(`<dt>${dt}</dt>`), dt)
  assert.match(lines, /<dd>\{copy\.fullName\}<\/dd>/)
  assert.match(lines, /<dd>\{copy\.idNumber\}<\/dd>/)
  assert.match(lines, /<dd>\{copy\.phone\}<\/dd>/)
  assert.match(lines, /<DepartmentBoxes department=\{copy\.department\} \/>/)
  assert.match(lines, /Electronically on \{signedOnLabel\(copy\.acceptedAt\)\} \(Kenya time\)/)
  assert.match(src, /\{signed \? <SignedLines copy=\{signed\} \/> : children\}/, 'once signed, the lines replace the answer')
})

await ok('a signed copy cannot be edited from the screen: it has no input, no form and no way to sign again, and the app only ever INSERTS a copy', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  assert.match(src, /const canSign = Boolean\(onSign && profile && !acceptance\)/, 'with a signed copy there is no Answer at all')
  const lines = section(src, 'function SignedLines({ copy })', '// code : a version')
  assert.ok(!/<input|<textarea|<select|<form|contentEditable/i.test(lines), 'the lines at the bottom are text')
  const everywhere = walk('src').filter((f) => /\.(js|jsx)$/.test(f))
  for (const f of everywhere) {
    const text = read(f)
    assert.ok(!/code_of_conduct_acceptances'\)\s*\.(update|delete|upsert)\(/.test(text.replace(/\n\s*/g, '')), `${f}: a signed copy is never updated, deleted or replaced`)
  }
  const app = read('src/App.jsx')
  assert.equal((app.match(/from\('code_of_conduct_acceptances'\)/g) || []).length, 1, 'one place talks to the table for writing')
  assert.match(app, /from\('code_of_conduct_acceptances'\)\.insert\(/)
  assert.match(read('src/lib/dataCore.js'), /code_of_conduct_acceptances[^\n]*exportOnly: true/, 'a backup file can be saved but never restores (or overwrites) a signed copy')
})

await ok('the Print / Save as PDF button is only there when there is a signed copy to print', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  assert.match(src, /\{acceptance && <button type="button" className="sns-btn-secondary" onClick=\{\(\) => window\.print\(\)\}>/)
  assert.equal((src.match(/window\.print\(\)/g) || []).length, 1)
})

await ok('the reader is a proper dialog: Escape closes it, Tab stays inside, focus goes back where it was; the "are you sure" box is a small dialog of its own', () => {
  const src = read('src/components/CodeOfConduct.jsx')
  assert.match(src, /role="dialog" aria-modal="true" aria-label="Code of Conduct"/)
  assert.match(src, /function onKeyDown\(e\) \{\s+if \(e\.key === 'Escape'\) \{\s+e\.stopPropagation\(\); onClose\(\); return/)
  // the box: Escape closes only it, Tab goes round its two buttons, it opens on Cancel and the cursor returns to Submit when it goes
  assert.match(src, /function confirmKeys\(e, cancel\) \{\s+if \(e\.key === 'Escape'\) \{ e\.stopPropagation\(\); cancel\(\); return \}/)
  assert.match(src, /<div data-coc-confirm="true" ref=\{confirmRef\} onKeyDown=\{\(e\) => confirmKeys\(e, cancelConfirm\)\}>/)
  assert.match(src, /<div data-coc-confirm="true" ref=\{confirmRef\} onKeyDown=\{\(e\) => confirmKeys\(e, cancelRecord\)\}>/, 'the box that records a disagreement is a dialog of its own in the same way')
  assert.match(src, /const cancelConfirm = \(\) => \{ setConfirm\(null\); setBackToSubmit\(\(n\) => n \+ 1\) \}/)
  assert.match(src, /confirmRef\.current\.querySelector\('button'\)/, 'the first button of the box is Cancel')
  assert.match(src, /setFailure\(answer\.message \|\| 'Your signature could not be saved\. Please try again\.'\); setBackToSubmit/, 'after a refusal the cursor returns to Submit')
  // once signed (or, from Update 55, once a disagreement is recorded), the cursor that was on the box's button is brought back inside the reader
  assert.match(src, /const answered = Boolean\(acceptance \|\| disagreement\)/)
  assert.match(src, /if \(answered && root\.current && closeButton\.current && !root\.current\.contains\(document\.activeElement\)\) closeButton\.current\.focus\(\)/)
  assert.match(src, /e\.shiftKey && document\.activeElement === first/)
  assert.match(src, /if \(before && before\.focus\) before\.focus\(\)/)
  assert.match(src, /document\.body\.classList\.add\('sns-coc-open'\)/)
  assert.match(src, /createPortal\(/, 'it is drawn on the page itself, over the profile window')
})

await ok('a message such as "Code of Conduct signed." never covers the reader\'s Print and Close buttons: the toast has a class and, while the reader is open, the stylesheet puts it at the bottom', () => {
  assert.match(read('src/components/shared.jsx'), /<div className="no-print sns-toast" style=\{\{ position: 'fixed', top: '1rem', right: '1rem', zIndex: 60 \}\}>/)
  assert.match(read('src/styles/index.css'), /body\.sns-coc-open \.sns-toast \{ top: auto !important; bottom: 1\.2rem; \}/)
})

await ok('a member who has not signed is told on their dashboard, until they have; an admin never is; nobody is told before it is known', () => {
  const member = read('src/components/MemberDashboard.jsx')
  assert.match(member, /const conductAnswerNow = conduct && conduct\.loaded && !conduct\.error \? conductAnswer\(currentUser, conduct\.rows, conduct\.disagreements \|\| \[\]\) : 'unknown'/)
  assert.match(member, /const openConduct = \(\) => setProfileRequest\(\{ tab: 'conduct', n: Date\.now\(\) \}\)/)
  assert.match(member, /<ConductBanner state=\{conductAnswerNow === 'unsigned' \|\| conductAnswerNow === 'disagreed' \? conductAnswerNow : 'signed'\} onOpen=\{openConduct\} \/>/)
  const src = read('src/components/CodeOfConduct.jsx')
  assert.match(src, /export function ConductBanner\(\{ state, onOpen \}\) \{\s+if \(state === 'disagreed'\) \{[\s\S]*?\n  if \(state !== 'unsigned'\) return null/)
  assert.ok(!/ConductBanner/.test(read('src/components/AdminDashboard.jsx')), 'the admin dashboard has no notice')
  // it has style names of its own: the "please update your profile" notice is found by its name (by the screen's tests and by anything
  // that styles it), and this one must never be mistaken for it
  const banner = src.slice(src.indexOf('export function ConductBanner'), src.indexOf('// ---- what an admin sees'))
  assert.ok(!/sns-profile-banner/.test(banner), 'the Code of Conduct notice does not borrow the profile notice\'s names')
  for (const name of ['sns-conduct-banner', 'sns-conduct-banner-icon', 'sns-conduct-banner-text', 'sns-conduct-banner-title', 'sns-conduct-banner-btn']) assert.ok(banner.includes(`"${name}`) || banner.includes(` ${name}"`) || banner.includes(` ${name} `), `uses ${name}`)
  const css = read('src/styles/index.css')
  assert.match(css, /\.sns-conduct-banner \{[^}]*var\(--stamp-pale\)/, 'drawn like the profile notice, in the theme colours')
  assert.match(css, /@media \(max-width: 40rem\) \{\s*\.sns-conduct-banner \{ flex-wrap: wrap; \}/, 'wraps on a phone')
  assert.match(css, /\.sns-conduct-banner-btn \{ width: 100%; \}/)
})

await ok('an admin sees who has signed: a badge on every person and a count in the Staff list, and the signed copy on the person\'s page', () => {
  const team = read('src/components/TeamList.jsx')
  assert.match(team, /\{conductKnown && <ConductBadge person=\{m\} acceptances=\{conductRows\} disagreements=\{disagreeRows\} \/>\}/)
  assert.match(team, /Code of Conduct: <strong>\{signedInfo\.signed\} of \{signedInfo\.total\}<\/strong>/)
  assert.match(team, /Show only those who have not signed/)
  const detail = read('src/components/StaffDetail.jsx')
  assert.match(detail, /\{conduct && <Section title="Code of Conduct"><ConductStatus person=\{member\} acceptances=\{conduct\.rows\} disagreements=\{conduct\.disagreements \|\| \[\]\} loaded=\{conduct\.loaded\} error=\{conduct\.error\} \/><\/Section>\}/)
  const admin = read('src/components/AdminDashboard.jsx')
  assert.match(admin, /conduct=\{extras && extras\.conduct\}/)
})

await ok('the Code keeps the company\'s font: Calibri, and Carlito (the same letter widths) on a device without Calibri, shipped with its licence', () => {
  const css = read('src/styles/index.css')
  assert.match(css, /\.sns-coc-paper \{[^}]*font-family: Calibri, Carlito, 'Segoe UI', Arial, sans-serif;/)
  for (const [file, weight, style] of [['Regular', 400, 'normal'], ['Bold', 700, 'normal'], ['Italic', 400, 'italic']]) {
    assert.ok(css.includes(`@font-face { font-family: 'Carlito'; font-style: ${style}; font-weight: ${weight}; font-display: swap; src: url('../assets/fonts/Carlito-${file}.woff2') format('woff2'); }`), file)
    assert.ok(existsSync(here(`src/assets/fonts/Carlito-${file}.woff2`)), `${file} is in the package`)
    assert.ok(statSync(here(`src/assets/fonts/Carlito-${file}.woff2`)).size > 20000, `${file} is a real font file`)
  }
  assert.ok(existsSync(here('src/assets/fonts/OFL.txt')) && existsSync(here('public/fonts/Carlito-OFL.txt')), 'the licence travels with the fonts, and is served with the site')
  assert.match(read('public/fonts/Carlito-OFL.txt'), /SIL OPEN FONT LICENSE|Open Font License/i)
  assert.ok(existsSync(here('src/assets/coc-logo.png')), 'the letterhead logo')
})

await ok('the paper is a white page with dark writing in Light and Dark mode alike, and the printout is a clean A4 page', () => {
  const css = read('src/styles/index.css')
  const paper = section(css, '.sns-coc-paper {', '}')
  assert.match(paper, /background: #fff|background: #ffffff/i, 'always white')
  assert.match(paper, /color: #1E2A36/i, 'with the document\'s own dark writing')
  assert.match(css, /@media print \{[\s\S]*@page \{ size: A4/, 'A4')
  assert.match(css, /@media print \{[\s\S]*body\.sns-coc-open #root \{ display: none !important; \}/, 'printing the Code prints only the Code, not the dashboard under it')
  assert.match(css, /\.sns-coc-bar \{ display: none !important; \}/, 'and none of the screen furniture')
})

console.log(`${n} Code of Conduct checks passed`)
