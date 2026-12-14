// Update 54: the Director adds leave days to a member who was absent without telling the office ("Leave" > "Absent without notice").
// The days are taken from the member's leave days like approved leave, shown as "No notice", and only the Director can do it.
// Plain logic and plain files only (no browser, no database):
//   1. what the Director is told before saving (src/lib/leave.js), from the database's own answer (leave_absence_preview);
//   2. who is "absent" rather than "on leave" today, and how the app reads the new column;
//   3. the SQL (supabase/update-54-migration.sql): the rules and the wording the screen repeats;
//   4. the screens and the app: the button, the window, the labels, who can use them.
// The same rules are also run against a real PostgreSQL by the maintainer's database tests (every rule, from every kind of user, and the
// preview wording compared with the database's answers); those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ABSENCE_MESSAGES, NO_NOTICE_LABEL, absentNowIds, awayNowIds, canCancel, describeAbsencePreview, onLeaveOn } from '../src/lib/leave.js'
import { mapLeaveRequest } from '../src/lib/mappers.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const section = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = to ? text.indexOf(to, a + from.length) : text.length; return text.slice(a, b < 0 ? text.length : b) }
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

// ======================================================================================================================
// 1. What the Director is told before saving
// ======================================================================================================================
await ok('the label is "No notice"', () => { assert.equal(NO_NOTICE_LABEL, 'No notice') })

await ok('nothing is said until the database has answered', () => {
  assert.equal(describeAbsencePreview(null, 'Alex Mwangi'), null)
  assert.equal(describeAbsencePreview(undefined), null)
})

await ok('when the database says no, the Director is told its words, and nothing else', () => {
  assert.deepEqual(describeAbsencePreview({ ok: false, message: 'An absence without notice can only be recorded for today or for days that have passed.', days: 1, left_after: null }, 'Alex Mwangi'),
    { ok: false, warn: false, text: 'An absence without notice can only be recorded for today or for days that have passed.' })
  assert.deepEqual(describeAbsencePreview({ ok: false, message: 'There is already leave, pending or approved, that overlaps these dates.' }, 'Alex'), { ok: false, warn: false, text: 'There is already leave, pending or approved, that overlaps these dates.' })
  assert.deepEqual(describeAbsencePreview({ ok: false }, 'Alex'), { ok: false, warn: false, text: 'These dates cannot be recorded.' }, 'an answer with no words still says something')
})

await ok('when it says yes, the Director is told how many days will be taken and how many the person will have left', () => {
  assert.deepEqual(describeAbsencePreview({ ok: true, days: 3, message: null, left_after: 12 }, 'Alex Mwangi'), { ok: true, warn: false, text: "3 days will be taken from Alex's leave. Alex will have 12 days left this leave year." })
  assert.equal(describeAbsencePreview({ ok: true, days: 1, left_after: 1 }, 'Alex Mwangi').text, "1 day will be taken from Alex's leave. Alex will have 1 day left this leave year.", 'one day, singular')
  assert.equal(describeAbsencePreview({ ok: true, days: 2, left_after: 0 }, 'Alex Mwangi').text, "2 days will be taken from Alex's leave. Alex will have 0 days left this leave year.", 'none left is not an alarm')
  assert.equal(describeAbsencePreview({ ok: true, days: 2, left_after: 0 }, 'Alex Mwangi').warn, false)
  assert.equal(describeAbsencePreview({ ok: true, days: 4, left_after: 20 }, '  Wanjiru   Njeri ').text.startsWith("4 days will be taken from Wanjiru's leave. Wanjiru will have 20 days left"), true, 'the first name, whatever the spaces')
})

await ok('when the absence takes the person past their allowance the Director is warned, and may still save it (the person is already away)', () => {
  const a = describeAbsencePreview({ ok: true, days: 1, left_after: -1 }, 'Alex Mwangi')
  assert.deepEqual(a, { ok: true, warn: true, text: "1 day will be taken from Alex's leave. That is more than they have left: Alex will be 1 day over the allowance." })
  assert.equal(describeAbsencePreview({ ok: true, days: 5, left_after: -4 }, 'Alex').text, "5 days will be taken from Alex's leave. That is more than they have left: Alex will be 4 days over the allowance.")
  assert.equal(a.ok, true, 'still allowed: the balance is not held against an absence that has already happened')
})

await ok('without a name, or without the balance, the sentence still reads well', () => {
  assert.equal(describeAbsencePreview({ ok: true, days: 2, left_after: 9 }, '').text, '2 days will be taken from their leave. They will have 9 days left this leave year.')
  assert.equal(describeAbsencePreview({ ok: true, days: 2, left_after: -1 }, undefined).text, '2 days will be taken from their leave. That is more than they have left: they will be 1 day over the allowance.')
  assert.deepEqual(describeAbsencePreview({ ok: true, days: 3, left_after: null }, 'Alex'), { ok: true, warn: false, text: "3 days will be taken from Alex's leave." })
})

await ok('the two things the window can tell before asking are in the database\'s own words (the SQL is checked below)', () => {
  assert.deepEqual(ABSENCE_MESSAGES, {
    backwards: 'The last day of the absence cannot be before the first day.',
    future: 'An absence without notice can only be recorded for today or for days that have passed.',
  })
})

// ======================================================================================================================
// 2. Who is absent today, and how the app reads the new column
// ======================================================================================================================
const req = (o) => ({ id: 1, memberId: 'a', startDate: '2026-12-14', endDate: '2026-12-14', status: 'approved', noNotice: true, ...o })

await ok('somebody away today because of an absence without notice is "absent"; somebody on ordinary leave is "on leave"; both are away', () => {
  const rs = [req(), req({ id: 2, memberId: 'b', noNotice: false, startDate: '2026-12-10', endDate: '2026-12-18' }), req({ id: 3, memberId: 'c', startDate: '2026-12-01', endDate: '2026-12-02' }), req({ id: 4, memberId: 'd', status: 'cancelled' })]
  assert.deepEqual([...awayNowIds(rs, '2026-12-14')].sort(), ['a', 'b'])
  assert.deepEqual([...absentNowIds(rs, '2026-12-14')], ['a'])
  assert.deepEqual([...absentNowIds(rs, '2026-12-15')], [], 'tomorrow nobody is absent')
  assert.deepEqual([...absentNowIds([], '2026-12-14')], [])
  assert.equal(onLeaveOn(rs, '2026-12-14').length, 2)
})

await ok('the app reads the flag of every leave request: absences are flagged, ordinary leave and old rows (no column at all) are not', () => {
  const row = { id: 7, member_id: 'u1', start_date: '2026-12-10', end_date: '2026-12-11', days: 2, leave_year: 2026, reason: 'Did not come in', status: 'approved', requested_at: '2026-12-14T09:00:00Z', no_notice: true }
  assert.equal(mapLeaveRequest(row).noNotice, true)
  assert.equal(mapLeaveRequest({ ...row, no_notice: false }).noNotice, false)
  assert.equal(mapLeaveRequest({ ...row, no_notice: null }).noNotice, false)
  const legacy = { ...row }; delete legacy.no_notice
  assert.equal(mapLeaveRequest(legacy).noNotice, false, 'a database that has not had update 54 yet')
  assert.equal(mapLeaveRequest(row).reason, 'Did not come in')
})

await ok('who may cancel an approved absence is the same as for any approved leave: the Director, never the member', () => {
  assert.equal(canCancel(req({ startDate: '2026-12-10', endDate: '2026-12-11' }), 'a', false, '2026-12-14'), false, 'the member it was recorded for cannot')
  assert.equal(canCancel(req({ startDate: '2026-12-10', endDate: '2026-12-11' }), 'boss', true, '2026-12-14'), true, 'the Director can, even for days that have passed')
})

// ======================================================================================================================
// 3. The SQL
// ======================================================================================================================
const mig = read('supabase/update-54-migration.sql')
const code = noComments(mig)

await ok('leave requests get one more column, never empty, "false" for every request that exists', () => {
  assert.match(code, /alter table public\.leave_requests add column if not exists no_notice boolean not null default false;/)
})

await ok('only the Director can record one, for the person themselves it is "approved" at once and decided by the Director; nobody else can, for anyone', () => {
  const ins = section(code, 'create or replace function public.leave_before_insert()', 'create trigger trg_leave_before_insert')
  assert.match(ins, /if new\.no_notice then\s+if me is not null and not is_dir then raise exception 'Only the Director can record an absence without notice\.'; end if;/)
  assert.match(ins, /new\.status := 'approved';\s+if me is not null then new\.decided_by := me; new\.decided_at := now\(\);/)
  assert.match(ins, /perform public\.leave_absence_check\(new\.member_id, new\.start_date, new\.end_date, null\);/)
  assert.match(ins, /never trust the browser's count/, 'the number of days is the database\'s')
  assert.match(code, /create or replace function public\.leave_absence_preview[\s\S]*if not public\.is_director\(\) then\s+return json_build_object\('ok', false, 'message', 'Only the Director can record an absence without notice\.'/, 'and the preview is only answered for the Director')
})

await ok('the rules for an absence, and their wording, are the database\'s: the two the window repeats are word for word the same', () => {
  const check = section(code, 'create or replace function public.leave_absence_check(', 'create or replace function public.leave_absence_preview')
  assert.ok(check.includes(`raise exception '${ABSENCE_MESSAGES.backwards}'`), 'the last day before the first')
  assert.ok(check.includes(`raise exception '${ABSENCE_MESSAGES.future}'`), 'only today or days that have passed')
  assert.match(check, /today_ke date := \(\(now\(\) at time zone 'UTC'\) \+ interval '3 hours'\)::date/, '"today" is Kenya\'s today, whatever time zone the database is set to')
  assert.match(check, /if not public\.leave_eligible\(p_member\) then/, 'only someone who has leave days')
  assert.match(check, /public\.leave_year_of\(p_start\) <> public\.leave_year_of\(p_end\)/, 'inside one leave year')
  assert.match(check, /d := public\.leave_working_days\(p_start, p_end\);\s+if d = 0 then raise exception 'These dates have no working days/, 'at least one working day')
  assert.match(check, /r\.status in \('pending', 'approved'\)/, 'no other leave on those days')
  assert.ok(!/leave_check\(|max_per_month|remaining|annual_leave_days/.test(check), 'the balance and the monthly limit are not held against an absence that has already happened')
})

await ok('the preview never raises: it always answers, with how many days will be taken and how many will be left', () => {
  const fn = section(code, 'create or replace function public.leave_absence_preview', 'revoke all on function public.leave_absence_preview')
  assert.match(fn, /exception when others then\s+return json_build_object\('ok', false, 'message', sqlerrm/)
  assert.match(fn, /json_build_object\('ok', true, 'days', d, 'message', null, 'left_after', pol\.annual_leave_days - used - pend - adj - d\)/)
  assert.match(code, /grant execute on function public\.leave_absence_preview\(uuid, date, date\) to authenticated;/)
  assert.match(code, /revoke all on function public\.leave_absence_check\(uuid, date, date, bigint\) from public, anon, authenticated;/, 'the rule itself is not callable by anyone signed in')
})

await ok('like any leave request, an absence cannot be edited afterwards (not even to turn it into ordinary leave), and the Director can cancel it', () => {
  const upd = section(code, 'create or replace function public.leave_before_update()', 'create trigger trg_leave_before_update')
  assert.match(upd, /or new\.created_by is distinct from old\.created_by or new\.no_notice is distinct from old\.no_notice then\s+raise exception 'A leave request cannot be edited\. Cancel it and send a new one\.'/)
  assert.match(upd, /if not \(is_dir or \(old\.member_id = me and old\.start_date > current_date\)\) then\s+raise exception 'Approved leave that has already started can only be cancelled by the Director\.'/)
})

// ======================================================================================================================
// 4. The screens and the app
// ======================================================================================================================
const admin = read('src/components/LeaveAdmin.jsx')
const modal = section(admin, 'function RecordAbsenceModal(', 'function AdjustModal(')

await ok('Leave has an "Absent without notice" button next to "Record leave", for the Director only', () => {
  const bar = section(admin, '{isDirector && (\n          <div className="flex gap-2"', '</div>\n        )}')
  assert.match(bar, /\{onRecordAbsence && <button type="button" className="sns-btn-secondary"[^>]*onClick=\{\(\) => setRecordingAbsence\(true\)\}><UserX size=\{14\} \/> Absent without notice<\/button>\}/)
  assert.ok(bar.indexOf('Absent without notice') < bar.indexOf('Record leave'), 'next to it')
  assert.match(admin, /\{recordingAbsence && onRecordAbsence && <RecordAbsenceModal /)
  assert.match(admin, /const isDirector = Boolean\(currentUser\.isDirector\)/)
})

await ok('the window asks who, the first and the last day (never later than today) and what happened; it shows the database\'s answer and only saves when the answer is yes', () => {
  for (const label of ['Who was absent', 'First day absent', 'Last day absent', 'What happened (optional)']) assert.ok(modal.includes(`label="${label}"`), label)
  assert.match(modal, /const today = eatDateKey\(new Date\(\)\)/, 'Kenya\'s today')
  assert.equal((modal.match(/max=\{today\}/g) || []).length, 2, 'neither date box can be set to a day that has not come')
  assert.match(modal, /min=\{start \|\| undefined\}/)
  assert.match(modal, /setTimeout\(async \(\) => \{ const r = await onPreview\(start, end, memberId\); if \(live\) setPreview\(r\) \}, 300\)/, 'asks the database as the dates are chosen (not on every key)')
  assert.match(modal, /if \(end > today\) \{ setPreview\(\{ ok: false, message: ABSENCE_MESSAGES\.future \}\)/)
  assert.match(modal, /const said = describeAbsencePreview\(preview, who && who\.fullName\)/)
  assert.match(modal, /<p role="status"[^>]*>\{said\.text\}<\/p>/)
  assert.match(modal, /if \(busy \|\| !said \|\| !said\.ok\) return/, 'nothing is sent until the answer is yes')
  assert.match(modal, /disabled=\{busy \|\| !said \|\| !said\.ok\}>\{busy \? 'Saving…' : 'Record absence'\}/)
  assert.match(modal, /if \(done\) onClose\(\)/, 'the window closes when it worked, and stays open when it did not')
  assert.match(modal, /taken from their leave, like approved leave, and show as “\{NO_NOTICE_LABEL\}”/)
})

await ok('only people who have leave days are offered (a short-term contract or no contract has nothing to take the absence from)', () => {
  assert.match(admin, /<RecordAbsenceModal users=\{users\.filter\(\(u\) => \{ const o = rowOf\(u\.id\); return !o \|\| o\.eligible !== false \}\)\}/)
})

await ok('the app records it as the Director: an approved leave request flagged "no notice", the reason kept, and asks the database for the preview; failures are shown', () => {
  const app = read('src/App.jsx')
  const rec = section(app, 'async function handleRecordAbsence(', 'async function handleAdjustLeave(')
  assert.match(rec, /supabase\.from\('leave_requests'\)\.insert\(\{ member_id: memberId, start_date: startDate, end_date: endDate, reason: reason \|\| null, no_notice: true, status: 'approved' \}\)/)
  assert.match(rec, /showToast\(error\.message \|\| 'Could not record the absence\.', 'error'\); return false/)
  assert.match(rec, /showToast\('Absence recorded\. The days were taken from their leave\.'\)\s+await refreshLeave\(\)\s+return true/)
  const prev = section(app, 'async function handlePreviewAbsence(', 'async function handleRecordAbsence(')
  assert.match(prev, /supabase\.rpc\('leave_absence_preview', \{ p_member: memberId, p_start: start, p_end: end \}\)/)
  assert.match(prev, /return \{ ok: false, message: 'Could not check these dates\. Please try again\.', days: null, left_after: null \}/)
  assert.match(app, /onPreviewAbsence: handlePreviewAbsence, onRecordAbsence: handleRecordAbsence/)
  assert.match(read('src/components/AdminDashboard.jsx'), /onRecordAbsence=\{extras\.leave\.onRecordAbsence\} onPreviewAbsence=\{extras\.leave\.onPreviewAbsence\}/)
  assert.ok(!/onRecordAbsence|onPreviewAbsence|no_notice/.test(read('src/components/MemberDashboard.jsx') + read('src/components/LeavePanel.jsx')), 'the members\' own screens cannot record one')
})

await ok('an absence is labelled "No notice" wherever leave is listed: the Director\'s decisions, the person\'s page and the person\'s own history', () => {
  assert.match(admin, /formatLeaveRange\(r\.startDate, r\.endDate\)\}\{r\.noNotice && <span className="sns-badge sns-badge-progress"[^>]*>\{NO_NOTICE_LABEL\}<\/span>\}/)
  assert.match(admin, /\{r\.decisionNote \|\| \(r\.noNotice && r\.reason\) \|\| '—'\}/, 'what happened is shown as the note')
  assert.match(read('src/components/StaffDetail.jsx'), /\{r\.noNotice && <span className="sns-badge sns-badge-progress"[^>]*>\{NO_NOTICE_LABEL\}<\/span>\}/)
  assert.match(read('src/components/LeavePanel.jsx'), /\{r\.noNotice && <span className="sns-badge sns-badge-progress"[^>]*title="The Director recorded this absence\. The days were taken from your leave\."[^>]*>\{NO_NOTICE_LABEL\}<\/span>\}/)
})

await ok('the Director can cancel an absence at any date (it is in the past by nature) and is asked in its own words', () => {
  assert.match(admin, /isDirector && r\.status === 'approved' && \(r\.endDate >= today \|\| r\.noNotice\) && <button type="button"/)
  assert.match(admin, /title=\{cancelling\.noNotice \? 'Cancel this absence' : 'Revoke leave'\}/)
  assert.match(admin, /Cancel the absence recorded for \$\{name\(cancelling\.memberId\)\} \(\$\{formatLeaveRange\(cancelling\.startDate, cancelling\.endDate\)\}\)\? The days go back to their balance\./)
})

await ok('somebody away because of an absence is "Absent today", not "On leave", in the staff list, on their page and in the leave screens', () => {
  assert.match(read('src/components/TeamList.jsx'), /absentIds && absentIds\.has\(m\.id\) \? 'Absent today' : 'On leave'/)
  assert.match(read('src/components/AdminDashboard.jsx'), /const absentIds = useMemo\(\(\) => absentNowIds\(leaveRequests\), \[leaveRequests\]\)/)
  assert.match(read('src/components/StaffDetail.jsx'), /absentNowIds\(myLeave\)\.has\(member\.id\) \? 'Absent today \(no notice\)' : 'On leave today'/)
  assert.match(admin, /absent\.has\(u\.id\) \? 'Absent today' : 'On leave'/)
  assert.match(admin, /absent\.has\(id\) \? 'absent without notice' :/)
})

console.log(`${n} absence checks passed`)
