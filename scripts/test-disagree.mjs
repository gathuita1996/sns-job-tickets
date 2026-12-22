// Update 55: "Disagree" on the Code of Conduct is recorded. Before, ticking Disagree saved nothing, so there was no record that somebody
// disagreed. Now a member can record that they disagree (with an optional short reason). The record is kept with the department and the
// moment, nobody can change or remove it, the member can still read the Code again and sign later (and then both are kept), and the
// Director and the other admins can see who disagreed, and why.
// Plain logic and plain files only (no browser, no database): the answers a person has, the reason, the words shown for each database
// refusal, the SQL that gives the real database the same rules (compared with the numbers in the app), and how the app is wired.
// The same rules are also run against a real PostgreSQL by the maintainer's database tests, and the screens are driven by the
// maintainer's UI tests; those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  CONDUCT_DISAGREE_NEEDS_UPDATE, CURRENT_CODE_VERSION, DISAGREE_REASON_MAX, cleanReason, conductAnswer, conductState, conductSummary, disagreeErrorMessage,
  disagreementFor, reasonLength, validateReason,
} from '../src/lib/codeOfConduct.js'
import { conductDisagreementToDbFields, mapConductDisagreement } from '../src/lib/mappers.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

const TIM = { id: 'u-tim', role: 'member', department: 'technical', fullName: 'Tim Technician' }
const SAM = { id: 'u-sam', role: 'member', department: 'sales', fullName: 'Sam Seller' }
const EVE = { id: 'u-eve', role: 'member', department: 'sales', fullName: 'Eve Employee' }
const ANN = { id: 'u-ann', role: 'admin', department: 'admin', fullName: 'Ann Admin' }
const OLD_VERSION = '2025-01-01'
const dis = (user, over = {}) => ({ id: 1, userId: user.id, codeVersion: CURRENT_CODE_VERSION, reason: '', department: user.department, disagreedAt: '2026-12-21T13:30:00+00:00', ...over })
const sig = (user, over = {}) => ({ id: 9, userId: user.id, codeVersion: CURRENT_CODE_VERSION, fullName: user.fullName, idNumber: '12345678', phone: '0712 345 678', department: user.department, acceptedAt: '2026-12-22T08:00:00+00:00', ...over })

// ======================================================================================================================
// 1. what a person has answered
// ======================================================================================================================
await ok('finding a recorded answer: the person and the version both have to match, and nothing breaks on missing lists', () => {
  const rows = [dis(TIM), dis(SAM, { codeVersion: OLD_VERSION })]
  assert.equal(disagreementFor(rows, TIM.id).userId, TIM.id)
  assert.equal(disagreementFor(rows, SAM.id), null, 'an answer to an older version is not an answer to this one')
  assert.equal(disagreementFor(rows, SAM.id, OLD_VERSION).userId, SAM.id)
  assert.equal(disagreementFor(rows, EVE.id), null)
  for (const empty of [[], null, undefined]) assert.equal(disagreementFor(empty, TIM.id), null)
})

await ok('a member is "unsigned" until they answer, "disagreed" once they record it, and "signed" once they sign (signing wins)', () => {
  assert.equal(conductAnswer(TIM, [], []), 'unsigned')
  assert.equal(conductAnswer(TIM, [], [dis(TIM)]), 'disagreed')
  assert.equal(conductAnswer(TIM, [sig(TIM)], []), 'signed')
  assert.equal(conductAnswer(TIM, [sig(TIM)], [dis(TIM)]), 'signed', 'disagreed first, then changed their mind and signed')
  assert.equal(conductAnswer(TIM, [], [dis(TIM, { codeVersion: OLD_VERSION })]), 'unsigned', 'an old answer does not count for the new version')
  assert.equal(conductAnswer(TIM, [], [dis(SAM)]), 'unsigned', 'somebody else\'s answer is not mine')
  assert.equal(conductAnswer(TIM, [], undefined), 'unsigned')
  assert.equal(conductAnswer(TIM, [], null), 'unsigned')
})

await ok('an admin is asked nothing, so is "none" unless they answered themselves; no person at all is "none"', () => {
  assert.equal(conductAnswer(ANN, [], []), 'none')
  assert.equal(conductAnswer(ANN, [sig(ANN)], []), 'signed')
  assert.equal(conductAnswer(ANN, [], [dis(ANN)]), 'disagreed')
  assert.equal(conductAnswer(null, [], [dis(ANN)]), 'none')
  assert.equal(conductAnswer(undefined, [], []), 'none')
})

await ok('signing is unchanged by Disagree: the old three-state rule still reads the same', () => {
  for (const p of [TIM, ANN]) for (const rows of [[], [sig(p)]]) assert.equal(conductState(p, rows), rows.length ? 'signed' : (p.role === 'admin' ? 'none' : 'unsigned'))
})

await ok('the staff summary counts who disagreed, among those who have not signed, and never counts admins', () => {
  const people = [TIM, SAM, EVE, ANN]
  const none = conductSummary(people, [], undefined, [])
  assert.deepEqual([none.signed, none.unsigned.length, none.disagreed.length, none.total], [0, 3, 0, 3])
  const some = conductSummary(people, [sig(SAM)], undefined, [dis(TIM), dis(ANN)])
  assert.deepEqual([some.signed, some.unsigned.map((p) => p.id), some.disagreed.map((p) => p.id), some.total], [1, [TIM.id, EVE.id], [TIM.id], 3])
  const changedMind = conductSummary(people, [sig(TIM)], undefined, [dis(TIM)])
  assert.equal(changedMind.disagreed.length, 0, 'a person who disagreed and then signed is not counted as disagreeing')
  assert.equal(changedMind.signed, 1)
  const oldOnly = conductSummary(people, [], undefined, [dis(TIM, { codeVersion: OLD_VERSION })])
  assert.equal(oldOnly.disagreed.length, 0)
  assert.equal(conductSummary(people, [], undefined, undefined).disagreed.length, 0, 'the answers may not be loaded (update 55 not applied yet)')
  assert.deepEqual(conductSummary(null, null).disagreed, [])
})

// ======================================================================================================================
// 2. the reason
// ======================================================================================================================
await ok('the reason is tidied to one line, the way the database tidies it', () => {
  assert.equal(cleanReason('  I do not\tagree \n\n with   clause 4  '), 'I do not agree with clause 4')
  assert.equal(cleanReason(''), '')
  assert.equal(cleanReason('   \n\t '), '')
  assert.equal(cleanReason(null), '')
  assert.equal(cleanReason(undefined), '')
  assert.equal(cleanReason('line one\r\nline two'), 'line one line two')
})

await ok('the reason is optional, and 500 letters is allowed but 501 is not', () => {
  assert.equal(DISAGREE_REASON_MAX, 500)
  assert.deepEqual(validateReason(''), { ok: true, error: '', clean: '' })
  assert.deepEqual(validateReason('   '), { ok: true, error: '', clean: '' })
  assert.equal(validateReason('a'.repeat(500)).ok, true)
  const long = validateReason('a'.repeat(501))
  assert.equal(long.ok, false)
  assert.equal(long.error, 'The reason is too long (500 letters at most; it is 501).')
})

await ok('spaces and line breaks are not counted twice: 500 letters with extra spaces round them still fit', () => {
  assert.equal(validateReason('   ' + 'a'.repeat(500) + '\n\n  ').ok, true)
  assert.equal(validateReason('a '.repeat(250).trim()).ok, true)
  assert.equal(reasonLength('  ab   cd  '), 5)
})

await ok('letters are counted as the database counts them (an emoji is one letter), so what the screen allows the database allows', () => {
  assert.equal(reasonLength('\u{1F44E}'), 1)
  assert.equal(validateReason('\u{1F44E}'.repeat(500)).ok, true)
  assert.equal(validateReason('\u{1F44E}'.repeat(501)).ok, false)
  assert.equal(validateReason('\u{1F44E}'.repeat(501)).error, 'The reason is too long (500 letters at most; it is 501).')
  assert.equal(reasonLength('Karibu \u00e9\u00e8'), 9)
})

await ok('what is saved: one tidy line, and nothing typed means no reason (null), the same as validate/clean say', () => {
  assert.deepEqual(conductDisagreementToDbFields('u1', '2026-12-11', '  too   strict \n'), { user_id: 'u1', code_version: '2026-12-11', reason: 'too strict' })
  assert.equal(conductDisagreementToDbFields('u1', '2026-12-11', '').reason, null)
  assert.equal(conductDisagreementToDbFields('u1', '2026-12-11', ' \n\t ').reason, null)
  assert.equal(conductDisagreementToDbFields('u1', '2026-12-11', null).reason, null)
  assert.equal(conductDisagreementToDbFields('u1', '2026-12-11', undefined).reason, null)
  // the screen's tidy-up and the one that is sent are one and the same, for any text
  const pieces = ['a', ' ', '  ', '\t', '\n', '\r\n', 'bc', '\u00e9', '\u{1F44E}', '.', 'x y']
  let seed = 7
  const next = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  for (let i = 0; i < 400; i++) {
    const text = Array.from({ length: Math.floor(next() * 12) }, () => pieces[Math.floor(next() * pieces.length)]).join('')
    assert.equal(conductDisagreementToDbFields('u', 'v', text).reason, cleanReason(text) || null, JSON.stringify(text))
  }
})

await ok('only the user, the version and the reason are sent: the database writes the department and the time itself', () => {
  assert.deepEqual(Object.keys(conductDisagreementToDbFields('u1', '2026-12-11', 'x')).sort(), ['code_version', 'reason', 'user_id'])
})

await ok('a saved row is read back with the same names, and no reason reads as an empty text', () => {
  const row = { id: 5, user_id: 'u-tim', code_version: '2026-12-11', reason: null, department: 'technical', disagreed_at: '2026-12-21T13:30:00+00:00' }
  assert.deepEqual(mapConductDisagreement(row), { id: 5, userId: 'u-tim', codeVersion: '2026-12-11', reason: '', department: 'technical', disagreedAt: '2026-12-21T13:30:00+00:00' })
  assert.equal(mapConductDisagreement({ ...row, reason: 'too strict' }).reason, 'too strict')
})

// ======================================================================================================================
// 3. the words shown when the database refuses
// ======================================================================================================================
await ok('every refusal the database can give has its own plain words', () => {
  const msg = (error) => disagreeErrorMessage(error)
  assert.equal(msg(null), '')
  assert.equal(msg({ code: '23505', message: 'duplicate key value violates unique constraint "coc_disagreement_once"' }), 'You have already recorded your answer to this Code of Conduct.')
  assert.equal(msg({ message: 'You have already signed this Code of Conduct.' }), 'You have already signed this Code of Conduct.')
  assert.equal(msg({ message: 'You can only record your own answer to the Code of Conduct.' }), 'You can only record your own answer to the Code of Conduct.')
  assert.equal(msg({ message: 'A recorded answer to the Code of Conduct cannot be changed or removed.' }), 'A recorded answer cannot be changed or removed.')
  assert.equal(msg({ message: 'Please keep the reason to 500 letters or fewer.' }), 'Please keep the reason to 500 letters or fewer.')
  assert.equal(msg({ code: '23514', message: 'new row violates check constraint "coc_disagreement_reason"' }), 'Please keep the reason to 500 letters or fewer.')
  assert.equal(msg({ code: 'PGRST205', message: "Could not find the table 'public.code_of_conduct_disagreements' in the schema cache" }), CONDUCT_DISAGREE_NEEDS_UPDATE)
  assert.equal(msg({ code: '42P01', message: 'relation "code_of_conduct_disagreements" does not exist' }), CONDUCT_DISAGREE_NEEDS_UPDATE)
  assert.equal(msg({ code: '42501', message: 'new row violates row-level security policy for table "code_of_conduct_disagreements"' }), 'You can only record your own answer to the Code of Conduct.')
  assert.equal(msg({ message: 'network down' }), 'Your answer could not be saved. Please try again.')
  assert.equal(disagreeErrorMessage({ message: 'network down' }, 'custom'), 'custom')
  assert.ok(CONDUCT_DISAGREE_NEEDS_UPDATE.includes('update-55-migration.sql'))
})

// ======================================================================================================================
// 4. the SQL gives the real database the same rules
// ======================================================================================================================
const SQL = read('supabase/update-55-migration.sql')
const sql = noComments(SQL)
const disagreeSql = sql.slice(sql.indexOf('create table if not exists public.code_of_conduct_disagreements'), sql.indexOf('warning_letter_counters'))

await ok('the table holds one answer per person and version, with the reason at most as long as the app allows', () => {
  assert.ok(/create table if not exists public\.code_of_conduct_disagreements/.test(disagreeSql))
  assert.ok(new RegExp(`char_length\\(reason\\) between 1 and ${DISAGREE_REASON_MAX}\\)`).test(disagreeSql), 'check constraint')
  assert.ok(new RegExp(`char_length\\(r\\) > ${DISAGREE_REASON_MAX}`).test(disagreeSql), 'trigger limit')
  assert.ok(new RegExp(`Please keep the reason to ${DISAGREE_REASON_MAX} letters or fewer`).test(disagreeSql))
  assert.ok(/constraint coc_disagreement_once unique \(user_id, code_version\)/.test(disagreeSql))
  assert.ok(/code_version\s+text not null check \(code_version ~ '\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$'\)/.test(disagreeSql), 'version is a date text, like the signatures')
  assert.ok(/references public\.profiles\(id\) on delete cascade/.test(disagreeSql))
})

await ok('people read their own answer and admins read all; a member can only add their own; nobody can edit or delete', () => {
  assert.ok(/for select using \(user_id = auth\.uid\(\) or public\.is_admin\(\)\)/.test(disagreeSql))
  assert.ok(/for insert with check \(auth\.uid\(\) is not null and user_id = auth\.uid\(\)\)/.test(disagreeSql))
  assert.ok(!/create policy [^;]* for update/i.test(disagreeSql), 'no update rule')
  assert.ok(!/create policy [^;]* for delete/i.test(disagreeSql), 'no delete rule')
  assert.ok(/enable row level security/.test(disagreeSql))
  assert.ok(/before update or delete on public\.code_of_conduct_disagreements/.test(disagreeSql), 'a second lock behind the rules')
  assert.ok(/cannot be changed or removed/.test(disagreeSql))
})

await ok('the database writes the department and the time itself and tidies the reason the way the app does', () => {
  assert.ok(/new\.department := coalesce\(dept, new\.department\)/.test(disagreeSql))
  assert.ok(/new\.disagreed_at := now\(\)/.test(disagreeSql))
  assert.ok(/\[ \\t\\r\\n\]\+/.test(disagreeSql), 'the same set of blank characters as the app')
  assert.ok(/from public\.code_of_conduct_acceptances a where a\.user_id = me and a\.code_version = new\.code_version/.test(disagreeSql), 'cannot disagree after signing')
  assert.ok(/security definer set search_path = public/.test(disagreeSql))
  assert.ok(/revoke all on function public\.coc_disagreement_before_insert\(\) from public, anon, authenticated/.test(disagreeSql))
  assert.ok(/revoke all on function public\.coc_disagreement_locked\(\) from public, anon, authenticated/.test(disagreeSql))
})

await ok('every message the database raises here is one the app turns into plain words', () => {
  const raised = [...disagreeSql.matchAll(/raise exception '([^']*)'/g)].map((m) => m[1].replace(/''/g, "'"))
  assert.ok(raised.length >= 4, `found ${raised.length} messages`)
  for (const text of raised) {
    const shown = disagreeErrorMessage({ message: text }, '<<not handled>>')
    assert.notEqual(shown, '<<not handled>>', `not handled: ${text}`)
  }
})

await ok('the migration can be run again and again (nothing is created twice, nothing is dropped that holds data)', () => {
  assert.ok(!/drop table/i.test(disagreeSql))
  assert.ok(!/create table (?!if not exists)/i.test(disagreeSql))
  assert.ok(!/create (?:or replace )?trigger/i.test(disagreeSql.replace(/drop trigger if exists[^;]*;/gi, '')) || /drop trigger if exists/i.test(disagreeSql))
  assert.ok(/drop policy if exists/.test(disagreeSql))
})

// ======================================================================================================================
// 5. the app is wired to it
// ======================================================================================================================
const app = read('src/App.jsx')
const screen = read('src/components/CodeOfConduct.jsx')
const dataCore = read('src/lib/dataCore.js')

await ok('the app records the answer in the right table with only the person, version and reason, then reads the answers again', () => {
  const fn = app.slice(app.indexOf('async function handleDisagreeConduct'), app.indexOf('// ---- Warning letters (Update 55)'))     // just that function (it ends where the next part of the file begins)
  assert.ok(fn.includes("supabase.from('code_of_conduct_disagreements').insert(conductDisagreementToDbFields(me.id, CURRENT_CODE_VERSION, reason))"))
  assert.ok(fn.includes('disagreeErrorMessage(error)'))
  assert.ok(fn.includes("showToast('Your answer was recorded.')"))
  assert.equal((fn.match(/refreshConduct\(\)/g) || []).length, 2, 'read again after success and after a refusal (another device may have answered)')
  assert.ok(!/\.update\(|\.delete\(|\.upsert\(/.test(fn), 'a recorded answer is never changed from the app')
})

await ok('the answers are read in their own step, so a missing table (update 55 not run) never breaks the Code of Conduct', () => {
  assert.ok(app.includes("try { setDisagreeRows((await fetchAll('code_of_conduct_disagreements')).map(mapConductDisagreement)) } catch {"))
  assert.ok(app.includes('setDisagreeRows([])'), 'cleared when somebody signs out')
  assert.ok(app.includes('disagreements={disagreeRows} loaded={conductLoaded} error={conductError} onSign={handleSignConduct} onDisagree={handleDisagreeConduct}'))
  assert.ok(app.includes('disagreements: disagreeRows'), 'admins see them on the staff pages')
})

await ok('the Code screen: a reason box, a clear button, an "are you sure" step, a recorded notice, and no "saves nothing" any more', () => {
  assert.ok(screen.includes('What do you disagree with? (optional)'))
  assert.ok(screen.includes('Record that I disagree'))
  assert.ok(screen.includes('Record that you disagree?'))
  assert.ok(screen.includes('data-coc-recorded'))
  assert.ok(screen.includes('reasonLength(reason)'), 'the counter counts the way the database does')
  assert.ok(!/nothing has been saved|saves nothing|nothing is saved/i.test(screen))
})

await ok('once the answer is recorded the keyboard cursor is brought back inside the reader, so Escape and Tab still work (found in a real browser: it fell to the page behind)', () => {
  assert.match(screen, /const answered = Boolean\(acceptance \|\| disagreement\)/)
  assert.match(screen, /if \(answered && root\.current && closeButton\.current && !root\.current\.contains\(document\.activeElement\)\) closeButton\.current\.focus\(\)\r?\n  \}, \[answered\]\)/)
})

await ok('admins see who disagreed: a badge, the reason on the staff page, and a count on the staff list', () => {
  assert.ok(screen.includes('Code disagreed'))
  assert.ok(screen.includes('data-coc-disagreed'))
  const team = read('src/components/TeamList.jsx')
  assert.ok(team.includes('data-coc-disagreed-count'))
  assert.ok(team.includes('recorded that they disagree'))
  assert.ok(read('src/components/StaffDetail.jsx').includes('disagreements'))
})

await ok('the backup file carries the recorded answers (for the record only: they are never restored)', () => {
  assert.ok(/table: 'code_of_conduct_disagreements', sheet: 'Code Disagreements', exportOnly: true/.test(dataCore))
})

console.log(`disagree: ${n} checks passed`)
