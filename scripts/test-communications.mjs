// Update 56: Communications. Plain logic and plain files only (no browser, no database, no network):
//   1. the seven kinds (the six official ones the Director sends, and news and updates any admin can post), their names, their numbers, who may send them
//   2. what the form accepts: every limit (the same numbers as the database), the characters the printed paper can draw, who it may be sent to, how the message is tidied
//   3. the message as the blocks of a page (paragraphs, bullets, numbers) and every kind of paper composed for the new letterhead
//   4. the pages and the PDF of every kind, even the longest message the form allows
//   5. the list a person reads (what is new, what was withdrawn, the warning letters among the official letters) and the counts on the tabs
//   6. the words shown when the database says no: every message of the SQL has its plain words
//   7. the SQL, and how the app is wired: the Director's and the admins' screens, the Staff page, and the members' portal (Quick access, four tabs)
// The same rules are also run against a real PostgreSQL by the maintainer's database tests (the form and the database must agree on hundreds of cases),
// and the screens are driven by the maintainer's browser tests; those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AUDIENCES, AUDIENCE_LABEL, COMM_LIMITS, COMM_NEEDS_UPDATE, DEPARTMENTS, FORMAL_KINDS, KINDS, KIND_CODE, KIND_HEADING, KIND_HINT, KIND_LABEL, KIND_PLURAL, KIND_TAB, SHOWS_FROM,
  addresseeOf, bodyBlocks, bodyLines, canSend, communicationErrorMessage, composeCommunication, countKinds, feedItems, formatCommRef, isFormal, issueParams, itemsOfKind,
  kindsFor, normalizeBody, validateCommunication,
} from '../src/lib/communications.js'
import { BIGGEST, MARGIN, MAX_PAGES, PAGE, SMALLEST, fitDocument } from '../src/lib/letterLayout.js'
import { furniture } from '../src/lib/letterhead.js'
import { buildCommunicationFile, prepareCommunication } from '../src/lib/letterFile.js'
import { mapCommunication, mapCommunicationRecipient } from '../src/lib/mappers.js'
import { isPrintable } from '../src/lib/warningLetter.js'
import { TABLES } from '../src/lib/dataCore.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')

const TIM = { id: 'tim', fullName: 'Timothy Mwakazi', title: 'Network Technician', department: 'technical' }
const SAM = { id: 'sam', fullName: 'Samuel Ochieng', title: 'Sales Executive', department: 'sales' }
const form = (over = {}) => ({
  kind: 'memo', title: 'Staff meeting on Friday', body: 'All staff are asked to attend a short meeting on Friday at 9:00 am.', audience: 'all', department: '', members: [],
  signName: 'Florian Musau', signTitle: 'Managing Director, Swahili Net Solution', ...over,
})
const goodFor = (kind) => (kind === 'letter' ? form({ kind, audience: 'members', members: ['tim'] }) : form({ kind }))
const errorsOf = (over, me) => validateCommunication(form(over), { me }).errors
const paper = (over = {}) => ({
  id: 1, kind: 'memo', title: 'Staff meeting on Friday', body: 'All staff are asked to attend a short meeting on Friday at 9:00 am.\n\nPlease bring your job cards.', audience: 'all', department: '', addressee: 'All staff',
  refYear: 2026, refNo: 1, letterDate: '2026-12-22', signName: 'Florian Musau', signTitle: 'Managing Director, Swahili Net Solution', issuedBy: 'florian', issuedByName: 'Florian Musau',
  issuedAt: '2026-12-22T10:00:00Z', recipientCount: 6, withdrawnAt: null, withdrawnBy: null, withdrawReason: '', ...over,
})
const letterPaper = (over = {}) => paper({ kind: 'letter', title: 'Confirmation of your role', body: 'We confirm your role as Network Technician.\n\n- Report to the Operations Manager\n- Keep your job cards up to date', audience: 'members',
  addressee: 'Timothy Mwakazi\nNetwork Technician, Technical Department', ...over })

// ======================================================================================================================
// 1. the kinds
// ======================================================================================================================
await ok('there are seven kinds: the six official ones, in the order of the request, then news; the names are the request\'s own words', () => {
  assert.deepEqual(KINDS, ['letter', 'memo', 'notice', 'circular', 'directive', 'document', 'news'])
  assert.deepEqual(FORMAL_KINDS, KINDS.slice(0, 6))
  assert.deepEqual(FORMAL_KINDS.map((k) => KIND_PLURAL[k]), ['Official letters', 'Internal memos', 'Notices and announcements', 'Circulars', 'Management directives', 'Other official documents'])
  assert.equal(KIND_PLURAL.news, 'News and updates')
  assert.deepEqual(KINDS.map((k) => KIND_LABEL[k]), ['Official letter', 'Internal memo', 'Notice or announcement', 'Circular', 'Management directive', 'Other official document', 'News and update'])
  for (const k of KINDS) assert.ok(KIND_TAB[k] && KIND_HINT[k] && KIND_LABEL[k] && KIND_PLURAL[k], `${k} has its names`)
  assert.deepEqual(FORMAL_KINDS.filter(isFormal), FORMAL_KINDS)
  assert.equal(isFormal('news'), false)
  assert.deepEqual(AUDIENCES, ['all', 'department', 'members'])
  assert.deepEqual(Object.keys(AUDIENCE_LABEL), AUDIENCES)
  assert.deepEqual(DEPARTMENTS, ['sales', 'technical', 'admin'])
})

await ok('the Director sends all seven kinds, any other admin the news only, a member and a visitor nothing', () => {
  assert.deepEqual(kindsFor({ role: 'admin', isDirector: true }), KINDS)
  assert.deepEqual(kindsFor({ role: 'admin', isDirector: false }), ['news'])
  assert.deepEqual(kindsFor({ role: 'member', isDirector: false }), [])
  assert.deepEqual(kindsFor({ role: 'member', isDirector: true }), KINDS, 'a Director is whatever the Director flag says')
  assert.deepEqual(kindsFor(null), [])
  assert.deepEqual(kindsFor(undefined), [])
  assert.equal(canSend({ role: 'admin', isDirector: false }, 'news'), true)
  assert.equal(canSend({ role: 'admin', isDirector: false }, 'memo'), false)
  assert.equal(canSend({ role: 'admin', isDirector: true }, 'letter'), true)
  assert.equal(canSend({ role: 'member' }, 'news'), false)
})

await ok('the reference is SNS/<code>/<year>/<three digits>, one code for each official kind; news has no number', () => {
  assert.deepEqual(KIND_CODE, { letter: 'LET', memo: 'MEMO', notice: 'NOT', circular: 'CIR', directive: 'DIR', document: 'DOC' })
  assert.equal(formatCommRef('letter', 2026, 1), 'SNS/LET/2026/001')
  assert.equal(formatCommRef('memo', 2026, 42), 'SNS/MEMO/2026/042')
  assert.equal(formatCommRef('notice', 2027, 1234), 'SNS/NOT/2027/1234')
  assert.equal(formatCommRef('circular', 2026, null), 'SNS/CIR/2026/###')
  assert.equal(formatCommRef('directive', 2026, 7), 'SNS/DIR/2026/007')
  assert.equal(formatCommRef('document', 2026, 7), 'SNS/DOC/2026/007')
  assert.equal(formatCommRef('news', 2026, 1), '', 'news is not numbered')
  assert.deepEqual(KIND_HEADING, { memo: 'INTERNAL MEMO', notice: 'NOTICE', circular: 'CIRCULAR', directive: 'MANAGEMENT DIRECTIVE', document: 'OFFICIAL DOCUMENT' })
  assert.deepEqual(SHOWS_FROM, ['memo', 'circular', 'directive'])
})

// ======================================================================================================================
// 2. what the form accepts
// ======================================================================================================================
await ok('every kind, filled in as the form fills it, is accepted; the cleaned paper keeps only what belongs to its kind', () => {
  for (const kind of KINDS) {
    const f = kind === 'news' ? goodFor('news') : goodFor(kind)
    const { errors, clean } = validateCommunication(f, { me: 'florian' })
    assert.deepEqual(errors, {}, kind)
    assert.equal(clean.kind, kind)
    if (kind === 'news') assert.deepEqual([clean.signName, clean.signTitle], ['', ''], 'news is not signed')
    else assert.deepEqual([clean.signName, clean.signTitle], ['Florian Musau', 'Managing Director, Swahili Net Solution'])
  }
  const letter = validateCommunication(goodFor('letter')).clean
  assert.deepEqual([letter.audience, letter.members, letter.department], ['members', ['tim'], null])
  const all = validateCommunication(form({ audience: 'all', members: ['tim', 'sam'], department: 'sales' })).clean
  assert.deepEqual([all.members, all.department], [[], null], 'people and a department that do not belong to the audience are dropped')
  const dept = validateCommunication(form({ audience: 'department', department: 'sales', members: ['tim'] })).clean
  assert.deepEqual([dept.department, dept.members], ['sales', []])
})

await ok('the kind, the subject, the message and who signs are needed; a part that is empty or only spaces is refused, in the form\'s words', () => {
  assert.equal(errorsOf({ kind: '' }).kind, 'Choose what you are sending.')
  assert.equal(errorsOf({ kind: 'telegram' }).kind, 'Choose what you are sending.')
  for (const blank of ['', '   ', '\n\n', null, undefined]) {
    assert.equal(errorsOf({ title: blank }).title, 'Write the subject.', JSON.stringify(blank))
    assert.equal(errorsOf({ body: blank }).body, 'Write the message.', JSON.stringify(blank))
    assert.equal(errorsOf({ signName: blank }).signName, 'Write the name of the person who signs.')
    assert.equal(errorsOf({ signTitle: blank }).signTitle, 'Write the title of the person who signs.')
  }
  assert.deepEqual(errorsOf({ kind: 'news', signName: '', signTitle: '' }), {}, 'news needs no signature')
  assert.equal(errorsOf({ audience: '' }).audience, 'Choose who it is for.')
  assert.equal(errorsOf({ audience: 'everyone' }).audience, 'Choose who it is for.')
})

await ok('every line has its limit, the same number the database uses, counted in letters (an accented letter counts once, an emoji once), and a short subject is refused', () => {
  assert.deepEqual(COMM_LIMITS, { title: 150, title_min: 3, body: 8000, lines: 150, sign_name: 60, sign_title: 80, reason: 300, reason_min: 5 })
  assert.deepEqual(errorsOf({ title: 'x'.repeat(150) }), {})
  assert.match(errorsOf({ title: 'x'.repeat(151) }).title, /too long \(150 letters at most\)/)
  assert.deepEqual(errorsOf({ title: '\u00e9'.repeat(150) }), {}, 'an accented letter counts once')
  assert.match(errorsOf({ title: 'ab' }).title, /too short \(3 letters at least\)/)
  assert.deepEqual(errorsOf({ title: 'abc' }), {})
  assert.deepEqual(errorsOf({ body: 'x'.repeat(8000) }), {})
  assert.match(errorsOf({ body: 'x'.repeat(8001) }).body, /too long \(8000 letters at most\)/)
  assert.deepEqual(errorsOf({ kind: 'news', body: '\ud83d\ude00'.repeat(8000) }), {}, 'an emoji counts once')
  assert.match(errorsOf({ kind: 'news', body: '\ud83d\ude00'.repeat(8001) }).body, /too long/)
  assert.deepEqual(errorsOf({ body: Array.from({ length: 150 }, (_, i) => `line ${i}`).join('\n') }), {})
  assert.match(errorsOf({ body: Array.from({ length: 151 }, (_, i) => `line ${i}`).join('\n') }).body, /too many lines \(150 at most\)/)
  assert.deepEqual(errorsOf({ signName: 'x'.repeat(60) }), {})
  assert.match(errorsOf({ signName: 'x'.repeat(61) }).signName, /too long \(60 letters at most\)/)
  assert.deepEqual(errorsOf({ signTitle: 'x'.repeat(80) }), {})
  assert.match(errorsOf({ signTitle: 'x'.repeat(81) }).signTitle, /too long \(80 letters at most\)/)
})

await ok('the printed paper draws only what the font has; the news can hold anything that can be shown (but no control characters)', () => {
  for (const kind of FORMAL_KINDS) {
    const f = { kind, audience: kind === 'letter' ? 'members' : 'all', members: kind === 'letter' ? ['tim'] : [] }
    assert.match(validateCommunication(form({ ...f, title: 'Meeting \u4e2d' })).errors.title, /cannot be printed/, kind)
    assert.match(validateCommunication(form({ ...f, body: 'Meeting \u4e2d' })).errors.body, /cannot be printed/, kind)
    assert.match(validateCommunication(form({ ...f, signName: 'Li \u4e2d' })).errors.signName, /cannot be printed/, kind)
    assert.match(validateCommunication(form({ ...f, signTitle: '\ud83d\ude00 Boss' })).errors.signTitle, /cannot be printed/, kind)
    assert.deepEqual(validateCommunication(form({ ...f, title: 'Ng\u2019ombeni \u2013 \u20ac5 \u00e9\u00e8', body: 'He said \u201chello\u201d\n\u2022 one' })).errors, {}, `${kind}: Windows-1252 characters are drawn`)
  }
  assert.deepEqual(errorsOf({ kind: 'news', title: 'Closed \u4e2d \ud83d\ude00', body: 'We are closed \u4e2d \ud83d\ude00' }), {}, 'news is shown as a card, so it can hold more')
  assert.match(errorsOf({ kind: 'news', body: 'bell\u0007' }).body, /cannot be shown/)
  assert.match(errorsOf({ kind: 'news', title: 'bell\u0007 here' }).title, /cannot be shown/)
  for (let cp = 0; cp < 0x10000; cp++) {                                              // every character of the basic plane (the rest is only emoji and rare scripts, tried above)
    const ch = String.fromCodePoint(cp)
    if (cp === 0x0a || /\s/.test(ch)) continue                                        // line breaks and spaces are tidied before the check
    const printable = isPrintable(cp)
    const refused = Boolean(validateCommunication(form({ body: 'a' + ch + 'b' })).errors.body)
    assert.equal(refused, !printable, `U+${cp.toString(16)}: the message is refused exactly when the printed paper cannot draw it`)
  }
})

await ok('who it is for: everyone, one department, or chosen people; a letter is for exactly one person; nobody sends a paper to themselves; a person chosen twice counts once', () => {
  assert.equal(errorsOf({ audience: 'department', department: '' }).audience, 'Choose the department.')
  assert.equal(errorsOf({ audience: 'department', department: 'finance' }).audience, 'Choose the department.')
  for (const d of DEPARTMENTS) assert.deepEqual(errorsOf({ audience: 'department', department: d }), {})
  assert.equal(errorsOf({ audience: 'members', members: [] }).audience, 'Choose who it is for.')
  assert.equal(errorsOf({ audience: 'members', members: ['', null] }).audience, 'Choose who it is for.')
  assert.deepEqual(errorsOf({ audience: 'members', members: ['tim', 'sam'] }), {})
  assert.equal(errorsOf({ audience: 'members', members: ['tim', 'florian'] }, 'florian').audience, 'You cannot send a paper to yourself.')
  assert.deepEqual(errorsOf({ audience: 'members', members: ['tim', 'tim'] }, 'florian'), {})
  assert.deepEqual(validateCommunication(form({ audience: 'members', members: ['tim', 'tim', 'sam'] })).clean.members, ['tim', 'sam'])
  assert.equal(errorsOf({ kind: 'letter', audience: 'all' }).audience, 'An official letter is written to one person.')
  assert.equal(errorsOf({ kind: 'letter', audience: 'department', department: 'sales' }).audience, 'An official letter is written to one person.')
  assert.equal(errorsOf({ kind: 'letter', audience: 'members', members: ['tim', 'sam'] }).audience, 'An official letter is written to one person.')
  assert.deepEqual(errorsOf({ kind: 'letter', audience: 'members', members: ['tim'] }), {})
  assert.deepEqual(errorsOf({ kind: 'news', audience: 'all', signName: '', signTitle: '' }), {})
})

await ok('the message is tidied the way the database tidies it: line breaks, no spaces at the ends of lines, one blank line at most, nothing blank at either end; tidying twice changes nothing', () => {
  assert.equal(normalizeBody('a\r\nb\rc'), 'a\nb\nc')
  assert.equal(normalizeBody('a   \n   b\t\n'), 'a\nb')
  assert.equal(normalizeBody('\n\n  a\n\n\n\n\nb  \n\n'), 'a\n\nb')
  assert.equal(normalizeBody('   '), '')
  assert.equal(normalizeBody(null), '')
  assert.equal(normalizeBody(undefined), '')
  for (const text of ['a\n\n\n\nb', '  x \r\n y ', '\n\n\nz\n\n', 'plain']) assert.equal(normalizeBody(normalizeBody(text)), normalizeBody(text))
  assert.equal(bodyLines(''), 0)
  assert.equal(bodyLines('a'), 1)
  assert.equal(bodyLines('a\n\nb'), 3)
  assert.equal(validateCommunication(form({ body: '  Dear all,  \r\n\r\n\r\n\r\n  see you.  ' })).clean.body, 'Dear all,\n\nsee you.')
  assert.equal(validateCommunication(form({ title: '  Staff    meeting  \n ' })).clean.title, 'Staff meeting')
})

await ok('what the form sends to the database: the choices and the words only; people only for chosen people; the signature only for official kinds', () => {
  const clean = validateCommunication(goodFor('memo')).clean
  assert.deepEqual(issueParams(clean), { p_kind: 'memo', p_title: 'Staff meeting on Friday', p_body: clean.body, p_audience: 'all', p_department: null, p_members: null, p_sign_name: 'Florian Musau', p_sign_title: 'Managing Director, Swahili Net Solution' })
  const some = validateCommunication(form({ audience: 'members', members: ['tim', 'sam'] })).clean
  assert.deepEqual(issueParams(some).p_members, ['tim', 'sam'])
  const dept = validateCommunication(form({ audience: 'department', department: 'sales' })).clean
  assert.deepEqual([issueParams(dept).p_department, issueParams(dept).p_members], ['sales', null])
  const news = validateCommunication(goodFor('news')).clean
  assert.deepEqual([issueParams(news).p_sign_name, issueParams(news).p_sign_title], [null, null])
  assert.deepEqual(Object.keys(issueParams(clean)).sort(), ['p_audience', 'p_body', 'p_department', 'p_kind', 'p_members', 'p_sign_name', 'p_sign_title', 'p_title'])
  for (const forged of ['number', 'ref_no', 'refNo', 'date', 'issuedBy', 'issued_by', 'recipient_count']) assert.ok(!Object.keys(issueParams({ ...clean, [forged]: 'x' })).some((k) => k.includes(forged)), `${forged} is the database's to write`)
})

await ok('who a paper is addressed to is written the way the database writes it', () => {
  assert.equal(addresseeOf({ kind: 'letter', audience: 'members', people: [TIM] }), 'Timothy Mwakazi\nNetwork Technician, Technical Department')
  assert.equal(addresseeOf({ kind: 'letter', audience: 'members', people: [{ ...SAM, title: '' }] }), 'Samuel Ochieng\nSales & Marketing Department')
  assert.equal(addresseeOf({ kind: 'letter', audience: 'members', people: [{ fullName: 'Grace Wanjiru', title: 'Operations Manager', department: 'admin' }] }), 'Grace Wanjiru\nOperations Manager, Admin Department')
  assert.equal(addresseeOf({ kind: 'memo', audience: 'all', people: [] }), 'All staff')
  assert.equal(addresseeOf({ kind: 'notice', audience: 'department', department: 'sales', people: [] }), 'All staff, Sales & Marketing Department')
  assert.equal(addresseeOf({ kind: 'notice', audience: 'department', department: 'technical', people: [] }), 'All staff, Technical Department')
  assert.equal(addresseeOf({ kind: 'memo', audience: 'members', people: [SAM, TIM] }), 'Samuel Ochieng, Timothy Mwakazi')
  assert.equal(addresseeOf({ kind: 'memo', audience: 'members', people: [TIM, SAM, { fullName: 'Amina Said' }, { fullName: 'Joseph Kilonzo' }] }), 'Amina Said, Joseph Kilonzo, Samuel Ochieng, Timothy Mwakazi', 'four or fewer are named, in alphabetical order')
  assert.equal(addresseeOf({ kind: 'memo', audience: 'members', people: [TIM, SAM, { fullName: 'Amina Said' }, { fullName: 'Joseph Kilonzo' }, { fullName: 'Neema Karisa' }] }), 'Selected staff (5 people)')
})

// ======================================================================================================================
// 3. the message as the blocks of a page, and every kind of paper composed
// ======================================================================================================================
await ok('the message becomes blocks: a blank line starts a paragraph, a line break stays a line break, "- " makes bullets, "1. " makes numbers', () => {
  assert.deepEqual(bodyBlocks('One\n\nTwo\nThree'), [{ type: 'lines', lines: ['One'] }, { type: 'lines', lines: ['Two', 'Three'] }])
  assert.deepEqual(bodyBlocks('Items:\n- a\n- b\n* c\n\u2022 d\nEnd'), [{ type: 'lines', lines: ['Items:'] }, { type: 'bullets', items: ['a', 'b', 'c', 'd'] }, { type: 'lines', lines: ['End'] }])
  assert.deepEqual(bodyBlocks('1. first\n2) second\n3. third'), [{ type: 'numbered', items: ['first', 'second', 'third'] }])
  assert.deepEqual(bodyBlocks('- a\n1. b'), [{ type: 'bullets', items: ['a'] }, { type: 'numbered', items: ['b'] }])
  assert.deepEqual(bodyBlocks('- a\n\n- b'), [{ type: 'bullets', items: ['a'] }, { type: 'bullets', items: ['b'] }], 'a blank line ends a list')
  assert.deepEqual(bodyBlocks('2026. was a good year'), [{ type: 'lines', lines: ['2026. was a good year'] }], 'a year is not a list number')
  assert.deepEqual(bodyBlocks('-not a bullet'), [{ type: 'lines', lines: ['-not a bullet'] }])
  assert.deepEqual(bodyBlocks(''), [])
  assert.deepEqual(bodyBlocks(null), [])
})

await ok('an official letter: the addressee, "Dear <first name>,", "RE: SUBJECT", the message, "Yours sincerely," and the signature, with the number and the date', () => {
  const m = composeCommunication(letterPaper())
  assert.equal(m.ref, 'SNS/LET/2026/001')
  assert.equal(m.date, '22 December 2026')
  assert.deepEqual(m.addressee, ['Timothy Mwakazi', 'Network Technician, Technical Department'])
  assert.equal(m.salutation, 'Dear Timothy,')
  assert.equal(m.subject, 'RE: CONFIRMATION OF YOUR ROLE')
  assert.equal(m.closing, 'Yours sincerely,')
  assert.deepEqual([m.signName, m.signTitle], ['Florian Musau', 'Managing Director, Swahili Net Solution'])
  assert.equal(m.issued, 'Issued electronically through the staff portal on 22 December 2026.')
  assert.equal(m.title, undefined, 'a letter has no heading in the middle of the page')
  assert.deepEqual(m.sections, [{ heading: '', blocks: [{ type: 'lines', lines: ['We confirm your role as Network Technician.'] }, { type: 'bullets', items: ['Report to the Operations Manager', 'Keep your job cards up to date'] }] }])
  assert.equal(m.fileName, 'Official-letter-SNS-LET-2026-001-Confirmation-of-your-role.pdf')
})

await ok('a memo, a circular and a directive show To, From and Subject under their heading; a notice and any other document show To and Subject; each has its own heading', () => {
  for (const kind of ['memo', 'circular', 'directive', 'notice', 'document']) {
    const m = composeCommunication(paper({ kind, addressee: 'All staff' }))
    assert.equal(m.title, KIND_HEADING[kind], kind)
    assert.equal(m.ref, formatCommRef(kind, 2026, 1))
    const kv = m.sections[0].blocks[0]
    assert.equal(kv.type, 'kv')
    assert.equal(kv.rule, true, 'a thin line under the heading block')
    const keys = kv.rows.map((r) => r[0])
    assert.deepEqual(keys, SHOWS_FROM.includes(kind) ? ['To', 'From', 'Subject'] : ['To', 'Subject'], kind)
    assert.deepEqual(kv.rows[0], ['To', 'All staff'])
    if (SHOWS_FROM.includes(kind)) assert.deepEqual(kv.rows[1], ['From', 'Florian Musau, Managing Director, Swahili Net Solution'])
    assert.deepEqual(kv.rows[kv.rows.length - 1], ['Subject', 'Staff meeting on Friday'])
    assert.deepEqual(m.sections[0].blocks.slice(1), [{ type: 'lines', lines: ['All staff are asked to attend a short meeting on Friday at 9:00 am.'] }, { type: 'lines', lines: ['Please bring your job cards.'] }])
    assert.equal(m.closing, undefined, 'no "Yours sincerely" outside a letter')
    assert.equal(m.salutation, undefined)
  }
  assert.deepEqual(composeCommunication(paper({ addressee: 'All staff, Sales & Marketing Department' })).sections[0].blocks[0].rows[0], ['To', 'All staff, Sales & Marketing Department'])
  assert.deepEqual(composeCommunication(paper({ addressee: 'Amina Said, Samuel Ochieng' })).sections[0].blocks[0].rows[0], ['To', 'Amina Said, Samuel Ochieng'])
})

await ok('the file is named after the kind, the number and the subject, with nothing a file name cannot hold', () => {
  assert.equal(composeCommunication(paper()).fileName, 'Internal-memo-SNS-MEMO-2026-001-Staff-meeting-on-Friday.pdf')
  assert.equal(composeCommunication(paper({ kind: 'notice', refNo: 12, title: 'Office closed: 25/12 \u2013 "Christmas"' })).fileName, 'Notice-or-announcement-SNS-NOT-2026-012-Office-closed-25-12-Christmas.pdf')
  const long = composeCommunication(paper({ title: 'Word '.repeat(60).trim() })).fileName
  assert.ok(long.length < 100 && long.endsWith('.pdf') && !/[\\/:*?"<>|\s]/.test(long), long)
  assert.ok(!/--/.test(long.replace(/\.pdf$/, '')), 'no doubled dashes')
})

const allStrings = (value, out = []) => {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => allStrings(v, out))
  return out
}
await ok('the preview: a part that is not filled in yet shows as {what goes here} and the number as ###; a finished paper never shows curly braces', () => {
  const draft = { kind: 'memo', title: '', body: '', audience: 'members', addressee: '', refYear: 2026, refNo: null, letterDate: '2026-12-22', signName: '', signTitle: '' }
  const m = composeCommunication(draft, { blanks: true })
  assert.equal(m.ref, 'SNS/MEMO/2026/###')
  const words = JSON.stringify(m)
  for (const label of ['{Subject}', '{Message}', '{Recipients}', '{Name}', '{Position}']) assert.ok(words.includes(label), `the preview shows ${label}`)
  const letter = composeCommunication({ ...draft, kind: 'letter' }, { blanks: true })
  for (const label of ['{Recipient}', '{Name}', '{SUBJECT}']) assert.ok(JSON.stringify(letter).includes(label), `the letter preview shows ${label} (the RE: line is in capitals, as on the letter)`)
  for (const kind of FORMAL_KINDS) assert.ok(!allStrings(composeCommunication(kind === 'letter' ? letterPaper() : paper({ kind }))).some((w) => /[{}]/.test(w)), `${kind}: nothing in curly braces on a finished paper`)
})

// ======================================================================================================================
// 4. the pages and the PDF
// ======================================================================================================================
const WORST_BODIES = {
  'words of W': () => ('WWWWWWWW '.repeat(1000)).slice(0, 8000).trim(),
  'one long word': () => 'W'.repeat(8000),
  'a hundred and fifty lines': () => Array.from({ length: 150 }, (_, i) => `Line ${i + 1} of the message goes on a little ${'x'.repeat(5)}`).join('\n'),
  'bullets': () => Array.from({ length: 150 }, (_, i) => `- item ${i + 1} ${'word '.repeat(8)}`.trim()).join('\n'),
}
const sample = (kind, over = {}) => (kind === 'letter' ? letterPaper(over) : paper({ kind, ...over }))

await ok('a short paper of every kind is one page at 12 points, and the longest message the form allows still fits the pages allowed, at a size from 12 down to 10', () => {
  for (const kind of FORMAL_KINDS) {
    const short = fitDocument(composeCommunication(sample(kind)))
    assert.equal(short.pageCount, 1, kind)
    assert.equal(short.size, BIGGEST, kind)
    assert.equal(short.fits, true)
    for (const [name, body] of Object.entries(WORST_BODIES)) {
      const text = validateCommunication(form({ kind, body: body(), audience: kind === 'letter' ? 'members' : 'all', members: kind === 'letter' ? ['tim'] : [] }))
      assert.deepEqual(text.errors, {}, `${kind} ${name} is accepted by the form`)
      const lay = fitDocument(composeCommunication(sample(kind, { body: text.clean.body })))
      assert.equal(lay.fits, true, `${kind} ${name}: ${lay.fewest} pages at the smallest text, and ${MAX_PAGES} are allowed`)
      assert.ok(lay.size >= SMALLEST && lay.size <= BIGGEST)
      assert.equal(lay.pageCount, lay.fewest)
      for (const page of lay.pages) {
        const head = new Set(furniture(page.number, lay.pageCount).map((i) => JSON.stringify(i)))
        for (const it of page.items) {
          if (head.has(JSON.stringify(it)) || it.kind !== 'text') continue
          assert.ok(Math.abs(it.size - lay.size) < 0.01, `${kind} ${name}: every word is ${lay.size} pt`)
          assert.ok(it.x >= MARGIN.left - 0.01 && it.x + it.w <= PAGE.w - MARGIN.right + 0.01, `${kind} ${name}: "${it.text.slice(0, 20)}" is inside the margins`)
        }
      }
    }
  }
})

await ok('a long message goes over as many pages as it needs, the letterhead on every page, "Page 2 of N" from the second, the sign-off with some of the words before it', () => {
  const body = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1}: all staff are asked to note the new arrangements for the week and to follow them.`).join('\n\n')
  const lay = fitDocument(composeCommunication(sample('memo', { body })))
  assert.ok(lay.pageCount >= 2)
  assert.equal(lay.pageCount, lay.fewest)
  lay.pages.forEach((page, i) => {
    const said = page.items.filter((it) => it.kind === 'text').map((t) => t.text)
    assert.equal(page.items[0].id, 'watermark', 'the faint logo behind every page')
    if (i === 0) assert.ok(said.includes('Website:') && !said.some((t) => /^Page \d/.test(t)))
    else assert.ok(said.includes(`Page ${i + 1} of ${lay.pageCount}`), `page ${i + 1}`)
  })
  const last = lay.pages[lay.pages.length - 1].items.filter((it) => it.kind === 'text')
  const sign = last.find((t) => t.text === 'Florian Musau')
  assert.ok(sign, 'the signature is on the last page')
  assert.ok(last.some((t) => /^Paragraph \d+/.test(t.text) && t.y > sign.y), 'with some of the words before it')
})

await ok('the PDF of a paper: the pages of the layout, A4, the three pictures once, the title and the subject, the words of the paper, the same file every time', () => {
  for (const kind of FORMAL_KINDS) {
    const comm = sample(kind)
    const file = buildCommunicationFile(comm)
    const pdf = Buffer.from(file.bytes).toString('latin1')
    assert.ok(pdf.startsWith('%PDF-1.') && pdf.trimEnd().endsWith('%%EOF'))
    assert.equal((pdf.match(/\/Type\s*\/Page\b(?!s)/g) || []).length, file.pageCount, kind)
    assert.equal(file.pageCount, 1)
    assert.ok(/\/MediaBox\s*\[\s*0 0 595\.28 841\.89\s*\]/.test(pdf), 'A4')
    assert.equal((pdf.match(/\/Subtype\s*\/Image/g) || []).length, 3, 'the logo, the faint logo and the globe')
    assert.ok(pdf.includes(`/Title (${KIND_LABEL[kind]} ${formatCommRef(kind, 2026, 1)})`.replace(/\//g, '/')) || pdf.includes(`${KIND_LABEL[kind]} SNS/${KIND_CODE[kind]}/2026/001`), `${kind}: the title`)
    assert.ok(pdf.includes('/Subject (Staff meeting on Friday)') || pdf.includes('/Subject (Confirmation of your role)'), 'the subject')
    assert.ok(/\/CreationDate\s*\(D:20261222/.test(pdf), 'dated the day it was sent')
    assert.ok(pdf.includes(formatCommRef(kind, 2026, 1)) && pdf.includes('Florian Musau') && pdf.includes('Website:') && pdf.includes('Always Connected.'))
    assert.equal(file.fileName, composeCommunication(comm).fileName)
    assert.equal(Buffer.compare(Buffer.from(file.bytes), Buffer.from(buildCommunicationFile(comm).bytes)), 0, 'the same paper makes the same file, so what is downloaded and printed is the same')
    assert.equal(prepareCommunication(comm).layout.size, file.size)
  }
  const long = buildCommunicationFile(sample('circular', { body: WORST_BODIES['bullets']() }))
  const pdf = Buffer.from(long.bytes).toString('latin1')
  assert.ok(long.pageCount >= 2)
  assert.equal((pdf.match(/\/Type\s*\/Page\b(?!s)/g) || []).length, long.pageCount)
  for (let p = 2; p <= long.pageCount; p++) assert.ok(pdf.includes(`(Page ${p} of ${long.pageCount})`))
  assert.equal((pdf.match(/\/Subtype\s*\/Image/g) || []).length, 3, 'still three pictures however many pages')
  const sizes = [...pdf.matchAll(/BT \/F\d+ ([0-9.]+) Tf /g)].map((m) => Number(m[1]))
  assert.ok(sizes.every((s) => s >= 8 && s <= 12), 'nothing above 12 points')
})

// ======================================================================================================================
// 5. the list a person reads
// ======================================================================================================================
const rows = [
  paper({ id: 1, issuedAt: '2026-12-01T08:00:00Z', refNo: 1, title: 'First memo' }),                                   // to tim, opened
  paper({ id: 2, kind: 'notice', issuedAt: '2026-12-10T08:00:00Z', refNo: 1, title: 'A notice' }),                    // to tim, not opened
  paper({ id: 3, kind: 'news', refYear: null, refNo: null, signName: '', signTitle: '', issuedAt: '2026-12-15T08:00:00Z', title: 'News item', recipientCount: 3 }), // to tim, withdrawn
  paper({ id: 4, kind: 'letter', issuedAt: '2026-12-12T08:00:00Z', refNo: 1, title: 'A letter to sam', recipientCount: 1 }),   // to sam only
  paper({ id: 5, kind: 'news', refYear: null, refNo: null, signName: '', signTitle: '', issuedAt: '2026-12-20T08:00:00Z', title: 'Fresh news', recipientCount: 3 }), // to tim, not opened
]
rows[2] = { ...rows[2], withdrawnAt: '2026-12-16T08:00:00Z', withdrawnBy: 'florian', withdrawReason: 'Posted by mistake' }
const marks = [
  { communicationId: 1, memberId: 'tim', viewedAt: '2026-12-02T08:00:00Z' }, { communicationId: 1, memberId: 'sam', viewedAt: null }, { communicationId: 1, memberId: 'amina', viewedAt: '2026-12-02T09:00:00Z' },
  { communicationId: 2, memberId: 'tim', viewedAt: null }, { communicationId: 2, memberId: 'sam', viewedAt: null },
  { communicationId: 3, memberId: 'tim', viewedAt: null },
  { communicationId: 4, memberId: 'sam', viewedAt: null },
  { communicationId: 5, memberId: 'tim', viewedAt: null }, { communicationId: 5, memberId: 'sam', viewedAt: '2026-12-21T08:00:00Z' }, { communicationId: 5, memberId: 'amina', viewedAt: null },
]
const warnings = [{ id: 9, memberId: 'tim', refYear: 2026, refNo: 3, level: 2, nature: 'attendance', letterDate: '2026-12-18', issuedAt: '2026-12-18T08:00:00Z', viewedAt: null, withdrawnAt: null }]

await ok('a person\'s list: newest first; what was sent to them, what is new, what was withdrawn; a withdrawn paper stays in the list and is no longer new', () => {
  const feed = feedItems({ communications: rows, recipients: marks, letters: [], meId: 'tim' })
  assert.deepEqual(feed.map((i) => i.key), ['c5', 'c3', 'c4', 'c2', 'c1'])
  const by = Object.fromEntries(feed.map((i) => [i.key, i]))
  assert.deepEqual([by.c1.toMe, by.c1.unread], [true, false], 'opened')
  assert.deepEqual([by.c2.toMe, by.c2.unread], [true, true], 'not opened yet')
  assert.deepEqual([by.c3.toMe, by.c3.unread, by.c3.withdrawn], [true, false, true], 'withdrawn is not new')
  assert.deepEqual([by.c4.toMe, by.c4.unread], [false, false], 'a letter to someone else is not Tim\'s to read (the Director sees it in the list)')
  assert.deepEqual([by.c5.toMe, by.c5.unread], [true, true])
  assert.equal(by.c2.ref, 'SNS/NOT/2026/001')
  assert.equal(by.c3.ref, '', 'news has no number')
  assert.equal(by.c2.from, 'Florian Musau')
  assert.equal(by.c1.source, 'communication')
  assert.equal(by.c1.item, rows[0])
})

await ok('who has read it (for the sender and the Director): opened by X of Y; a person only sees their own mark', () => {
  const feed = Object.fromEntries(feedItems({ communications: rows, recipients: marks, letters: [], meId: 'florian' }).map((i) => [i.key, i]))
  assert.deepEqual([feed.c1.readBy, feed.c1.sentTo], [2, 3])
  assert.deepEqual([feed.c2.readBy, feed.c2.sentTo], [0, 2])
  assert.deepEqual([feed.c5.readBy, feed.c5.sentTo], [1, 3])
  assert.ok(Object.values(feed).every((i) => !i.toMe && !i.unread), 'the sender is not one of the readers')
  const memberView = feedItems({ communications: rows.slice(0, 1), recipients: [marks[0]], letters: [], meId: 'tim' })[0]
  assert.deepEqual([memberView.toMe, memberView.unread, memberView.sentTo], [true, false, 1], 'a member has only their own row: the count of the whole is the paper\'s (recipientCount) for the Director')
  assert.equal(feedItems({ communications: [rows[1]], recipients: [], letters: [], meId: 'tim' })[0].sentTo, rows[1].recipientCount, 'with no rows to count, the number the paper carries')
})

await ok('warning letters are listed among the official letters, tagged as warning letters; the member\'s unread count includes them', () => {
  const feed = feedItems({ communications: rows, recipients: marks, letters: warnings, meId: 'tim' })
  const w = feed.find((i) => i.source === 'warning')
  assert.deepEqual([w.key, w.kind, w.tag, w.title, w.ref, w.toMe, w.unread], ['w9', 'letter', 'Warning letter', 'Second written warning \u2013 Attendance / punctuality', 'SNS/HR/WL/2026/003', true, true])
  assert.deepEqual(feed.map((i) => i.key), ['c5', 'w9', 'c3', 'c4', 'c2', 'c1'], 'in the order they were issued')
  assert.equal(itemsOfKind(feed, 'letter').length, 2, 'the letter to Sam and the warning letter')
  const seen = feedItems({ communications: [], recipients: [], letters: [{ ...warnings[0], viewedAt: '2026-12-19T08:00:00Z' }, { ...warnings[0], id: 10, withdrawnAt: '2026-12-19T08:00:00Z' }, { ...warnings[0], id: 11, memberId: 'sam' }], meId: 'tim' })
  assert.deepEqual(seen.map((i) => [i.id, i.unread, i.withdrawn, i.toMe]).sort((a, b) => a[0] - b[0]), [[9, false, false, true], [10, false, true, true], [11, false, false, false]])
})

await ok('the counts on the tabs: how many of each kind, and how many are new (withdrawn ones do not count as new)', () => {
  const feed = feedItems({ communications: rows, recipients: marks, letters: warnings, meId: 'tim' })
  const c = countKinds(feed)
  assert.equal(c.all, 6)
  assert.equal(c.unread, 3, 'the notice, the fresh news and the warning letter')
  assert.deepEqual([c.letter, c.memo, c.notice, c.circular, c.directive, c.document, c.news], [2, 1, 1, 0, 0, 0, 2])
  assert.deepEqual(c.unreadBy, { letter: 1, memo: 0, notice: 1, circular: 0, directive: 0, document: 0, news: 1 })
  assert.deepEqual(itemsOfKind(feed, 'all'), feed)
  assert.deepEqual(itemsOfKind(feed, 'unread').map((i) => i.key), ['c5', 'w9', 'c2'])
  assert.deepEqual(itemsOfKind(feed, 'news').map((i) => i.key), ['c5', 'c3'])
  assert.deepEqual(itemsOfKind(feed, 'circular'), [])
  const none = countKinds([])
  assert.deepEqual([none.all, none.unread, none.memo, none.unreadBy.news], [0, 0, 0, 0])
})

await ok('a row from the database becomes a paper the app can use, and a missing column does not break it', () => {
  const m = mapCommunication({ id: 5, kind: 'memo', title: 'T', body: 'B', audience: 'department', department: 'sales', addressee: 'All staff, Sales & Marketing Department', ref_year: '2026', ref_no: '7', letter_date: '2026-12-22',
    sign_name: 'A', sign_title: 'B', issued_by: 'u1', issued_by_name: 'Florian Musau', issued_at: '2026-12-22T10:00:00+00:00', recipient_count: '4', withdrawn_at: null, withdrawn_by: null, withdraw_reason: null })
  assert.deepEqual([m.id, m.kind, m.refYear, m.refNo, m.department, m.recipientCount, m.withdrawnAt, m.withdrawReason, m.issuedByName], [5, 'memo', 2026, 7, 'sales', 4, null, '', 'Florian Musau'])
  const bare = mapCommunication({ id: 1, kind: 'news' })
  assert.deepEqual([bare.title, bare.body, bare.refNo, bare.refYear, bare.signName, bare.recipientCount, bare.withdrawnAt, bare.issuedBy], ['', '', null, null, '', 0, null, null])
  assert.deepEqual(mapCommunicationRecipient({ communication_id: 5, member_id: 'u2', member_name: 'Tim', viewed_at: null }), { communicationId: 5, memberId: 'u2', memberName: 'Tim', viewedAt: null })
  assert.deepEqual(mapCommunicationRecipient({ communication_id: 5 }), { communicationId: 5, memberId: undefined, memberName: '', viewedAt: null })
})

// ======================================================================================================================
// 6. the words shown when the database says no
// ======================================================================================================================
const migration = noComments(read('supabase/update-56-migration.sql'))
await ok('every refusal the database can give has plain words on the screen: the message itself, or a sentence for the cases that are not about the words', () => {
  const messages = [...migration.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, '\'').replace(/%/g, '5'))
  assert.ok(messages.length >= 25, `found the messages of the SQL (${messages.length})`)
  const passThrough = messages.filter((text) => communicationErrorMessage({ message: text }) === text)
  const lost = messages.filter((text) => !passThrough.includes(text))
  // the only messages that are not shown as they are: those for a paper that cannot be changed (nobody is offered a way to do it) and a refusal that has a sentence of its own
  assert.deepEqual([...new Set(lost)].sort(), ['A paper that has been sent cannot be changed or removed.'], `these messages would be swallowed by the fallback: ${JSON.stringify(lost)}`)
  assert.equal(communicationErrorMessage(null), '')
  assert.equal(communicationErrorMessage(undefined), '')
  assert.equal(communicationErrorMessage({ message: 'something odd' }), 'It could not be sent. Please try again.')
  assert.equal(communicationErrorMessage({ message: 'something odd' }, 'Fallback.'), 'Fallback.')
})

await ok('when Update 56 has not been run in the database the person is told to run it, whatever the way the database says so', () => {
  for (const error of [{ code: 'PGRST202' }, { code: 'PGRST205' }, { code: '42P01' }, { code: '42883' },
    { message: 'Could not find the function public.issue_communication(p_audience, p_body) in the schema cache' },
    { message: 'relation "public.communications" does not exist' }, { message: 'Could not find the table \'public.communication_recipients\' in the schema cache' }]) {
    assert.equal(communicationErrorMessage(error), COMM_NEEDS_UPDATE, JSON.stringify(error))
  }
  assert.match(COMM_NEEDS_UPDATE, /update-56-migration\.sql/)
  assert.equal(communicationErrorMessage({ code: '42501', message: 'new row violates row-level security policy' }), 'You are not allowed to send this kind of paper.')
  assert.equal(communicationErrorMessage({ message: 'permission denied for table communications' }), 'You are not allowed to send this kind of paper.')
  assert.equal(communicationErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "communications_ref_unique"' }), 'Another paper was sent at the same moment. Please try again.')
})

// ======================================================================================================================
// 7. the SQL, and how the app is wired
// ======================================================================================================================
await ok('the SQL has the same limits, kinds, departments, reference codes and characters as the form', () => {
  const limits = JSON.parse(migration.match(/limits constant jsonb := '(\{[\s\S]*?\})'::jsonb/)[1])
  assert.deepEqual(limits, { title: COMM_LIMITS.title, body: COMM_LIMITS.body, lines: COMM_LIMITS.lines, sign_name: COMM_LIMITS.sign_name, sign_title: COMM_LIMITS.sign_title })
  assert.ok(new RegExp(`check \\(kind in \\(${KINDS.map((k) => `'${k}'`).join(', ')}\\)\\)`).test(migration), 'the kinds, in the same order')
  assert.ok(new RegExp(`audience in \\(${AUDIENCES.map((a) => `'${a}'`).join(', ')}\\)`).test(migration), 'the audiences')
  assert.ok(new RegExp(`department in \\(${DEPARTMENTS.map((d) => `'${d}'`).join(', ')}\\)`).test(migration), 'the departments')
  assert.ok(/char_length\(title\) between 3 and 150/.test(migration) && /char_length\(body\) between 1 and 8000/.test(migration) && /char_length\(c_title\) < 3/.test(migration))
  assert.ok(/char_length\(r\) < 5/.test(migration) && /char_length\(r\) > 300/.test(migration) && COMM_LIMITS.reason_min === 5 && COMM_LIMITS.reason === 300, 'the reason for withdrawing: 5 to 300 letters')
  // the database numbers each kind of paper separately, one counter for each kind and year (the reference text, SNS/MEMO/2026/001, is put together by the app from the kind, the year and the number)
  assert.ok(/create table if not exists public\.communication_counters \(\s*kind\s+text[^;]*ref_year\s+int[^;]*last_no\s+int[^;]*primary key \(kind, ref_year\)/.test(migration), 'a counter for each kind and year')
  assert.ok(/create unique index[^;]*communications_ref_unique[^;]*\(kind, ref_year, ref_no\)/.test(migration), 'no two papers of a kind have the same number in a year')
  assert.deepEqual(Object.keys(KIND_CODE), FORMAL_KINDS, 'every kind that is numbered has a code, and news has none')
  const printable = migration.match(/printable constant text := '\^\[([^\]]*)\]\*\$'/)[1]
  const rangesOf = (list) => [...list.matchAll(/\\u([0-9a-f]{4})(?:-\\u([0-9a-f]{4}))?/g)].map((m) => [parseInt(m[1], 16), parseInt(m[2] || m[1], 16)])
  const ranges = rangesOf(printable)
  const bodyRanges = rangesOf(migration.match(/printable_body constant text := '\^\[\\n([^\]]*)\]\*\$'/)[1])
  const inside = (list, cp) => list.some(([a, b]) => cp >= a && cp <= b)
  for (let cp = 0; cp < 0x10000; cp++) {
    assert.equal(inside(ranges, cp), isPrintable(cp), `U+${cp.toString(16)}: the form and the database agree on whether it can be printed`)
    assert.equal(inside(bodyRanges, cp), isPrintable(cp), `U+${cp.toString(16)}: the same for the message text, which also holds line breaks`)
  }
})

await ok('the SQL: the Director sends the six official kinds and any admin the news; nobody edits or deletes; a person reads only what is theirs; the numbers cannot be touched', () => {
  for (const table of ['communications', 'communication_recipients', 'communication_counters']) assert.ok(new RegExp(`create table if not exists public\\.${table}`).test(migration), table)
  for (const table of ['communications', 'communication_recipients']) assert.ok(new RegExp(`alter table public\\.${table} enable row level security`).test(migration), `${table} has row security`)
  assert.ok(!/create policy "[^"]*" on public\.communications? for (insert|update|delete|all)/.test(migration) && !/policy "[^"]*" on public\.communication_recipients for (insert|update|delete|all)/.test(migration), 'no policy lets anyone write')
  assert.ok(/grant select on public\.communications to authenticated;/.test(migration) && !/grant (insert|update|delete|all)[^;]*public\.communications? to (authenticated|anon)/.test(migration), 'only reading is granted')
  assert.ok(/revoke all on public\.communication_counters from anon, authenticated/.test(migration), 'the number counter is out of reach')
  assert.ok(/policy "comm_select" on public\.communications for select\s+using \(public\.is_director\(\) or issued_by = auth\.uid\(\) or public\.communication_is_mine\(id\)\)/.test(migration), 'the Director, the sender and the people it was sent to read a paper')
  assert.ok(/policy "comm_recipients_select" on public\.communication_recipients for select\s+using \(member_id = auth\.uid\(\) or public\.is_director\(\) or public\.communication_issued_by_me\(communication_id\)\)/.test(migration), 'a person reads their own mark; the Director and the sender read every mark')
  assert.ok(/Only the Director can send official letters, memos, notices, circulars, directives and other official documents/.test(migration))
  assert.ok(/Only an admin can post news and updates/.test(migration))
  assert.ok(/You cannot send a paper to yourself/.test(migration))
  assert.ok(/A paper that has been sent cannot be changed or removed/.test(migration))
  for (const fn of ['issue_communication', 'mark_communication_viewed', 'withdraw_communication']) assert.ok(new RegExp(`create or replace function public\\.${fn}\\([^)]*\\)[\\s\\S]{0,200}security definer set search_path = public`).test(migration), `${fn} is security definer with a fixed search path`)
  assert.ok(/grant execute on function public\.issue_communication\(text, text, text, text, text, uuid\[\], text, text\) to authenticated;/.test(migration))
  assert.ok(/revoke all on function public\.communication_clean\(text, text, text, text, text\) from public, anon, authenticated/.test(migration))
  assert.ok(/pg_publication_tables[\s\S]{0,200}communications[\s\S]{0,300}alter publication supabase_realtime add table public\.communications/.test(migration), 'a new paper reaches people without a reload')
  assert.ok(/notify pgrst, 'reload schema'/.test(migration))
  assert.ok(!/^\s*(delete\s+from|truncate|drop\s+table|drop\s+column)\b/im.test(migration), 'nothing existing is removed')
  assert.ok(!/\bupdate\s+public\.(?!communication)/i.test(migration.replace(/before update or delete/g, '')), 'no existing table is changed')
})

const app = read('src/App.jsx')
await ok('the app: papers are loaded, kept up to date and given to the screens that show them; the app never writes the tables itself', () => {
  assert.ok(/fetchAll\('communications'\)/.test(app) && /fetchAll\('communication_recipients'\)/.test(app), 'both are read')
  assert.ok(/channel\('communications-realtime'\)/.test(app) && /table: 'communications'/.test(app) && /table: 'communication_recipients'/.test(app), 'a new paper shows up without a reload')
  assert.ok(/removeChannel\(commChannel\)/.test(app), 'and the channel is let go')
  assert.ok(/rpc\('issue_communication', issueParams\(clean\)\)/.test(app) && /rpc\('mark_communication_viewed'/.test(app) && /rpc\('withdraw_communication'/.test(app))
  assert.ok(!/\.from\('communication(s|_recipients|_counters)'\)\s*\.(insert|update|delete|upsert)/.test(app), 'the app never writes a paper')
  assert.ok(/await refreshLetters\(\)\s*await refreshCommunications\(\)/.test(app), 'they are read when the person signs in')
  assert.ok(/refreshLetters\(\); refreshCommunications\(\)/.test(app), 'and again when the person comes back to the window')
  assert.ok(/setCommRows\(\[\]\)[\s\S]{0,200}setCommRecipients\(\[\]\)[\s\S]{0,100}setCommLoaded\(false\)/.test(app), 'and forgotten at sign-out')
  assert.ok(/refreshLetters\(\), refreshCommunications\(\)\]/.test(app), 'and read again after a restore')
  assert.ok(/feedItems\(\{ communications: commRows, recipients: commRecipients, letters: currentUser\.isDirector \? letterRows : myLetters, meId: currentUser\.id \}\)/.test(app), 'the Director sees every warning letter among the letters, everyone else their own')
  assert.ok(/communications,\s*myLetters/.test(app) || /extras = \{\s*communications,/.test(app), 'the list is given to the dashboards')
  assert.ok(/forMember: \(memberId\) => feedItems\(/.test(app), 'the Director\'s page about one member can list what was sent to that member')
  assert.ok(/onViewed: handleViewCommunication/.test(app) && /onIssue: handleIssueCommunication/.test(app) && /onWithdraw: handleWithdrawCommunication/.test(app))
  assert.ok(/if \(!item \|\| item\.source !== 'communication' \|\| !item\.toMe \|\| !item\.unread\) return/.test(app), 'only the first time a person opens a paper sent to them is remembered')
})

await ok('the Director\'s and the admins\' screens: a Communications tab with a number for what is new, the kinds across the top, and the form; writing is offered only to someone who may send', () => {
  const admin = read('src/components/AdminDashboard.jsx')
  assert.ok(/data-tab-communications="true"/.test(admin) && /setTab\('communications'\)/.test(admin) && /tab === 'communications' && comm && <CommunicationsBrowser comm=\{comm\} \/>/.test(admin))
  assert.ok(/data-comm-tab-badge=\{commCounts\.unread\}/.test(admin) && /commCounts\.unread > 0/.test(admin), 'the tab says how many are new')
  assert.ok(/<CommunicationBanner items=\{comm\.feed\} actions=\{comm\.actions\}/.test(admin), 'an admin is told about a paper sent to them')
  assert.ok(/communications=\{\(extras && extras\.communications\) \|\| null\}/.test(admin), 'the staff page gets the list too')
  const ui = read('src/components/Communications.jsx')
  assert.ok(/const kinds = kindsFor\(me\)\s+const mayWrite = canWrite && kinds\.length > 0/.test(ui), 'the form is offered only to someone who may send something, and only where the screen allows it')
  assert.ok(/kinds\.length === 1 \? 'Post news' : 'Write a communication'/.test(ui), 'an admin who is not the Director is offered to post news; the Director to write a communication')
  assert.ok(/KINDS\.map\(\(k\) => \[k, KIND_TAB\[k\]\]\)/.test(ui), 'the kinds across the top, in the request\'s order')
  const staff = read('src/components/StaffDetail.jsx')
  assert.ok(/<Section title="Communications">/.test(staff), 'the Director\'s page about a member: "Warning letter" became "Communications"')
  assert.ok(!/<Section title="Warning letters">/.test(staff), 'no section is still called Warning letters')
  assert.ok(/<StaffLetters /.test(staff) && /<StaffCommunications /.test(staff) && /communications\.forMember\(member\.id\)\.filter\(\(i\) => i\.source === 'communication'\)/.test(staff), 'the member\'s warning letters, and what else was sent to them')
})

await ok('the members\' portal: "Quick access" with four tabs (Jobs, Customers, Expenses, Communications), the choices of the chosen tab beneath it, and a number on Communications when something is new', () => {
  const dash = read('src/components/MemberDashboard.jsx')
  assert.ok(!/Quick actions/.test(dash), 'the old name is gone')
  assert.ok(/>Quick access</.test(dash))
  assert.ok(/role="tablist" aria-label="Quick access"/.test(dash) && /role="tab"/.test(dash) && /aria-selected=\{quickTab === t\.key\}/.test(dash) && /role="tabpanel"/.test(dash), 'tabs a screen reader understands')
  const tabs = dash.slice(dash.indexOf('const quickTabs = ['), dash.indexOf('const openComms'))
  assert.deepEqual([...tabs.matchAll(/key: '([a-z]+)', label: '([A-Za-z]+)'/g)].map((m) => [m[1], m[2]]), [['jobs', 'Jobs'], ['customers', 'Customers'], ['expenses', 'Expenses'], ['communications', 'Communications']], 'the four tabs, in the request\'s order')
  assert.ok(/\.\.\.\(canMakePurchases \? \[\{ key: 'expenses'/.test(tabs), 'Expenses only for those who may submit a purchase (as the cards always were)')
  assert.ok(/key: 'communications', label: 'Communications', badge: commCounts\.unread/.test(tabs), 'a number on Communications')
  const panel = (key, next) => dash.slice(dash.indexOf(`{quickTab === '${key}' && `), next ? dash.indexOf(`{quickTab === '${next}' && `) : dash.indexOf('</div>', dash.indexOf(`{quickTab === '${key}' && `) + 20))
  const labels = (text) => [...text.matchAll(/label="([^"]+)"/g)].map((m) => m[1])
  assert.deepEqual(labels(panel('jobs', 'customers')), ['File a new job', 'All my jobs', 'Pending jobs', 'Jobs today', 'Assigned to me'], 'Jobs: file a job, all my jobs, pending jobs, jobs today, assigned to me')
  assert.deepEqual(labels(panel('customers', 'expenses')), ['Record new customer', 'My customers', 'Field visits'], 'Customers: record a new customer, my customers (and the sales team\'s field visits)')
  assert.ok(/isSales && \(\s*<NavCard icon=\{MapPin\} label="Field visits"/.test(panel('customers', 'expenses')), 'field visits stay for the sales team')
  assert.deepEqual(labels(panel('expenses', 'communications')), ['Submit a purchase', 'My Expenses/Purchases'], 'Expenses: submit a purchase, my expenses/purchases')
  const comms = panel('communications')
  assert.ok(/label="All communications"/.test(comms) && /KINDS\.map\(\(k\) => \(/.test(comms) && /label=\{KIND_PLURAL\[k\]\}/.test(comms), 'Communications: all of them, then one for each kind')
  assert.ok(/badge=\{commCounts\.unread\}/.test(comms) && /badge=\{commCounts\.unreadBy\[k\]\}/.test(comms), 'with how many are new')
  const commFull = dash.slice(dash.indexOf("{quickTab === 'communications' && "), dash.indexOf('</Collapsible>', dash.indexOf("{quickTab === 'communications' && ")) + '</Collapsible>'.length)
  // Update 57: the many choices of Communications are folded away until the heading is clicked, like "All expenses/purchases" in the admin portal
  assert.ok(/import Collapsible from '\.\/Collapsible'/.test(dash), 'the same component the admin portal folds "All expenses/purchases" with')
  assert.ok(/<Collapsible title="Communications" summary=\{commCounts\.all === 0 \? 'Nothing yet' : `\$\{commCounts\.all\} in all`\}/.test(comms), 'a heading with how many there are')
  assert.ok(/badge=\{commCounts\.unread > 0 \? <span className="sns-badge sns-badge-new" data-comm-unread=\{commCounts\.unread\}>\{commCounts\.unread\} new<\/span> : null\}>/.test(comms), 'and how many are new, so a new one is seen without opening it')
  assert.ok(!/defaultOpen/.test(commFull), 'closed until clicked')
  assert.ok(commFull.indexOf('<Collapsible') < commFull.indexOf('label="All communications"') && /KINDS\.map/.test(commFull) && commFull.indexOf('KINDS.map') < commFull.indexOf('</Collapsible>'), 'all the choices are inside the folding part')
  assert.ok(/style=\{\{ gridColumn: '1 \/ -1' \}\} data-quick-collapsible="communications"/.test(commFull), 'the heading spans the whole row')
  assert.ok(/data-quick-comm-choices="true"/.test(commFull) && /grid grid-cols-2 sm:grid-cols-4 gap-3/.test(commFull.slice(commFull.indexOf('data-quick-comm-choices') - 120, commFull.indexOf('data-quick-comm-choices'))), 'the choices keep their rows of four')
  assert.ok(/^\[data-quick-collapsible\] \.sns-collapsible-hint, \[data-quick-collapsible\] \.sns-collapsible-head \.sns-text-faint \{ color: var\(--ink-soft\); \}$/m.test(read('src/styles/index.css')), 'the small words on the heading use the softer ink, as the rest of Quick access does')
  const adminDash = read('src/components/AdminDashboard.jsx')
  assert.ok(/<Collapsible title="All expenses\/purchases"/.test(adminDash), 'the admin feature it copies is still there')
  assert.ok(!/<Collapsible/.test(dash.slice(0, dash.indexOf("{quickTab === 'communications' && "))), 'no other part of the portal changed')
  assert.ok(/useState\('jobs'\)/.test(dash), 'it opens on Jobs')
  assert.ok(/<CommunicationBanner items=\{comm\.feed\} actions=\{comm\.actions\}/.test(dash), 'a banner tells a member when a communication arrives')
  assert.ok(/view === 'comms'/.test(dash) && /canWrite=\{false\}/.test(dash), 'a member reads and cannot write')
  assert.ok(/data-quick-leave="true"/.test(dash), 'My leave is still one click away')
})

await ok('the new screens use no faint ink for words, and they work on the keyboard like the other windows: the cursor moves in and stays in, Escape steps back, a filled-in form asks before it closes', () => {
  const css = read('src/styles/index.css')
  const rules = css.split('\n').filter((line) => /^\s*\.sns-(comm|cm-|news|quick|letter-banner-actions)/.test(line.split('{')[0]))
  assert.ok(rules.length >= 8, `found the rules of the new screens (${rules.length})`)
  assert.deepEqual(rules.filter((line) => /--ink-faint/.test(line)), [], 'no rule of the new screens colours words with the faint ink')
  for (const file of ['Communications', 'CommunicationForm', 'NewsCard']) assert.ok(!/sns-text-faint/.test(read(`src/components/${file}.jsx`)), `${file} uses no faint text`)
  // the numbers and the "New" marks are solid pills that read at 4.5:1 in both modes (the old pale red badge is 4.05:1 in the dark), the tabs that are not open and the
  // words under the choices of Quick access use the softer ink (6.6:1 and better) and not the faint one (3.1:1)
  assert.ok(/^\.sns-badge-new \{ background: var\(--overdue\); color: #fff; \}$/m.test(css) && /^\[data-theme="dark"\] \.sns-badge-new \{ color: var\(--paper\); \}$/m.test(css), 'the new pill: white words on the red in the light, the dark paper colour on it in the dark')
  assert.ok(/^\[data-quick-tabs\] > \.sns-tab:not\(\.active\) \{ color: var\(--ink-soft\); \}$/m.test(css), 'the tabs that are not open')
  assert.ok(/^\[data-quick-panel\] \{ --nav-card-desc: var\(--ink-soft\); \}$/m.test(css) && /color: 'var\(--nav-card-desc, var\(--ink-faint\)\)'/.test(read('src/components/shared.jsx')), 'the words under the choices')
  assert.ok(/badgeClass = 'sns-badge-overdue'/.test(read('src/components/shared.jsx')) && /<span className=\{`sns-badge \$\{badgeClass\}`\}>/.test(read('src/components/shared.jsx')), 'a choice can have its own kind of number (the red pale one stays for the others)')
  const dashSrc = code(read('src/components/MemberDashboard.jsx')), adminSrc = code(read('src/components/AdminDashboard.jsx')), commSrc = code(read('src/components/Communications.jsx'))
  assert.equal((dashSrc.match(/badgeClass="sns-badge-new"/g) || []).length, 2, 'both kinds of Communications choice use it')
  assert.ok(/className="sns-badge sns-badge-new"[^>]*data-quick-tab-badge/.test(dashSrc) && /className="sns-badge sns-badge-new"[^>]*data-comm-tab-badge/.test(adminSrc), 'and so do the numbers on the two Communications tabs')
  assert.ok(/className="sns-badge sns-badge-new" data-comm-new="true"/.test(commSrc) && /className="sns-badge sns-badge-new"[^>]*data-comm-unread=/.test(commSrc), 'and the "New" marks')
  assert.ok(!/sns-badge-overdue/.test(commSrc), 'Communications uses no pale red badge')
  assert.ok(/className="sns-badge sns-badge-new" data-letter-new="true"/.test(read('src/components/WarningLetters.jsx')), 'and the warning letters, which are listed there too, have the same "New" mark')
  const formSrc = code(read('src/components/CommunicationForm.jsx'))
  assert.ok(/useModal\(rootRef,/.test(formSrc) && /<div ref=\{rootRef\} className="no-print sns-letter-overlay" role="dialog" aria-modal="true"/.test(formSrc), 'the form is a modal dialog')
  assert.ok(!/addEventListener\('keydown'/.test(formSrc), 'with no key handler of its own')
  assert.ok(/const dirty = !done && /.test(formSrc) && /data-cm-leave="true"/.test(formSrc) && /data-cm-keep="true"/.test(formSrc) && /data-cm-discard="true"/.test(formSrc), 'closing a filled-in form asks first')
  assert.ok(/onClick=\{requestClose\} disabled=\{busy\} className="sns-icon-btn"/.test(formSrc) && /onClick=\{requestClose\} disabled=\{busy\} data-cm-cancel="true"/.test(formSrc), 'the cross and Cancel ask')
  assert.ok(/if \(done\) onClose\(\); else if \(leaving \|\| confirming \|\| previewing\) backToForm\(\); else requestClose\(\)/.test(formSrc), 'Escape steps back (from the question, from the preview of a news post, then the window)')
  assert.ok(/role="alertdialog"[^>]*data-cm-confirm|data-cm-confirm="true" role="alertdialog"/.test(formSrc), 'the question before sending is an alert dialog')
  assert.ok(/sns-letter-modal\$\{done \? ' sns-letter-modal-done' : ''\}/.test(formSrc), 'the window shrinks to its words once the paper is sent')
  const ui = code(read('src/components/Communications.jsx'))
  assert.ok(/useModal\(rootRef, \{ onEscape: onClose/.test(ui), 'the news window is a window too')
  assert.ok(/Suspense/.test(ui) && /lazy\(\(\) => import\('\.\/LetterViewer'\)\)/.test(ui) && /lazy\(\(\) => import\('\.\/CommunicationForm'\)\)/.test(ui), 'the page layout, the pictures and the form are loaded only when opened, so the rest of the app does not get heavier')
})

await ok('a member is never offered a way to send, change, withdraw or remove a paper: those exist only for the people who may, and the viewer only reads', () => {
  const ui = code(read('src/components/Communications.jsx'))
  assert.ok(/const canWithdraw = item\.source === 'communication' && !item\.withdrawn && \(me\.isDirector \|\| \(item\.kind === 'news' && mine && me\.role === 'admin'\)\)/.test(ui), 'withdrawing is for the Director, and for an admin only on the news that admin posted')
  assert.ok(/\{canWithdraw && !asking && <button[\s\S]{0,200}?data-comm-withdraw="true"/.test(ui), 'and the button is drawn only then')
  const viewer = code(read('src/components/LetterViewer.jsx'))
  assert.ok(!/onWithdraw|onIssue|\.rpc\(|\.update\(|\.delete\(|\.insert\(/.test(viewer), 'the viewer only reads')
  const dash = code(read('src/components/MemberDashboard.jsx'))
  assert.ok(/canWrite=\{false\}/.test(dash) && !/onIssue|onWithdraw/.test(dash), 'the members\' portal gives no way to send or withdraw')
  assert.ok(!/communication(s|_recipients)'\)\.(insert|update|delete)/.test(ui + viewer + dash))
})

await ok('Excel backup keeps Communications and who opened them, for safekeeping only', () => {
  const sheets = Object.fromEntries(TABLES.filter((t) => t.table.startsWith('communication')).map((t) => [t.table, t]))
  assert.deepEqual(Object.keys(sheets).sort(), ['communication_recipients', 'communications'])
  assert.deepEqual([sheets.communications.sheet, sheets.communication_recipients.sheet], ['Communications', 'Communication Reads'])
  assert.ok(sheets.communications.exportOnly && sheets.communication_recipients.exportOnly, 'never put back by a restore')
})

await ok('the form does not go blank when the kind is changed from news to a letter or memo: the paper is drawn only when it is there (the draft follows the typing a moment late)', () => {
  const form = read('src/components/CommunicationForm.jsx')
  // `formal` follows the kind at once; `prepared` follows the deferred draft. For one drawing after the change `formal` is true and `prepared` is null,
  // and anything that reads prepared.layout then throws and the whole page goes white (found in a real browser in Update 57; the same code was in Update 56)
  assert.ok(/const draft = useDeferredValue\(\{ kind,/.test(form) && /if \(!isFormal\(draft\.kind\)\) return null/.test(form), 'the premise: the paper is made from the deferred draft and is null for news')
  const reads = [...form.matchAll(/prepared\.layout/g)].length
  assert.ok(reads >= 4, `the paper is read in several places (${reads})`)
  assert.ok(/\{formal && prepared\s*\?\s*<LetterPreview layout=\{prepared\.layout\}/.test(form), 'the picture of the paper only when it is there')
  assert.ok(/\{formal && prepared && \(\s*<p className=\{`sns-letter-meter/.test(form), 'the line that says how many pages and what size only when it is there')
  assert.ok(!/\{formal && \(\s*<p className=\{`sns-letter-meter/.test(form), 'never on `formal` alone')
})

await ok('the test chain runs this file', () => {
  const chain = JSON.parse(read('package.json')).scripts.test
  assert.ok(chain.includes('node scripts/test-communications.mjs'))
  assert.ok(chain.indexOf('test-warning-letter.mjs') < chain.indexOf('test-communications.mjs'), 'after the letters it builds on')
})

console.log(`${n} communications checks passed`)
