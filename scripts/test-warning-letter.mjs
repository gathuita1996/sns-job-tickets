// Update 55: the warning letter. Plain logic and plain files only (no browser, no database, no network):
//   1. the letter's words are the template's words (the sentences below are copied word for word from SNS_Warning_Letter_Template.docx),
//      for every option (A, B, C) and every kind of concern, with the Director's words filled in where the template has curly braces
//   2. what the form accepts (every field, its limit, the dates, the ticks, the characters the printed letter can draw)
//   3. a member's standing (green, 1st / 2nd yellow, 3rd red = dismissal), the 6 / 12 months, withdrawn letters
//   4. the pages (Update 56): the new letterhead on every page, as many A4 pages as the words need, the text 12 points and made smaller (never below
//      10 points) only when that saves a page, a paper that would need more than MAX_PAGES pages even at 10 points refused, nothing outside the margins
//   5. the PDF file, the preview with {curly braces}, the file name, the words shown for each database refusal
//   6. the SQL that gives the real database the same rules (compared with the numbers in the app), and how the app is wired
// The same rules are also run against a real PostgreSQL by the maintainer's database tests (the form and the database must agree on thousands
// of cases), and the screens are driven by the maintainer's UI tests; those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  A_BASIS, ATT_NOT, COMMON_OPTIONAL, COMMON_REQUIRED, DAYS_RANGE, DELIVERY, EXTRA_PRINTABLE, INS_HOW, JOB_TITLES, JOB_TITLE_OTHER, LEVELS, LEVEL_NAME, LEVEL_SHORT, LEVEL_WORD, LIMITS, LETTER_NEEDS_UPDATE,
  MONTHS_CHOICES, NATURES, NATURE_LABEL, OPTION_LETTER, R_FINDING, REF_PREFIX, SIGNATORY, STATUS, SUPPORT,
  addDays, addMonthsClamped, composeLetter, fieldName, firstNameOf, formatRef, isPrintable, jobTitleChoice, joinWith, letterErrorMessage, listedJobTitle, lettersOf, longDate, nextLevel,
  normalizeContent, requiredFields, standingFor, startingDraft, tidy, unopenedLetters, validateLetter, validUntil, warningLevel,
} from '../src/lib/warningLetter.js'
import { BIGGEST, MARGIN, MAX_PAGES, PAGE, SMALLEST, WARNING_LETTER_MAX_PAGES, describeLayout, fitDocument, layoutDocument } from '../src/lib/letterLayout.js'
import { CONTENT_W, FRAME, furniture } from '../src/lib/letterhead.js'
import { buildLetterFile, prepareLetter } from '../src/lib/letterFile.js'
import { mapWarningLetter, warningLetterToDbFields } from '../src/lib/mappers.js'
import { COMPANY } from '../src/lib/codeOfConduct.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
const TODAY = '2026-12-21'

// ---- a letter, filled in --------------------------------------------------------------------------------------------------------------
const FULL = {
  delivery: 'hand_email', job_title: 'Network Technician', first_name: 'Timothy', issue: 'LATE REPORTING',
  d_dates: '3, 4 and 7 December 2026', d_place: 'Ukunda office', d_witnesses: 'Attendance register', d_raised: '8 December 2026', d_explanation: 'You said the matatu was late.', d_previous: 'None',
  r_date: '2026-12-09', r_where: 'the Ukunda office at 10:00 am', r_finding: 'inadequate', r_days: 7,
  e1: 'Arrive by 8:00 am every working day', e2: 'Call your supervisor before 7:30 am if you will be late', e3: 'Send the daily job report',
  review_date: '2027-01-20', review_by: 'Grace Wanjiru', support: ['coaching', 'checkins'], sign_name: SIGNATORY.name, sign_title: SIGNATORY.title,
  a_basis: 'verbal', a_verbal_date: '2026-12-10', b_first_date: '2026-10-01', c_earlier_dates: '1 October 2026 and 5 November 2026',
  att_dates: '3 December (arrived 9:40 am) and 7 December 2026 (absent)', att_not: ['notify', 'reason'],
  perf_dates: '12 and 13 December 2026', perf_what: 'you did not complete the router installation in Diani', perf_impact: 'a customer was without internet for two days',
  mis_date: '2026-12-05', mis_act: 'collected KSh 3,500 from a customer and kept it for three days', mis_policy: 'the Company cash-handling policy', mis_reason: 'it concerns the security of company money',
  ins_date: '2026-12-05', ins_how: 'failed', ins_supervisor: 'Grace Wanjiru', ins_instruction: 'to attend the Friday team meeting',
}
const letterOf = (level = 1, nature = 'attendance', over = {}, contentOver = {}) => ({
  level, nature, months: level === 1 ? 6 : 12, letterDate: TODAY, refYear: 2026, refNo: 7, memberName: 'Timothy Mwakazi', memberDepartment: 'technical', memberNumber: 'SNS-0003',
  content: { ...FULL, ...contentOver }, ...over,
})
const checked = (letter) => { const v = validateLetter(letter, TODAY); assert.ok(v.ok, JSON.stringify(v.errors)); return { ...letter, content: v.content } }
const compose = (level, nature, over, contentOver) => composeLetter(checked(letterOf(level, nature, over, contentOver)))
const text = (runs) => runs.map((r) => r.text).join('')
const section = (model, number) => model.sections[number - 1]
const para = (model, number, index = 0) => text(section(model, number).blocks[index].runs)
const fill = (template, values) => template.replace(/\{([^}]+)\}/g, (m, k) => { assert.ok(k in values, `the test has no value for {${k}}`); return values[k] })

// ======================================================================================================================
// 1. the template's words
// ======================================================================================================================
// Copied word for word from the template. {name} is where the template has [square brackets] for the Director's words.
const TEMPLATE = {
  ref: 'SNS/HR/WL/{year}/{no}',
  confidential: 'PRIVATE AND CONFIDENTIAL',
  salutation: 'Dear {first},',
  subject: 'RE: {LEVEL} WRITTEN WARNING \u2013 {issue}',
  headings: ['1. Purpose of this letter', '2. Nature of the concern', '3. Details', '4. Your opportunity to respond', '5. Expected improvement', '6. Consequences of non-improvement', '7. Duration', '8. Acknowledgement'],
  purpose: {
    1: 'This letter is a first written warning. It follows {follows} and records that your conduct or performance has fallen short of the standard the Company expects.',
    2: 'This letter is a second written warning. It follows the first written warning dated {date}, after which the required improvement has not been achieved or the matter has recurred.',
    3: 'This letter is a final written warning. It follows the earlier warning(s) dated {dates}, and the matter remains unresolved or has recurred. This is the last step before further disciplinary action.',
  },
  follows: { verbal: 'a verbal discussion on {date}', observed: 'our observations of the matters set out below' },
  concern: {
    attendance: ['Poor attendance / lateness:', " Company records show that you were absent or late on the following dates: {dates}. You did not {not}. Regular and punctual attendance is required under your contract of employment and the Company's staff policies, and it directly affects our ability to serve customers."],
    performance: ['Poor performance or negligence:', ' On {dates}, {what}. This falls below the standard expected of your role as {title}. The impact on the Company or customers was {impact}.'],
    misconduct: ['Misconduct or breach of policy:', ' On {date}, you {act}. This breaches {policy}. The Company treats such conduct seriously because {reason}.'],
    insubordination: ['Insubordination:', ' On {date}, you {how} a lawful and reasonable instruction from {supervisor}, namely {instruction}. Staff are required to follow reasonable instructions from management, and concerns about an instruction should be raised respectfully through the proper channel.'],
  },
  detailsHead: ['Item', 'Detail'],
  detailLabels: ['Date(s) of incident', 'Place', 'Witnesses / records', 'Date matter was raised with you', 'Your explanation (summary)', 'Previous warnings'],
  respond: 'You were given the opportunity to explain your side on {date} at {where}. Having considered your response, the Company found that {finding}. If you disagree with this warning, you may submit a written response within {days} days of receiving this letter, and you may be accompanied by a fellow employee of your choice at any meeting about it.',
  findings: { inadequate: 'your explanation did not adequately address the concern', substantiated: 'the concern is substantiated' },
  requires: 'With immediate effect, the Company requires you to:',
  progress: 'Your progress will be reviewed on {date} by {by}. Support available to you includes {support}.',
  consequence: {
    1: ['First warning:', ' Failure to improve, or a repeat of this or similar conduct, may lead to a second written warning.'],
    2: ['Second warning:', ' Failure to improve, or a repeat of this or similar conduct, may lead to a final written warning.'],
    3: ['Final warning:', ' Failure to improve, or any repeat of this or similar conduct, may lead to further disciplinary action, up to and including termination of employment, in accordance with your contract and applicable law.'],
  },
  duration: 'This warning will remain on your personnel file for {months} months from the date of this letter, after which it will be disregarded if there is no further concern.',
  acknowledgement: 'Please sign the copy of this letter to confirm you have received it. Signing confirms receipt only and does not mean you agree with its contents.',
  closing: 'Yours sincerely,',
  cc: 'cc: Personnel file',
  // Update 59: the day the letter was received is filled in (the day the email went), the signature is drawn (a box for it), and the line "Date:"
  // became "Date acknowledged:", because the day the employee acknowledges a letter may be later than the day they received it
  ack: {
    heading: 'Employee acknowledgement of receipt',
    first: 'I, {name}, acknowledge that I have received this letter on {date}.',
    signLabel: 'Signature:',
    dateLabel: 'Date acknowledged:',
    declines: 'If the employee declines to sign: ',
    witness: 'Delivered in the presence of {blank} on {blank}. Witness signature: {blank}',
  },
}
const NB = '\u00a0'
const noNbsp = (s) => s.replaceAll(NB, ' ')
const underscores = (s) => s.replace(/_+/g, '___')

await ok('the top of the letter: letterhead line, reference, date, confidentiality, how it is delivered, who it is for, greeting, the RE: line', () => {
  const m = compose(2, 'misconduct')
  // Update 56: the company's address, phones and e-mail are the letterhead's now (drawn on every page by letterhead.js), no longer a line of the letter
  assert.ok(!('address' in m) && !('footer' in m), 'the letter itself carries no address line or footer')
  assert.equal(m.ref, fill(TEMPLATE.ref, { year: '2026', no: '007' }))
  assert.equal(m.date, '21 December 2026')
  assert.equal(m.confidential, TEMPLATE.confidential)
  assert.equal(m.delivered, 'Delivered by hand and email')
  assert.deepEqual(m.addressee, ['Timothy Mwakazi', 'Network Technician, Technical Department', 'Employee number: SNS-0003'])
  assert.equal(m.salutation, fill(TEMPLATE.salutation, { first: 'Timothy' }))
  assert.equal(m.subject, fill(TEMPLATE.subject, { LEVEL: 'SECOND', issue: 'LATE REPORTING' }))
})

await ok('the three ways of delivering it are the template\'s "by hand / email"', () => {
  assert.deepEqual(Object.values(DELIVERY), ['Delivered by email', 'Delivered by hand', 'Delivered by hand and email'])
  for (const [key, words] of Object.entries(DELIVERY)) assert.equal(compose(1, 'attendance', {}, { delivery: key }).delivered, words)
})

await ok('the RE: line names Option A, B or C as FIRST, SECOND or FINAL, then the issue in capitals', () => {
  assert.deepEqual(LEVEL_WORD, { 1: 'FIRST', 2: 'SECOND', 3: 'FINAL' })
  assert.deepEqual(OPTION_LETTER, { 1: 'A', 2: 'B', 3: 'C' })
  assert.deepEqual(LEVEL_NAME, { 1: 'First written warning', 2: 'Second written warning', 3: 'Final written warning' })
  for (const level of LEVELS) assert.equal(compose(level, 'attendance', {}, { issue: 'poor time keeping' }).subject, `RE: ${LEVEL_WORD[level]} WRITTEN WARNING \u2013 POOR TIME KEEPING`)
})

await ok('the eight headings are the template\'s, in order, for every letter', () => {
  for (const level of LEVELS) for (const nature of NATURES) {
    const m = compose(level, nature)
    assert.deepEqual(m.sections.map((s) => s.heading), TEMPLATE.headings, `${level} ${nature}`)
  }
})

await ok('1. Purpose: Option A (after a verbal discussion, or after observations), Option B, Option C', () => {
  const verbal = fill(TEMPLATE.purpose[1], { follows: fill(TEMPLATE.follows.verbal, { date: '10 December 2026' }) })
  assert.equal(para(compose(1, 'attendance', {}, { a_basis: 'verbal', a_verbal_date: '2026-12-10' }), 1), verbal)
  const observed = fill(TEMPLATE.purpose[1], { follows: TEMPLATE.follows.observed })
  assert.equal(para(compose(1, 'attendance', {}, { a_basis: 'observed' }), 1), observed)
  assert.equal(para(compose(2, 'attendance'), 1), fill(TEMPLATE.purpose[2], { date: '1 October 2026' }))
  assert.equal(para(compose(3, 'attendance'), 1), fill(TEMPLATE.purpose[3], { dates: '1 October 2026 and 5 November 2026' }))
  assert.ok(!para(compose(1, 'attendance', {}, { a_basis: 'observed', a_verbal_date: '2026-12-10' }), 1).includes('10 December'), 'a date for a discussion that was not held does not appear')
})

await ok('2. Nature of the concern: only the paragraph that applies, with the template\'s sentences around the Director\'s words', () => {
  const lead = (m) => section(m, 2).blocks[0].runs
  const att = lead(compose(1, 'attendance'))
  assert.deepEqual([att[0].text, att[0].bold], [TEMPLATE.concern.attendance[0], true])
  assert.equal(att[1].text, fill(TEMPLATE.concern.attendance[1], { dates: '3 December (arrived 9:40 am) and 7 December 2026 (absent)', not: 'notify your supervisor in advance or provide a satisfactory reason' }))
  const perf = lead(compose(1, 'performance'))
  assert.equal(perf[0].text, TEMPLATE.concern.performance[0])
  assert.equal(perf[1].text, fill(TEMPLATE.concern.performance[1], { dates: '12 and 13 December 2026', what: 'you did not complete the router installation in Diani', title: 'Network Technician', impact: 'a customer was without internet for two days' }))
  const mis = lead(compose(1, 'misconduct'))
  assert.equal(mis[0].text, TEMPLATE.concern.misconduct[0])
  assert.equal(mis[1].text, fill(TEMPLATE.concern.misconduct[1], { date: '5 December 2026', act: 'collected KSh 3,500 from a customer and kept it for three days', policy: 'the Company cash-handling policy', reason: 'it concerns the security of company money' }))
  const ins = lead(compose(1, 'insubordination'))
  assert.equal(ins[0].text, TEMPLATE.concern.insubordination[0])
  assert.equal(ins[1].text, fill(TEMPLATE.concern.insubordination[1], { date: '5 December 2026', how: 'failed to follow', supervisor: 'Grace Wanjiru', instruction: 'to attend the Friday team meeting' }))
  assert.ok(compose(1, 'insubordination', {}, { ins_how: 'refused' }).sections[1].blocks[0].runs[1].text.startsWith(' On 5 December 2026, you refused a lawful'))
  for (const nature of NATURES) assert.equal(section(compose(1, nature), 2).blocks.length, 1, 'one paragraph, never the other three')
})

await ok('the ticks of "You did not ..." read as one sentence, in the template\'s order, however they were ticked', () => {
  const sentence = (att_not) => compose(1, 'attendance', {}, { att_not }).sections[1].blocks[0].runs[1].text.match(/You did not (.*?)\. Regular/)[1]
  assert.equal(sentence(['notify']), 'notify your supervisor in advance')
  assert.equal(sentence(['reason']), 'provide a satisfactory reason')
  assert.equal(sentence(['documentation']), 'provide supporting documentation')
  assert.equal(sentence(['notify', 'reason']), 'notify your supervisor in advance or provide a satisfactory reason')
  assert.equal(sentence(['notify', 'reason', 'documentation']), 'notify your supervisor in advance, provide a satisfactory reason or provide supporting documentation')
  assert.equal(sentence(['documentation', 'notify']), 'notify your supervisor in advance or provide supporting documentation', 'ticked in another order, printed in the template\'s order')
  assert.deepEqual(Object.keys(ATT_NOT), ['notify', 'reason', 'documentation'])
})

await ok('3. Details: the template\'s table, its six rows in order', () => {
  const t = compose(1, 'attendance').sections[2].blocks[0]
  assert.equal(t.type, 'table')
  assert.deepEqual(t.head, TEMPLATE.detailsHead)
  assert.deepEqual(t.rows.map((r) => r[0]), TEMPLATE.detailLabels)
  assert.deepEqual(t.rows.map((r) => r[1]), [FULL.d_dates, FULL.d_place, FULL.d_witnesses, FULL.d_raised, FULL.d_explanation, FULL.d_previous])
})

await ok('4. Your opportunity to respond: the date, the place, what the Company found, the days to answer in writing', () => {
  const sentence = (over) => para(compose(1, 'attendance', {}, over), 4)
  assert.equal(sentence({}), fill(TEMPLATE.respond, { date: '9 December 2026', where: 'the Ukunda office at 10:00 am', finding: TEMPLATE.findings.inadequate, days: '7' }))
  assert.equal(sentence({ r_finding: 'substantiated', r_days: 14 }), fill(TEMPLATE.respond, { date: '9 December 2026', where: 'the Ukunda office at 10:00 am', finding: TEMPLATE.findings.substantiated, days: '14' }))
  assert.equal(DAYS_RANGE.standard, 7, 'the template says 7 days')
  assert.deepEqual(Object.keys(R_FINDING.constructor === Array ? Object.fromEntries(R_FINDING.map((k) => [k, 1])) : R_FINDING), ['inadequate', 'substantiated'])
})

await ok('5. Expected improvement: the sentence, one bullet for each expectation that was filled in (1 to 3), the review, the support', () => {
  const bullets = (over) => compose(1, 'attendance', {}, over).sections[4].blocks
  const three = bullets({})
  assert.equal(text(three[0].runs), TEMPLATE.requires)
  assert.deepEqual(three[1], { type: 'bullets', items: [FULL.e1, FULL.e2, FULL.e3] })
  assert.equal(text(three[2].runs), fill(TEMPLATE.progress, { date: '20 January 2027', by: 'Grace Wanjiru', support: 'coaching and regular check-ins' }))
  assert.deepEqual(bullets({ e2: '', e3: '' })[1].items, [FULL.e1], 'one expectation is enough')
  assert.deepEqual(bullets({ e3: '' })[1].items, [FULL.e1, FULL.e2])
  const support = (list) => text(bullets({ support: list })[2].runs).match(/includes (.*)\.$/)[1]
  assert.equal(support(['coaching']), 'coaching')
  assert.equal(support(['training']), 'training')
  assert.equal(support(['checkins']), 'regular check-ins')
  assert.equal(support(['coaching', 'training', 'checkins']), 'coaching, training and regular check-ins')
  assert.equal(support(['checkins', 'coaching']), 'coaching and regular check-ins', 'the template\'s order')
  assert.deepEqual(Object.values(SUPPORT), ['coaching', 'training', 'regular check-ins'])
})

await ok('6. Consequences: only the sentence for this level, with its bold lead', () => {
  for (const level of LEVELS) {
    const runs = section(compose(level, 'attendance'), 6).blocks[0].runs
    assert.deepEqual([runs[0].text, runs[0].bold, runs[1].text], [TEMPLATE.consequence[level][0], true, TEMPLATE.consequence[level][1]])
    assert.equal(section(compose(level, 'attendance'), 6).blocks.length, 1)
  }
})

await ok('7. Duration: 6 or 12 months, and only those', () => {
  assert.deepEqual(MONTHS_CHOICES, [6, 12])
  assert.equal(para(compose(1, 'attendance', { months: 6 }), 7), fill(TEMPLATE.duration, { months: '6' }))
  assert.equal(para(compose(3, 'attendance', { months: 12 }), 7), fill(TEMPLATE.duration, { months: '12' }))
})

await ok('8. Acknowledgement, the sign-off, the copy line and the employee\'s acknowledgement of receipt', () => {
  const m = compose(1, 'attendance')
  assert.equal(para(m, 8), TEMPLATE.acknowledgement)
  assert.equal(m.closing, TEMPLATE.closing)
  assert.equal(m.signName, 'Florian Musau')
  assert.equal(m.signTitle, 'Managing Director, Swahili Net Solution')
  assert.equal(m.cc, TEMPLATE.cc)
  assert.equal(m.ack.heading, TEMPLATE.ack.heading)
  assert.equal(noNbsp(text(m.ack.intro)), fill(TEMPLATE.ack.first, { name: 'Timothy Mwakazi', date: '21 December 2026' }), 'the day received is filled in (a letter nobody has emailed yet counts as received on its own day)')
  assert.equal(m.ack.signLabel, TEMPLATE.ack.signLabel)
  assert.equal(m.ack.dateLabel, TEMPLATE.ack.dateLabel)
  assert.equal(m.ack.acknowledged, false)
  assert.equal(m.ack.signature, null, 'nothing is signed yet: the box is empty')
  assert.equal(underscores(noNbsp(m.ack.date)), '___', 'and the date acknowledged is a blank to write on')
  assert.equal(underscores(noNbsp(text(m.ack.decline))), TEMPLATE.ack.declines + fill(TEMPLATE.ack.witness, { blank: '___' }))
  assert.equal(m.ack.decline[0].italic, true)
})

await ok('the person who signs can be changed, and the template\'s Managing Director is what is offered', () => {
  assert.deepEqual(SIGNATORY, { name: 'Florian Musau', title: 'Managing Director, Swahili Net Solution' })
  const m = compose(1, 'attendance', {}, { sign_name: 'Grace Wanjiru', sign_title: 'Operations Manager, Swahili Net Solution' })
  assert.deepEqual([m.signName, m.signTitle], ['Grace Wanjiru', 'Operations Manager, Swahili Net Solution'])
})

await ok('the word in a blank stays with the line it belongs to: the blanks are tied to the word before them', () => {
  const m = compose(1, 'attendance')
  for (const runs of [m.ack.intro, m.ack.decline]) for (const r of runs) assert.ok(!/ _/.test(r.text), `no blank starts a line on its own: ${JSON.stringify(r.text)}`)
  assert.ok(!/ /.test(m.ack.date), 'the date acknowledged is one piece, so a line never ends in the middle of it')
  assert.ok(/ on\u00a0\d+\u00a0[A-Z][a-z]+\u00a0\d{4}\.$/.test(text(m.ack.intro)), 'and so is the date received')
})

await ok('the address block: name, job title with department, employee number only when the person has one', () => {
  assert.deepEqual(compose(1, 'attendance', { memberDepartment: 'sales' }).addressee[1], 'Network Technician, Sales & Marketing Department')
  assert.deepEqual(compose(1, 'attendance', { memberDepartment: 'admin' }).addressee[1], 'Network Technician, Admin Department')
  assert.deepEqual(compose(1, 'attendance', { memberDepartment: '' }).addressee[1], 'Network Technician')
  assert.equal(compose(1, 'attendance', { memberNumber: '' }).addressee.length, 2)
  assert.equal(compose(1, 'attendance', { memberNumber: null }).addressee.length, 2)
})

await ok('the reference is SNS/HR/WL/year/number, three digits, and the file is named after it and the person', () => {
  assert.equal(REF_PREFIX, 'SNS/HR/WL')
  assert.equal(formatRef(2026, 1), 'SNS/HR/WL/2026/001')
  assert.equal(formatRef(2026, 42), 'SNS/HR/WL/2026/042')
  assert.equal(formatRef(2027, 1234), 'SNS/HR/WL/2027/1234')
  assert.equal(formatRef(2026, null), 'SNS/HR/WL/2026/###')
  assert.equal(compose(1, 'attendance').fileName, 'Warning-letter-SNS-HR-WL-2026-007-Timothy-Mwakazi.pdf')
  assert.equal(compose(1, 'attendance', { memberName: 'Wanjiku Ng\u2019ang\u2019a' }).fileName, 'Warning-letter-SNS-HR-WL-2026-007-Wanjiku-Ng-ang-a.pdf')
  assert.equal(compose(1, 'attendance', { memberName: '' }).fileName, 'Warning-letter-SNS-HR-WL-2026-007.pdf')
  assert.ok(!/[\\/:*?"<>|\s]/.test(compose(1, 'attendance', { memberName: 'A/B C:D' }).fileName))
})

await ok('a long name or number is cut the way the database cuts it, and a character the printed letter cannot draw shows as ?', () => {
  const long = 'Wanjiku '.repeat(20).trim()
  assert.equal(compose(1, 'attendance', { memberName: long }).addressee[0], long.slice(0, 80).trim())
  assert.equal(compose(1, 'attendance', { memberNumber: 'SNS-' + '1'.repeat(46) }).addressee[2], 'Employee number: ' + ('SNS-' + '1'.repeat(46)).slice(0, 30))
  assert.equal(compose(1, 'attendance', { memberName: 'Li \u4e2d Wei' }).addressee[0], 'Li ? Wei')
})

await ok('the dates read as in the template: 21 December 2026', () => {
  assert.equal(longDate('2026-12-21'), '21 December 2026')
  assert.equal(longDate('2027-01-05'), '5 January 2027')
  assert.equal(longDate('2028-02-29'), '29 February 2028')
  for (const bad of ['', null, undefined, '2026-02-30', '21/12/2026', 'soon', '2026-13-01']) assert.equal(longDate(bad), '')
})

// ======================================================================================================================
// 2. the preview with curly braces
// ======================================================================================================================
await ok('the preview: a part that is not filled in yet shows as {what goes here}; the reference as ###; nothing shows a bare gap', () => {
  const draft = { level: 1, nature: 'misconduct', months: 6, letterDate: TODAY, refYear: 2026, refNo: null, memberName: 'Timothy Mwakazi', memberDepartment: 'technical', memberNumber: '', content: normalizeContent(1, 'misconduct', {}) }
  const m = composeLetter(draft, { blanks: true })
  assert.equal(m.ref, 'SNS/HR/WL/2026/###')
  const everything = JSON.stringify(m)
  for (const label of ['{Job title}', '{First name}', '{THE ISSUE IN THE HEADING}', '{What the person did}', '{The policy or rule}', '{Why the Company treats it seriously}', '{The first expectation}', '{Date(s) of incident}', '{Place}', '{support}', '{Who reviews}']) {
    assert.ok(everything.includes(label), `the preview shows ${label}`)
  }
  assert.ok(m.sections[1].blocks[0].runs[1].text.includes('{What the person did}'))
  const natureless = composeLetter({ ...draft, nature: '', content: {} }, { blanks: true })
  assert.equal(text(natureless.sections[1].blocks[0].runs), '{Nature of the concern}')
  assert.ok(JSON.stringify(natureless).includes('{date}'), 'a date not chosen yet shows {date}')
  const ticks = composeLetter({ ...draft, nature: 'attendance', content: {} }, { blanks: true })
  assert.ok(ticks.sections[1].blocks[0].runs[1].text.includes('{what was not done}'))
  const empty = composeLetter({ level: 3, nature: 'x', months: 12, memberName: '', content: undefined }, { blanks: true })
  assert.ok(empty.ref.endsWith('###') && empty.sections.length === 8, 'even an empty draft previews without breaking')
})

const allStrings = (value, out = []) => {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => allStrings(v, out))
  return out
}
await ok('without blanks mode nothing in curly braces is ever printed on a finished letter', () => {
  for (const level of LEVELS) for (const nature of NATURES) {
    const words = allStrings(compose(level, nature))
    assert.ok(words.length > 40)
    assert.ok(!words.some((w) => /[{}]/.test(w)), `${level} ${nature}`)
  }
})

// ======================================================================================================================
// 3. what the form accepts
// ======================================================================================================================
const ALL = []
for (const level of LEVELS) for (const nature of NATURES) ALL.push([level, nature])
const errorsOf = (level, nature, contentOver, over = {}) => validateLetter(letterOf(level, nature, over, contentOver), TODAY).errors

await ok('every kind of letter, filled in as the form fills it, is accepted, and only the parts that belong to it are kept', () => {
  for (const [level, nature] of ALL) {
    const v = validateLetter(letterOf(level, nature), TODAY)
    assert.ok(v.ok, `${level} ${nature}: ${JSON.stringify(v.errors)}`)
    assert.deepEqual(Object.keys(v.content).sort(), [...requiredFields(level, nature, v.content), ...COMMON_OPTIONAL].sort(), `${level} ${nature}`)
  }
  const first = validateLetter(letterOf(1, 'attendance'), TODAY).content
  assert.ok('a_verbal_date' in first && 'a_basis' in first && !('b_first_date' in first) && !('perf_what' in first))
  assert.ok(!('a_verbal_date' in validateLetter(letterOf(1, 'attendance', {}, { a_basis: 'observed' }), TODAY).content), 'no date for a discussion that did not happen')
})

await ok('the level, the kind and the months are needed, and only the allowed ones', () => {
  assert.deepEqual(Object.keys(validateLetter(letterOf(0), TODAY).errors), ['level'])
  assert.deepEqual(Object.keys(validateLetter(letterOf(4), TODAY).errors), ['level'])
  assert.deepEqual(Object.keys(validateLetter(letterOf(1, ''), TODAY).errors), ['nature'])
  assert.deepEqual(Object.keys(validateLetter(letterOf(1, 'lateness'), TODAY).errors), ['nature'])
  for (const months of [0, 5, 7, 11, 13, 24, null, undefined, '', 'six']) assert.ok(validateLetter(letterOf(1, 'attendance', { months }), TODAY).errors.months, `months ${months}`)
  for (const months of [6, 12, '6', '12']) assert.ok(validateLetter(letterOf(1, 'attendance', { months }), TODAY).ok, `months ${months}`)
})

await ok('a part that is missing, empty or only spaces is refused, for every part every letter needs', () => {
  for (const [level, nature] of ALL) {
    for (const key of requiredFields(level, nature, validateLetter(letterOf(level, nature), TODAY).content)) {
      for (const empty of [undefined, null, '', '   ']) assert.ok(errorsOf(level, nature, { [key]: empty })[key], `${level} ${nature}: ${key} = ${JSON.stringify(empty)}`)
    }
  }
  assert.ok(errorsOf(1, 'attendance', { att_not: [] }).att_not, 'at least one tick')
  assert.ok(errorsOf(1, 'attendance', { support: [] }).support, 'at least one kind of support')
})

await ok('every line has its limit, the same number the database uses, counted in letters (an accented letter counts once, an emoji once)', () => {
  for (const [key, max] of Object.entries(LIMITS)) {
    const level = ['c_earlier_dates'].includes(key) ? 3 : 1
    const nature = key.startsWith('perf_') ? 'performance' : key.startsWith('mis_') ? 'misconduct' : key.startsWith('ins_') ? 'insubordination' : 'attendance'
    assert.ok(!errorsOf(level, nature, { [key]: 'x'.repeat(max) })[key], `${key} at ${max}`)
    assert.ok(errorsOf(level, nature, { [key]: 'x'.repeat(max + 1) })[key], `${key} at ${max + 1}`)
    assert.ok(!errorsOf(level, nature, { [key]: '\u00e9'.repeat(max) })[key], `${key}: ${max} accented letters`)
    assert.ok(errorsOf(level, nature, { [key]: '\u00e9'.repeat(max + 1) })[key], `${key}: ${max + 1} accented letters`)
    assert.ok(/at most/.test(errorsOf(level, nature, { [key]: 'x'.repeat(max + 1) })[key]), 'the message says the limit')
  }
  assert.ok(errorsOf(1, 'attendance', { d_place: '\u{1F600}' }).d_place, 'an emoji cannot be printed')
})

await ok('extra spaces and line breaks are tidied away before saving (the person is not blocked by them), and a pasted line break becomes a space', () => {
  const v = validateLetter(letterOf(1, 'attendance', {}, { d_place: '  Ukunda   office \n and\tshop  ', e1: 'Arrive\r\nearly' }), TODAY)
  assert.ok(v.ok)
  assert.equal(v.content.d_place, 'Ukunda office and shop')
  assert.equal(v.content.e1, 'Arrive early')
  assert.equal(tidy(' a \n b '), 'a b')
})

await ok('the printed letter can draw the printable ASCII, Latin-1 and the Windows-1252 extras (curly quotes, dashes, the euro sign) and nothing else', () => {
  for (const cp of [0x41, 0x7e, 0xa0, 0xe9, 0xff, 0x20ac, 0x2019, 0x201c, 0x2013, 0x2014, 0x2026, 0x2122, 0x2022]) assert.ok(isPrintable(cp), cp.toString(16))
  for (const cp of [0x00, 0x07, 0x1f, 0x7f, 0x80, 0x81, 0x9f, 0x100, 0x101, 0x2028, 0x4e2d, 0x1f600, 0xfeff, 0x200b]) assert.ok(!isPrintable(cp), cp.toString(16))
  assert.equal(EXTRA_PRINTABLE.length, 27, 'the 27 characters Windows-1252 has above 0x7F that are not Latin-1')
  assert.ok(errorsOf(1, 'attendance', { d_place: 'Diani \u0101' }).d_place)
  assert.ok(errorsOf(1, 'attendance', { d_place: 'Diani \u4e2d' }).d_place)
  assert.ok(!errorsOf(1, 'attendance', { d_place: 'Diani \u2013 \u201cbeach\u201d \u20ac5' }).d_place)
})

await ok('dates: the dates of what happened cannot be in the future or before 2000, the review date is between today and two years ahead', () => {
  for (const key of ['r_date', 'mis_date']) {
    const nature = key === 'mis_date' ? 'misconduct' : 'attendance'
    assert.ok(!errorsOf(1, nature, { [key]: TODAY })[key], 'today is fine')
    assert.ok(errorsOf(1, nature, { [key]: addDays(TODAY, 1) })[key], 'tomorrow is not')
    assert.ok(errorsOf(1, nature, { [key]: '1999-12-31' })[key])
    assert.ok(!errorsOf(1, nature, { [key]: '2000-01-01' })[key])
    for (const bad of ['2026-02-30', 'soon', '21/12/2026', 20261221, '2026-12-21T10:00']) assert.ok(errorsOf(1, nature, { [key]: bad })[key], String(bad))
  }
  assert.ok(errorsOf(2, 'attendance', { b_first_date: addDays(TODAY, 1) }).b_first_date)
  assert.ok(errorsOf(1, 'attendance', { a_basis: 'verbal', a_verbal_date: addDays(TODAY, 1) }).a_verbal_date)
  assert.ok(errorsOf(1, 'insubordination', { ins_date: addDays(TODAY, 1) }).ins_date)
  assert.ok(!errorsOf(1, 'attendance', { review_date: TODAY }).review_date)
  assert.ok(errorsOf(1, 'attendance', { review_date: addDays(TODAY, -1) }).review_date)
  assert.ok(!errorsOf(1, 'attendance', { review_date: addMonthsClamped(TODAY, 24) }).review_date)
  assert.ok(errorsOf(1, 'attendance', { review_date: addDays(addMonthsClamped(TODAY, 24), 1) }).review_date)
})

await ok('the choices: how it is delivered, what the first warning follows, what was found, how the instruction was handled, days to respond', () => {
  assert.deepEqual(Object.keys(DELIVERY), ['email', 'hand', 'hand_email'])
  assert.deepEqual(A_BASIS, ['verbal', 'observed'])
  assert.deepEqual(Object.keys(INS_HOW), ['refused', 'failed'])
  for (const bad of ['bogus', 'EMAIL', '', 5, true]) assert.ok(errorsOf(1, 'attendance', { delivery: bad }).delivery, `delivery ${bad}`)
  for (const bad of ['bogus', 'Inadequate', 7]) assert.ok(errorsOf(1, 'attendance', { r_finding: bad }).r_finding, `finding ${bad}`)
  for (const bad of ['bogus', '', 3]) assert.ok(errorsOf(1, 'insubordination', { ins_how: bad }).ins_how, `how ${bad}`)
  for (const bad of ['bogus', '', 5]) assert.ok(errorsOf(1, 'attendance', { a_basis: bad }).a_basis, `basis ${bad}`)
  for (const good of [1, 7, 30, '7', ' 14 ']) assert.ok(!errorsOf(1, 'attendance', { r_days: good }).r_days, `days ${good}`)
  for (const bad of [0, 31, -1, 7.5, 'seven', true, 100]) assert.ok(errorsOf(1, 'attendance', { r_days: bad }).r_days, `days ${bad}`)
  assert.deepEqual(DAYS_RANGE, { min: 1, max: 30, standard: 7 })
  for (const bad of [['bogus'], 'notify']) assert.ok(errorsOf(1, 'attendance', { att_not: bad }).att_not)
  assert.ok(errorsOf(1, 'attendance', { support: ['bogus'] }).support)
})

await ok('the second and third expectations are optional, but the third needs the second', () => {
  assert.ok(validateLetter(letterOf(1, 'attendance', {}, { e2: '', e3: '' }), TODAY).ok)
  assert.ok(validateLetter(letterOf(1, 'attendance', {}, { e3: '' }), TODAY).ok)
  assert.ok(errorsOf(1, 'attendance', { e2: '', e3: 'A third one' }).e3)
  assert.ok(!('e2' in validateLetter(letterOf(1, 'attendance', {}, { e2: '', e3: '' }), TODAY).content), 'an empty optional line is not kept')
})

await ok('a part that does not belong to the kind of letter is dropped, not saved', () => {
  const kept = validateLetter(letterOf(2, 'performance', {}, { surprise: 'x', a_basis: 'verbal', att_dates: 'x', c_earlier_dates: 'x' }), TODAY).content
  for (const gone of ['surprise', 'a_basis', 'att_dates', 'c_earlier_dates']) assert.ok(!(gone in kept), gone)
  assert.ok('b_first_date' in kept && 'perf_what' in kept)
})

await ok('field names in the messages are the words on the form', () => {
  assert.equal(fieldName('d_place'), 'Place')
  assert.equal(fieldName('e1'), 'The first expectation')
  assert.equal(fieldName('nothing_like_this'), 'nothing_like_this')
  for (const key of [...COMMON_REQUIRED, ...COMMON_OPTIONAL, ...Object.keys(LIMITS)]) assert.notEqual(fieldName(key), key, `${key} has a name`)
})

await ok('the words shown for each refusal by the database are plain: field keys are swapped for the form\'s words, unknown errors give the fallback', () => {
  assert.equal(letterErrorMessage(null), '')
  assert.equal(letterErrorMessage({ code: 'PGRST205', message: 'Could not find the table public.warning_letters in the schema cache' }), LETTER_NEEDS_UPDATE)
  assert.equal(letterErrorMessage({ code: '42P01', message: 'relation "warning_letters" does not exist' }), LETTER_NEEDS_UPDATE)
  assert.equal(letterErrorMessage({ code: '42501', message: 'new row violates row-level security policy for table "warning_letters"' }), 'Only the Director can issue a warning letter.')
  assert.equal(letterErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "warning_letters_ref_unique"' }), 'Another letter was issued at the same moment. Please try again.')
  assert.equal(letterErrorMessage({ message: 'Only the Director can issue a warning letter.' }), 'Only the Director can issue a warning letter.')
  assert.equal(letterErrorMessage({ message: 'You cannot issue a warning letter to yourself.' }), 'You cannot issue a warning letter to yourself.')
  assert.equal(letterErrorMessage({ message: 'This person already has a first warning letter in force.' }), 'This person already has a first warning letter in force.')
  assert.equal(letterErrorMessage({ message: 'The part d_place of the letter is too long (90 letters at most).' }), 'The part Place of the letter is too long (90 letters at most).')
  assert.equal(letterErrorMessage({ message: 'The warning letter is incomplete: e1 is missing.' }), 'The warning letter is incomplete: The first expectation is missing.')
  assert.equal(letterErrorMessage({ message: 'something unexpected in the network' }), 'The letter could not be saved. Please try again.')
  assert.equal(letterErrorMessage({ message: 'x' }, 'Custom fallback'), 'Custom fallback')
})

// ======================================================================================================================
// 4. a member's standing
// ======================================================================================================================
const row = (over = {}) => ({ id: 1, memberId: 'tim', level: 1, letterDate: '2026-12-01', validUntil: '2027-05-31', withdrawnAt: null, viewedAt: null, issuedAt: '2026-12-01T08:00:00Z', ...over })

await ok('the colours and words: no letter = green, 1st = yellow, 2nd = yellow, 3rd = red and it is dismissal', () => {
  assert.deepEqual(Object.values(STATUS).map((s) => [s.level, s.tone, s.label]), [[0, 'green', 'Good standing'], [1, 'yellow', '1st warning letter'], [2, 'yellow', '2nd warning letter'], [3, 'red', '3rd warning letter \u2013 Dismissal']])
  assert.deepEqual(Object.values(LEVEL_SHORT), ['1st warning letter', '2nd warning letter', '3rd warning letter'])
  assert.equal(standingFor([], 'tim', TODAY).tone, 'green')
  assert.equal(standingFor([row()], 'tim', TODAY).tone, 'yellow')
  assert.equal(standingFor([row({ level: 2 })], 'tim', TODAY).label, '2nd warning letter')
  assert.deepEqual([standingFor([row({ level: 3 })], 'tim', TODAY).tone, standingFor([row({ level: 3 })], 'tim', TODAY).label], ['red', '3rd warning letter \u2013 Dismissal'])
})

await ok('the standing is the highest warning in force: not withdrawn, not past its months, and it belongs to that person', () => {
  assert.equal(warningLevel([], 'tim', TODAY), 0)
  assert.equal(warningLevel(null, 'tim', TODAY), 0)
  assert.equal(warningLevel([row()], 'tim', TODAY), 1)
  assert.equal(warningLevel([row(), row({ id: 2, level: 2 })], 'tim', TODAY), 2)
  assert.equal(warningLevel([row({ level: 3 }), row({ id: 2, level: 2 })], 'tim', TODAY), 3, 'the highest, whatever the order')
  assert.equal(warningLevel([row({ memberId: 'sam', level: 3 })], 'tim', TODAY), 0, 'someone else\'s letter does not count')
  assert.equal(warningLevel([row({ withdrawnAt: '2026-12-10T10:00:00Z' })], 'tim', TODAY), 0, 'a withdrawn letter does not count')
  assert.equal(warningLevel([row({ level: 3, withdrawnAt: '2026-12-10T10:00:00Z' }), row({ id: 2, level: 2 })], 'tim', TODAY), 2, 'withdrawing the 3rd leaves the 2nd')
})

await ok('a warning counts through its last day and not after: 21 December + 6 months counts through 20 June', () => {
  const r = row({ letterDate: '2026-12-21', validUntil: '2027-06-20' })
  assert.equal(warningLevel([r], 'tim', '2027-06-20'), 1, 'the last day still counts')
  assert.equal(warningLevel([r], 'tim', '2027-06-21'), 0, 'the next day it does not')
  assert.equal(warningLevel([r], 'tim', '2026-12-21'), 1)
  assert.equal(validUntil('2026-12-21', 6), '2027-06-20')
  assert.equal(validUntil('2026-12-21', 12), '2027-12-20')
  assert.equal(validUntil('2026-08-31', 6), '2027-02-27', '31 August + 6 months is 28 February; the last day is 27 February')
  assert.equal(validUntil('2028-02-29', 12), '2029-02-27')
  assert.equal(validUntil('2026-01-31', 6), '2026-07-30')
  assert.equal(addMonthsClamped('2026-12-31', 12), '2027-12-31')
  assert.equal(validUntil('soon', 6), null)
})

await ok('after the months are over a person is back to green; an older, higher warning that expired no longer counts', () => {
  const rows = [row({ level: 2, letterDate: '2026-01-01', validUntil: '2026-06-30' }), row({ id: 2, level: 1, letterDate: '2026-07-05', validUntil: '2027-01-04' })]
  assert.equal(warningLevel(rows, 'tim', '2026-06-30'), 2)
  assert.equal(warningLevel(rows, 'tim', '2026-07-05'), 1, 'the 2nd warning is over; the later 1st warning is the one in force')
  assert.equal(warningLevel(rows, 'tim', '2026-12-21'), 1, 'only the later first warning is in force')
  assert.equal(warningLevel(rows, 'tim', '2027-01-04'), 1)
  assert.equal(warningLevel(rows, 'tim', '2027-01-05'), 0)
})

await ok('the next warning is the one above what is in force; after the 3rd there is none', () => {
  assert.equal(nextLevel([], 'tim', TODAY), 1)
  assert.equal(nextLevel([row()], 'tim', TODAY), 2)
  assert.equal(nextLevel([row({ level: 2 })], 'tim', TODAY), 3)
  assert.equal(nextLevel([row({ level: 3 })], 'tim', TODAY), null)
  assert.equal(nextLevel([row({ level: 3, withdrawnAt: '2026-12-10T00:00:00Z' })], 'tim', TODAY), 1, 'a withdrawn final warning is not in force')
})

await ok('a person\'s letters, newest first; the ones not opened yet are the notification', () => {
  const rows = [row({ id: 1, issuedAt: '2026-10-01T08:00:00Z', viewedAt: '2026-10-02T08:00:00Z' }), row({ id: 2, level: 2, issuedAt: '2026-12-01T08:00:00Z' }), row({ id: 3, memberId: 'sam' }), row({ id: 4, level: 3, issuedAt: '2026-12-01T08:00:00Z' })]
  assert.deepEqual(lettersOf(rows, 'tim').map((r) => r.id), [4, 2, 1])
  assert.deepEqual(unopenedLetters(rows, 'tim').map((r) => r.id), [4, 2])
  assert.deepEqual(unopenedLetters(rows, 'sam').map((r) => r.id), [3])
  assert.deepEqual(unopenedLetters([], 'tim'), [])
  assert.deepEqual(unopenedLetters(null, 'tim'), [])
})

await ok('the form starts with what is known: the first name, the job title, "None" before the first warning, the earlier dates after it, the standard 7 days, a review in 30 days, the template\'s signatory', () => {
  const member = { id: 'tim', fullName: 'Timothy Mwakazi', title: 'Network Technician', department: 'technical', employeeNumber: 'SNS-0003' }
  const first = startingDraft({ member, letters: [], today: TODAY })
  assert.equal(first.level, 1)
  assert.equal(first.months, 6)
  assert.equal(first.nature, '', 'the Director chooses the kind of concern')
  assert.deepEqual([first.content.first_name, first.content.job_title, first.content.d_previous, first.content.r_days, first.content.review_date, first.content.sign_name, first.content.delivery], ['Timothy', 'Network Technician', 'None', 7, '2027-01-20', 'Florian Musau', 'email'])
  const after = startingDraft({ member, letters: [row({ id: 1, letterDate: '2026-10-01', validUntil: '2027-03-31' })], today: TODAY })
  assert.equal(after.level, 2)
  assert.equal(after.months, 12)
  assert.equal(after.content.d_previous, '1 October 2026')
  assert.equal(after.content.b_first_date, '2026-10-01')
  const third = startingDraft({ member, letters: [row({ id: 1, letterDate: '2026-10-01' }), row({ id: 2, level: 2, letterDate: '2026-11-05', validUntil: '2027-05-04' })], today: TODAY })
  assert.equal(third.level, 3)
  assert.equal(third.content.c_earlier_dates, '1 October 2026 and 5 November 2026')
  assert.equal(startingDraft({ member, letters: [], today: TODAY, level: 2 }).level, 2, 'the Director can choose another option')
  assert.equal(startingDraft({ member: { id: 'x', fullName: '  ', title: '' }, letters: [], today: TODAY }).content.first_name, '')
  assert.equal(firstNameOf('  Timothy   Mwakazi '), 'Timothy')
  assert.equal(joinWith(['a', 'b', 'c']), 'a, b and c')
  assert.equal(joinWith(['a', 'b'], 'or'), 'a or b')
  assert.equal(joinWith([]), '')
})

// ---- the job title (Update 56): chosen from a list, with Other and a box to type the title ------------------------------------------------------------------
await ok('the job title is chosen from a list: the four titles of the company, then Other, which brings a box to type the title in', () => {
  assert.deepEqual(JOB_TITLES, ['ICT Support & Network Officer', 'Office Administrator / Secretary', 'Fiber Technician', 'Sales & Marketing Representative'])
  assert.equal(JOB_TITLE_OTHER, 'Other')
  assert.equal(listedJobTitle('Fiber Technician'), 'Fiber Technician')
  assert.equal(listedJobTitle('  fiber   technician '), 'Fiber Technician', 'a listed title is found whatever its capitals and spaces, and comes back written the list\'s way')
  assert.equal(listedJobTitle('Network Technician'), '', 'a title that is not on the list is not a listed one')
  assert.equal(listedJobTitle(''), '')
  assert.equal(jobTitleChoice('Sales & Marketing Representative'), 'Sales & Marketing Representative')
  assert.equal(jobTitleChoice('Network Technician'), 'Other', 'a title that is not listed is shown under Other, with its words in the box')
  assert.equal(jobTitleChoice(''), '', 'nothing chosen yet')
  assert.equal(jobTitleChoice('   '), '')
  assert.equal(jobTitleChoice(null), '')
})

await ok('"Other" is a choice and not a title: the word itself is refused with a plain message, every listed title and any typed title is accepted', () => {
  for (const word of ['Other', 'other', ' OTHER ']) {
    const errors = errorsOf(1, 'attendance', { job_title: word })
    assert.ok(errors.job_title && /Type the job title itself/.test(errors.job_title), `"${word}": ${errors.job_title}`)
  }
  for (const title of [...JOB_TITLES, 'Site Surveyor', 'Other duties officer']) assert.ok(!('job_title' in errorsOf(1, 'attendance', { job_title: title })), title)
  assert.ok(errorsOf(1, 'attendance', { job_title: '' }).job_title, 'a letter still needs a job title')
})

await ok('the form starts on the title of the profile: written the list\'s way when it is on the list, as it is otherwise (shown under Other)', () => {
  const titleFor = (title) => startingDraft({ member: { id: 'x', fullName: 'Amina Said', title, department: 'technical' }, letters: [], today: TODAY }).content.job_title
  assert.equal(titleFor('fiber technician'), 'Fiber Technician')
  assert.equal(titleFor('ICT Support & Network Officer'), 'ICT Support & Network Officer')
  assert.equal(titleFor('Network Technician'), 'Network Technician')
  assert.equal(titleFor(''), '')
})

await ok('the form: a drop-down of the shared list of job titles (the four to start with) and Other, and the box for the title appears for Other; the letter gets one job title either way', () => {
  const form = read('src/components/WarningLetterForm.jsx')
  assert.ok(/<select[\s\S]{0,400}?data-wl-job-title="true"/.test(form), 'a drop-down')
  assert.ok(/const \{ titles \} = useJobTitles\(\)/.test(form), 'the list is the shared one (Update 57)')
  assert.ok(/titles\.map\(\(t\) => <option key=\{t\} value=\{t\}>\{t\}<\/option>\)/.test(form), 'one option for each listed title, in the list\'s order')
  assert.ok(/<option value=\{JOB_TITLE_OTHER\}>Other \(type the job title\)<\/option>/.test(form), 'then Other')
  assert.ok(/data-wl-job-title-other="true"/.test(form), 'the box for the title')
  assert.ok(/set\('job_title', choice === '' \? '' : choice === JOB_TITLE_OTHER \? otherTitle\.current : choice\)/.test(form), 'the letter gets the chosen title, or the typed one for Other')
  assert.equal(JOB_TITLES.length + 1, 5, 'five choices in all')
})

// ======================================================================================================================
// 5. the pages: the new letterhead, as many A4 pages as the words need, text from 12 down to 10 points
// ======================================================================================================================
const worst = (fillWith, level, nature) => {
  const content = {}
  for (const [key, max] of Object.entries(LIMITS)) content[key] = fillWith(max)
  return checked(letterOf(level, nature, {}, content))
}
const furnitureOf = (lay, page) => new Set(furniture(page.number, lay.pageCount).map((i) => JSON.stringify(i)))
// what the letter itself puts on a page: everything drawn that is not the letterhead (the pictures, the rules and the contact details of every page)
const wordsOf = (lay, page) => { const head = furnitureOf(lay, page); return page.items.filter((i) => !head.has(JSON.stringify(i))) }
const texts = (items) => items.filter((i) => i.kind === 'text')
const fitLetter = (letter) => fitDocument(composeLetter(letter), { maxPages: WARNING_LETTER_MAX_PAGES })      // Update 57: a warning letter is at most two pages
const ordinary = (max) => ('Network ').repeat(Math.ceil(max / 8)).slice(0, max).trim()

await ok('every kind of letter, filled in normally, is set at the largest text (12 points) on the fewest pages the words can take, and never on more than two', () => {
  let longest = 0
  for (const [level, nature] of ALL) {
    const model = composeLetter(checked(letterOf(level, nature)))
    const lay = fitDocument(model, { maxPages: WARNING_LETTER_MAX_PAGES })
    assert.ok(lay.fits, `${level} ${nature}`)
    assert.ok(lay.size >= SMALLEST && lay.size <= BIGGEST, `${level} ${nature}: ${lay.size} pt`)
    assert.equal(lay.pageCount, lay.fewest, `${level} ${nature}: no more pages than the smallest text would need`)
    assert.equal(lay.fewest, layoutDocument(model, SMALLEST).pageCount)
    // as big as it can be: a quarter of a point bigger would cost a page
    if (lay.size < BIGGEST) assert.ok(layoutDocument(model, lay.size + 0.25).pageCount > lay.fewest, `${level} ${nature}: ${lay.size} pt is the biggest that does not cost a page`)
    else assert.equal(lay.shrunk, false)
    assert.equal(lay.pages.length, lay.pageCount)
    longest = Math.max(longest, lay.pageCount)
  }
  assert.ok(longest >= 2, 'a full warning letter takes more than one page, and that is allowed')
  assert.ok(longest <= WARNING_LETTER_MAX_PAGES, 'but never more than the two pages a warning letter may have (Update 57)')
  assert.equal(WARNING_LETTER_MAX_PAGES, 2)
  assert.equal(MAX_PAGES, 6, 'the other papers (Communications) keep their six')
})

await ok('every word of a letter is one size, from 12 points down to 10 and never outside; nothing is past the side margins or out of the part of the page between the header and the footer', () => {
  const fills = {
    'words of W': (max) => ('WWWWWWWW '.repeat(Math.ceil(max / 9))).slice(0, max).trim(),
    'one long word of W': (max) => 'W'.repeat(max),
    'one long word of @': (max) => '@'.repeat(max),
    'ordinary words': ordinary,
    'euro signs': (max) => '\u20ac'.repeat(max),
  }
  for (const [name, fillWith] of Object.entries(fills)) for (const [level, nature] of ALL) {
    const lay = fitLetter(worst(fillWith, level, nature))
    const label = `${name} ${level} ${nature}`
    assert.equal(lay.fits, lay.fewest <= WARNING_LETTER_MAX_PAGES, `${label}: fits exactly when it needs no more than ${WARNING_LETTER_MAX_PAGES} pages at the smallest text`)
    assert.ok(lay.size >= SMALLEST && lay.size <= BIGGEST, `${label}: ${lay.size} pt`)
    for (const page of lay.pages) {
      const frame = page.number === 1 ? FRAME.first : FRAME.next
      for (const it of wordsOf(lay, page)) {
        if (it.kind === 'text') {
          assert.ok(Math.abs(it.size - lay.size) < 0.01, `${label}: "${it.text.slice(0, 24)}" is ${it.size} pt and the letter is ${lay.size} pt`)
          assert.ok(it.x >= MARGIN.left - 0.01 && it.x + it.w <= PAGE.w - MARGIN.right + 0.01, `${label}: "${it.text.slice(0, 24)}" is inside the side margins`)
          assert.ok(it.y >= PAGE.h - frame.bottom - 0.01 && it.y <= PAGE.h - frame.top + 0.01, `${label}: "${it.text.slice(0, 24)}" is between the header and the footer`)
        } else if (it.kind === 'line') {
          for (const y of [it.y1, it.y2]) assert.ok(y >= PAGE.h - frame.bottom - 0.02 && y <= PAGE.h - frame.top + 0.02, `${label}: a rule is between the header and the footer`)
          for (const x of [it.x1, it.x2]) assert.ok(x >= MARGIN.left - 0.01 && x <= PAGE.w - MARGIN.right + 0.01, `${label}: a rule is inside the side margins`)
        }
      }
    }
  }
})

await ok('the text is as big as it can be: a short letter is 12 points, a very long one is smaller only when that saves a page, and a size can be asked for', () => {
  const short = fitLetter(checked(letterOf(1, 'attendance', {}, { e2: '', e3: '', d_explanation: 'None given.', d_witnesses: 'Register', d_place: 'Office' })))
  assert.equal(short.size, BIGGEST)
  assert.equal(short.shrunk, false)
  const long = fitLetter(worst(ordinary, 3, 'performance'))
  assert.ok(long.size < BIGGEST && long.size >= SMALLEST, `${long.size} pt`)
  assert.equal(long.shrunk, true)
  assert.ok(long.size < short.size)
  assert.equal(layoutDocument(composeLetter(checked(letterOf(1, 'attendance'))), 11).size, 11)
  assert.equal(describeLayout({ pageCount: 1, size: 12 }), '1 page, text 12 pt')
  assert.equal(describeLayout({ pageCount: 3, size: 10.75 }), '3 pages, text 10.75 pt')
  assert.deepEqual([BIGGEST, SMALLEST], [12, 10], 'never above 12 points, never below 10')
})

// a paper of lines, as long as asked: for the limits of the page count (a real letter is far shorter than the limit)
const paperOf = (count) => ({ ref: 'SNS/TEST/2026/001', date: '22 December 2026', title: 'A LONG PAPER', signName: 'Florian Musau', signTitle: 'Managing Director, Swahili Net Solution', fileName: 'long.pdf',
  sections: [{ heading: '', blocks: [{ type: 'lines', lines: Array.from({ length: count }, (_, i) => `Line ${i + 1} of a paper that goes on and on about the work of the company`) }] }] })

await ok('a paper that would need more than the most pages even at the smallest text (10 points) is refused; one that just fits is accepted', () => {
  let lastFit = 0
  for (let n = 50; n < 900; n += 1) {
    const pages = layoutDocument(paperOf(n), SMALLEST).pageCount
    if (pages <= MAX_PAGES) lastFit = n; else break
  }
  assert.ok(lastFit > 100 && lastFit < 800, `${lastFit} lines are the most that go on ${MAX_PAGES} pages`)
  const inside = fitDocument(paperOf(lastFit))
  assert.equal(inside.fits, true)
  assert.equal(inside.pageCount, MAX_PAGES)
  assert.ok(inside.size <= BIGGEST && inside.size >= SMALLEST)
  const outside = fitDocument(paperOf(lastFit + 1))
  assert.equal(outside.fits, false, 'one line more and it is refused')
  assert.equal(outside.fewest, layoutDocument(paperOf(lastFit + 1), SMALLEST).pageCount, 'it is judged by the pages it needs at the smallest text')
  assert.ok(outside.fewest > MAX_PAGES)
  assert.equal(outside.pageCount, outside.fewest, 'and it is shown on the fewest pages')
})

await ok('a warning letter is two pages at the most (Update 57): one that would need three even at the smallest text is refused, one that just fits is accepted, and the other papers keep their six', () => {
  const twoPages = (model) => layoutDocument(model, SMALLEST, WARNING_LETTER_MAX_PAGES)
  let lastFit = 0
  for (let n = 10; n < 400; n += 1) { if (twoPages(paperOf(n)).fits) lastFit = n; else break }
  assert.ok(lastFit > 40 && lastFit < 200, `${lastFit} lines are the most that go on two pages`)
  const inside = fitDocument(paperOf(lastFit), { maxPages: WARNING_LETTER_MAX_PAGES })
  assert.equal(inside.fits, true)
  assert.equal(inside.pageCount, 2)
  assert.equal(inside.maxPages, 2)
  assert.ok(inside.size >= SMALLEST && inside.size <= BIGGEST)
  const outside = fitDocument(paperOf(lastFit + 1), { maxPages: WARNING_LETTER_MAX_PAGES })
  assert.equal(outside.fits, false, 'one line more and it is refused')
  assert.equal(outside.fewest, 3, 'it is judged by the pages it needs at the smallest text')
  assert.equal(outside.pageCount, 3, 'and it is shown on the fewest pages')
  // the same paper as a Communication (six pages) is accepted
  const asCommunication = fitDocument(paperOf(lastFit + 1))
  assert.equal(asCommunication.fits, true, 'the other papers keep their six pages')
  assert.equal(asCommunication.maxPages, MAX_PAGES)
  assert.equal(asCommunication.pageCount, 3)
  // the letter and the Communication are prepared with their own limits
  const file = read('src/lib/letterFile.js')
  assert.ok(/export function prepareLetter\(letter, options\) \{\s*return prepareDocument\(composeLetter\(letter, options\), \{ maxPages: WARNING_LETTER_MAX_PAGES \}\)/.test(file), 'a letter is prepared for two pages')
  assert.ok(/export function prepareCommunication\(comm, options\) \{\s*return prepareDocument\(composeCommunication\(comm, options\)\)/.test(file), 'a Communication is prepared for the usual six')
  // a real letter: filled to the brim, it is refused when it needs three pages at 10 points, and a normal one is accepted
  let refused = 0, accepted = 0
  for (const [level, nature] of ALL) {
    const brim = checked(letterOf(level, nature, {}, Object.fromEntries(Object.entries(LIMITS).map(([k, max]) => [k, ordinary(max)]))))
    const lay = prepareLetter(brim).layout
    assert.equal(lay.fits, layoutDocument(composeLetter(brim), SMALLEST).pageCount <= WARNING_LETTER_MAX_PAGES, `${level} ${nature}`)
    if (lay.fits) accepted += 1; else refused += 1
    assert.equal(prepareLetter(checked(letterOf(level, nature))).layout.fits, true, `${level} ${nature}: an ordinary letter is accepted`)
  }
  assert.ok(accepted + refused === ALL.length)
  // the form says it in its words, from the same number
  const form = read('src/components/WarningLetterForm.jsx')
  assert.ok(form.includes('the most is ${WARNING_LETTER_MAX_PAGES}. Shorten the longest entries.'), 'the message when Send is pressed')
  assert.ok(form.includes('the most is {WARNING_LETTER_MAX_PAGES}. Shorten the longest entries.'), 'the note beside the preview')
  assert.ok(!/the most is 6|MAX_PAGES\b(?!_)/.test(form.replace(/WARNING_LETTER_MAX_PAGES/g, '')), 'the form never uses the six-page limit')
  // nothing refuses a letter that was issued before this update on its page count: the PDF of an old, longer letter is still made
  const old = checked(letterOf(3, 'performance', {}, Object.fromEntries(Object.entries(LIMITS).map(([k, max]) => [k, ordinary(max)]))))
  const built = buildLetterFile(old)
  assert.ok(built.bytes.length > 1000 && built.pageCount >= 1, 'the file is built whatever its page count')
})

await ok('the page has the new letterhead: the logo, the contact details and two rules on the first page, the name and "Page 2 of 3" on the next, and the faint logo behind every page, drawn first', () => {
  const first = furniture(1, 3), next = furniture(2, 3)
  for (const items of [first, next]) {
    assert.equal(items[0].kind, 'image')
    assert.equal(items[0].id, 'watermark', 'the faint logo is drawn before anything else, so the words are above it')
    const wm = items[0]
    assert.ok(Math.abs(wm.x + wm.w / 2 - PAGE.w / 2) < 0.5 && Math.abs(wm.y + wm.h / 2 - PAGE.h / 2) < 0.5, 'in the middle of the page')
    assert.ok(Math.abs(wm.w / wm.h - 420 / 171) < 0.01, 'the picture keeps its shape')
  }
  const ids = (items) => items.filter((i) => i.kind === 'image').map((i) => i.id)
  assert.deepEqual(ids(first), ['watermark', 'logo', 'globe'])
  assert.deepEqual(ids(next), ['watermark', 'globe', 'globe'], 'the small globe in the header and the one beside the tagline in the footer')
  const said = (items) => texts(items).map((t) => t.text)
  for (const word of ['Location:', COMPANY.location, 'Email:', COMPANY.email, 'Contact:', COMPANY.phones[0], COMPANY.phones[1], 'Website:', COMPANY.website, COMPANY.tagline.blue + ' ', COMPANY.tagline.orange]) assert.ok(said(first).includes(word), `the first page says "${word}"`)
  assert.ok(!said(first).some((t) => /^Page \d/.test(t)), 'the first page carries no page number')
  for (const word of ['SWAHILI NET ', 'SOLUTION', 'Page 2 of 3', COMPANY.footerLine]) assert.ok(said(next).includes(word), `the next pages say "${word}"`)
  assert.ok(!said(next).includes('Location:'), 'the contact details are on the first page only')
  assert.equal(furniture(3, 3).filter((i) => i.kind === 'text').some((t) => t.text === 'Page 3 of 3'), true)
  const rules = (items) => items.filter((i) => i.kind === 'line' && Math.abs(i.y1 - i.y2) < 1e-9)
  assert.ok(rules(first).length >= 5 && rules(next).length >= 4, 'the blue and orange rules')
  for (const items of [first, next]) for (const it of items) {
    if (it.kind === 'text') assert.ok(it.x >= 0 && it.x + it.w <= PAGE.w && it.y > 0 && it.y < PAGE.h, `"${it.text}" is on the page`)
    if (it.kind === 'image') assert.ok(it.x >= 0 && it.x + it.w <= PAGE.w + 0.01 && it.y >= 0 && it.y + it.h <= PAGE.h + 0.01, `${it.id} is on the page`)
  }
  assert.ok(CONTENT_W > 480 && CONTENT_W < 490, 'the words run in the letterhead\'s 2 cm margins')
  assert.ok(FRAME.first.top > 144.35 && FRAME.first.bottom < 774.55, 'the words stay between the rules of the first page')
  assert.ok(FRAME.next.top > 48.65 && FRAME.next.bottom < 761.85, 'and between the rules of the next pages')
})

await ok('the first page of a letter has the letterhead and the second page "Page 2 of N", on the pages the layout made', () => {
  const lay = fitLetter(checked(letterOf(1, 'attendance')))
  assert.ok(lay.pageCount >= 2)
  const said = (page) => texts(page.items).map((t) => t.text)
  assert.ok(said(lay.pages[0]).includes('Website:') && said(lay.pages[0]).includes('Always Connected.'))
  lay.pages.slice(1).forEach((page, i) => assert.ok(said(page).includes(`Page ${i + 2} of ${lay.pageCount}`), `page ${i + 2}`))
  assert.deepEqual(lay.pages.map((p) => p.number), lay.pages.map((_, i) => i + 1))
})

await ok('the sign-off and the employee\'s acknowledgement of receipt come after heading 8, together on the last page with some of the words before them', () => {
  const cases = [...ALL.map(([l, n]) => checked(letterOf(l, n))), ...ALL.map(([l, n]) => worst(ordinary, l, n))]
  for (const letter of cases) {
    const lay = fitLetter(letter)
    const find = (re) => { for (const page of lay.pages) { const hit = texts(wordsOf(lay, page)).find((t) => re.test(t.text)); if (hit) return { page: page.number, y: hit.y, hit } } return null }
    const eighth = find(/^8\. Acknowledgement/), sincerely = find(/^Yours sincerely/), ack = find(/^Employee acknowledgement of receipt/), cc = find(/^cc: Personnel file/), issued = find(/^Issued electronically/)
    assert.ok(eighth && sincerely && ack && cc && issued)
    const after = (a, b) => a.page > b.page || (a.page === b.page && a.y < b.y)
    assert.ok(after(sincerely, eighth) && after(ack, eighth), 'both come after heading 8')
    assert.equal(sincerely.page, lay.pageCount, 'the sign-off is on the last page')
    assert.equal(ack.page, sincerely.page, 'the acknowledgement is beside the sign-off')
    assert.equal(issued.page, sincerely.page)
    const lastPage = lay.pages[lay.pages.length - 1]
    const above = texts(wordsOf(lay, lastPage)).filter((t) => t.y > sincerely.y + 0.5 && t.x <= MARGIN.left + 0.01 && !/^Yours sincerely|^Employee/.test(t.text))
    if (lay.pageCount > 1) assert.ok(above.length >= 1, 'a signature never stands alone on a page: some of the words before it come with it')
    const below = texts(wordsOf(lay, lastPage)).filter((t) => t.y < sincerely.y - 0.5 && t.x <= MARGIN.left + 0.01)
    assert.ok(below.some((t) => t.font === 'bold'), 'the name of the person who signs, in bold, under the space to sign')
    assert.ok(below.length >= 2, 'and under it the job title')
    assert.ok(lastPage.items.some((i) => i.kind === 'line'), 'the panel is drawn')
  }
})

await ok('a table that goes over a page break gets its heading row again at the top of the next page; a heading and its first lines are never left at the bottom of a page alone', () => {
  const model = { ref: 'SNS/TEST/2026/001', date: '22 December 2026', title: 'A TABLE', signName: 'A', signTitle: 'B', fileName: 'table.pdf',
    sections: [{ heading: '3. Details', blocks: [{ type: 'table', head: ['Item', 'Detail'], rows: Array.from({ length: 70 }, (_, i) => [`Row ${i + 1}`, 'Something about this row']) }] }] }
  const lay = layoutDocument(model, 12)
  assert.ok(lay.pageCount >= 3)
  let withRows = 0
  for (const page of lay.pages) {
    const words = texts(wordsOf(lay, page))
    if (!words.some((t) => /^Row \d+$/.test(t.text))) continue
    withRows++
    assert.ok(words.some((t) => t.text === 'Item' && t.font === 'bold'), `page ${page.number} starts the table again with its heading row`)
    const heading = words.find((t) => t.text === 'Item')
    const firstRow = words.filter((t) => /^Row \d+$/.test(t.text)).sort((a, b) => b.y - a.y)[0]
    assert.ok(heading.y > firstRow.y, 'the heading row is above the rows')
  }
  assert.ok(withRows >= 3)
  // the heading "3. Details" is on the page with the heading row and its first rows
  const h = lay.pages.find((p) => texts(p.items).some((t) => t.text === '3. Details'))
  assert.ok(texts(wordsOf(lay, h)).filter((t) => /^Row \d+$/.test(t.text)).length >= 2, 'the heading has rows under it')
})

await ok('no single line of a paragraph is left alone at the bottom or at the top of a page, and a heading is never the last thing on a page, wherever the page break falls', () => {
  const paragraph = Array.from({ length: 110 }, () => 'alpha').join(' ')                 // six lines at 12 points
  const paper = (fillers, heading) => ({ ref: 'SNS/TEST/2026/001', date: '22 December 2026', title: 'A PAPER', signName: 'A', signTitle: 'B', fileName: 'p.pdf',
    sections: [{ heading: '', blocks: [{ type: 'lines', lines: Array.from({ length: fillers }, (_, i) => `Filler line ${i + 1}`) }] }, { heading, blocks: [{ type: 'p', runs: [{ text: paragraph }] }] }] })
  let split = 0, headed = 0
  for (let k = 0; k <= 70; k++) {
    // a paragraph: whichever way the page break falls, a page gets none of its lines or at least two
    const lay = layoutDocument(paper(k, ''), 12)
    const counts = lay.pages.map((page) => texts(wordsOf(lay, page)).filter((t) => t.text.includes('alpha')).length)
    const total = counts.reduce((a, b) => a + b, 0)
    assert.ok(total >= 5, 'the paragraph is there')
    const used = counts.filter((c) => c > 0)
    if (used.length > 1) { split++; for (const c of used) assert.ok(c >= 2, `${k} filler lines: the paragraph breaks ${counts.join(' + ')}`) }
    // a heading: the page that has it has some of the words under it
    const lay2 = layoutDocument(paper(k, '3. Details'), 12)
    for (const page of lay2.pages) {
      const words = texts(wordsOf(lay2, page))
      const heading = words.find((t) => t.text === '3. Details')
      if (!heading) continue
      headed++
      assert.ok(words.some((t) => t.text.includes('alpha') && t.y < heading.y), `${k} filler lines: the heading has words under it on its page`)
    }
  }
  assert.ok(split >= 3, `the page break fell inside the paragraph for ${split} of the 71 lengths`)
  assert.equal(headed, 71)
})

await ok('a signature never stands alone on a page: however many lines come before it, the page that has it has some of the words above it', () => {
  const variants = [
    ['a short sign-off', {}],
    ['with a closing line', { closing: 'Yours sincerely,' }],
    ['with a closing line and a copy line', { closing: 'Yours sincerely,', cc: 'cc: Personnel file' }],
    ['with an issued line', { closing: 'Yours sincerely,', issued: 'Issued on 22 December 2026' }],
    ['with the acknowledgement of receipt beside it', { closing: 'Yours sincerely,', directorSignature: null, ack: {
      heading: 'Employee acknowledgement of receipt', intro: [{ text: 'I confirm that I have received and read this letter and that its contents have been explained to me.' }],
      signLabel: 'Signature:', signature: null, dateLabel: 'Date acknowledged:', acknowledged: false, date: '____________', decline: [{ text: 'If the employee declines to sign: ', italic: true }] } }],
  ]
  let alone = 0, pageBreaks = 0
  for (const [name, extra] of variants) {
    let lastCount = 0
    for (let k = 0; k <= 80; k++) {
      const model = { ref: 'SNS/TEST/2026/001', date: '22 December 2026', title: 'A PAPER', signName: 'Signer Name', signTitle: 'Signer Title', fileName: 'p.pdf', ...extra,
        sections: [{ heading: '', blocks: [{ type: 'lines', lines: Array.from({ length: k }, (_, i) => `Filler line ${i + 1}`) }] }] }
      const lay = layoutDocument(model, 12)
      if (lay.pageCount > lastCount) { pageBreaks++; lastCount = lay.pageCount }
      const page = lay.pages.find((pg) => texts(wordsOf(lay, pg)).some((t) => t.text === 'Signer Name'))
      assert.ok(page, `${name}, ${k} lines: the signature is on a page`)
      assert.equal(page.number, lay.pageCount, `${name}, ${k} lines: the signature is on the last page`)
      const words = texts(wordsOf(lay, page))
      const sign = words.find((t) => t.text === 'Signer Name')
      if (k > 0 && !words.some((t) => /^Filler line/.test(t.text) && t.y > sign.y)) { alone++; assert.fail(`${name}, ${k} lines: the signature stands alone on page ${page.number}`) }
    }
  }
  assert.equal(alone, 0)
  assert.ok(pageBreaks >= variants.length * 2, `the sweep crossed page breaks (${pageBreaks})`)
})

await ok('the layout is deterministic: the same letter gives the same pages', () => {
  const a = JSON.stringify(fitLetter(checked(letterOf(2, 'misconduct'))))
  const b = JSON.stringify(fitLetter(checked(letterOf(2, 'misconduct'))))
  assert.equal(a, b)
})

// ======================================================================================================================
// 6. the PDF file
// ======================================================================================================================
const latin1 = (bytes) => Buffer.from(bytes).toString('latin1')
const pageCountOf = (pdf) => (pdf.match(/\/Type\s*\/Page\b(?!s)/g) || []).length

await ok('the PDF has the pages of the layout, A4, the three pictures of the letterhead (each stored once), the fonts the pages use, and the words of the letter in it', () => {
  const letter = { ...letterOf(1, 'attendance'), memberId: 'tim', issuedAt: '2026-12-21T13:30:00Z' }
  const file = buildLetterFile(checked(letter))
  const pdf = latin1(file.bytes)
  assert.ok(pdf.startsWith('%PDF-1.'))
  assert.ok(pdf.trimEnd().endsWith('%%EOF'))
  assert.ok(file.pageCount >= 2)
  assert.equal(pageCountOf(pdf), file.pageCount, 'one page object for each page of the layout')
  assert.ok(new RegExp(`/Count ${file.pageCount}\\b`).test(pdf))
  assert.equal((pdf.match(/\/MediaBox\s*\[\s*0 0 595\.28 841\.89\s*\]/g) || []).length, file.pageCount, 'every page is A4')
  assert.equal((pdf.match(/\/Subtype\s*\/Image/g) || []).length, 3, 'the logo, the faint logo and the globe, each stored once however many pages there are')
  for (const font of ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique']) assert.ok(pdf.includes('/' + font), font)
  for (const words of ['SNS/HR/WL/2026/007', 'PRIVATE AND CONFIDENTIAL', 'Timothy Mwakazi', 'RE: FIRST WRITTEN WARNING', 'Purpose of this letter', 'Acknowledgement', 'Florian Musau', 'Website:', 'swahilinetsolution.co.ke', 'Always Connected.']) assert.ok(pdf.includes(words), words)
  for (let p = 2; p <= file.pageCount; p++) assert.ok(pdf.includes(`(Page ${p} of ${file.pageCount})`), `page ${p} is numbered`)
  assert.ok(!pdf.includes('Page 1 of'), 'the first page carries no number')
  assert.equal(file.fileName, 'Warning-letter-SNS-HR-WL-2026-007-Timothy-Mwakazi.pdf')
  assert.ok(file.fits)
  assert.equal(file.size, 12)
  assert.ok(file.bytes.length > 100000 && file.bytes.length < 600000, `${file.bytes.length} bytes`)
  assert.ok(/\/Title\s*\(Warning letter SNS\/HR\/WL\/2026\/007\)/.test(pdf))
  assert.ok(/\/CreationDate\s*\(D:20261221/.test(pdf), 'dated the day it was issued')
})

await ok('the words in the PDF are set at the sizes the layout chose: 12 points for a normal letter and never above 12 or below 10 for the letter itself', () => {
  for (const letter of [checked(letterOf(1, 'attendance')), worst(ordinary, 3, 'performance')]) {
    const file = buildLetterFile({ ...letter, issuedAt: '2026-12-21T13:30:00Z' })
    const pdf = latin1(file.bytes)
    const sizes = [...pdf.matchAll(/BT \/F\d+ ([0-9.]+) Tf /g)].map((m) => Number(m[1]))
    const lay = prepareLetter(letter).layout
    const words = lay.pages.reduce((n, page) => n + texts(wordsOf(lay, page)).length, 0)
    const letterhead = lay.pages.reduce((n, page) => n + texts(furniture(page.number, lay.pageCount)).length, 0)
    assert.equal(sizes.length, words + letterhead, 'every piece of text on every page is written once')
    for (const s of sizes) assert.ok(s >= 8 && s <= 12, `${s} pt is not above 12 or below the letterhead's smallest print (8)`)
    assert.ok(sizes.filter((s) => s === file.size).length >= words, `the words of the letter are ${file.size} pt`)
    assert.equal(sizes.filter((s) => s < SMALLEST).length, texts(furniture(2, 2)).filter((t) => t.size < SMALLEST).length * (lay.pageCount - 1) + texts(furniture(1, 1)).filter((t) => t.size < SMALLEST).length, 'only the letterhead\'s own small print is under 10 points')
  }
})

await ok('the same letter always makes the same file (so what is downloaded, printed and emailed is the same)', () => {
  const letter = { ...checked(letterOf(3, 'insubordination')), issuedAt: '2026-12-21T13:30:00Z' }
  const a = buildLetterFile(letter).bytes
  const b = buildLetterFile(letter).bytes
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0)
  assert.equal(prepareLetter(letter).layout.size, buildLetterFile(letter).size)
})

await ok('every kind of letter makes a PDF with exactly the pages the layout made; the longest possible letter does too', () => {
  for (const [level, nature] of ALL) {
    for (const letter of [checked(letterOf(level, nature)), worst(ordinary, level, nature)]) {
      const file = buildLetterFile({ ...letter, issuedAt: '2026-12-21T13:30:00Z' })
      assert.equal(pageCountOf(latin1(file.bytes)), file.pageCount, `${level} ${nature}`)
      assert.equal(file.pageCount, prepareLetter(letter).layout.pageCount)
    }
  }
})

await ok('characters the font cannot draw never reach the PDF: they show as ? (a name from the profile, for instance)', () => {
  const file = buildLetterFile({ ...checked(letterOf(1, 'attendance', { memberName: 'Li \u4e2d Wei' })), issuedAt: '2026-12-21T13:30:00Z' })
  const pdf = latin1(file.bytes)
  assert.ok(pdf.includes('Li ? Wei'))
  assert.ok(!pdf.includes('\u4e2d'))
})

await ok('a curly quote, a dash and the euro sign are drawn (Windows-1252), not lost', () => {
  const file = buildLetterFile({ ...checked(letterOf(1, 'attendance', {}, { d_place: 'Diani \u2013 Ng\u2019ombeni \u20ac5' })), issuedAt: '2026-12-21T13:30:00Z' })
  const pdf = latin1(file.bytes)
  assert.ok(pdf.includes('Diani \\226 Ng\\222ombeni \\2005'), 'the dash, the curly apostrophe and the euro sign are written as their Windows-1252 codes (octal 226, 222, 200)')
})

// ======================================================================================================================
// 7. what is read from the database, and what is sent to it
// ======================================================================================================================
await ok('a row from the database becomes a letter the app can use, and a missing column does not break it', () => {
  const dbRow = { id: 5, member_id: 'u1', ref_year: 2026, ref_no: 7, level: 2, nature: 'misconduct', months: 12, letter_date: '2026-12-21', valid_until: '2027-12-20', member_name: 'Timothy Mwakazi', member_department: 'technical', member_number: 'SNS-0003',
    content: { e1: 'x' }, issued_by: 'u9', issued_at: '2026-12-21T10:30:00+00:00', viewed_at: null, withdrawn_at: null, withdrawn_by: null, withdraw_reason: null, emailed_at: '2026-12-21T10:31:00+00:00', email_to: 't@example.com', email_error: null, email_attempts: 1 }
  const m = mapWarningLetter(dbRow)
  assert.deepEqual([m.id, m.memberId, m.refYear, m.refNo, m.level, m.nature, m.months, m.letterDate, m.validUntil, m.memberName, m.issuedBy, m.viewedAt, m.withdrawnAt, m.emailTo, m.emailAttempts], [5, 'u1', 2026, 7, 2, 'misconduct', 12, '2026-12-21', '2027-12-20', 'Timothy Mwakazi', 'u9', null, null, 't@example.com', 1])
  const bare = mapWarningLetter({ id: 1, level: '3', months: '6' })
  assert.deepEqual([bare.memberId, bare.level, bare.months, bare.content, bare.memberName, bare.emailAttempts, bare.withdrawReason], [null, 3, 6, {}, '', 0, ''])
})

await ok('what the Director\'s form sends is only the choices and the words: the number, the date, the issuer and the name are the database\'s to write', () => {
  const sent = warningLetterToDbFields('u1', { level: 2, nature: 'misconduct', months: 12, content: { e1: 'x' }, ref_no: 99, letterDate: '2020-01-01', issuedBy: 'forged', signature: { v: 1 }, directorSignedBy: 'forged' })
  // (Update 59: and the Director's signature; who signed it and when are the database's to write)
  assert.deepEqual(Object.keys(sent).sort(), ['content', 'director_signature', 'level', 'member_id', 'months', 'nature'])
  assert.deepEqual(sent, { member_id: 'u1', level: 2, nature: 'misconduct', months: 12, content: { e1: 'x' }, director_signature: { v: 1 } })
})

// ======================================================================================================================
// 8. the database gets the same rules, and the app is wired the way the request says
// ======================================================================================================================
const migration = noComments(read('supabase/update-55-migration.sql'))
const rebuild = noComments(read('supabase/job-card-rebuild.sql'))

await ok('the SQL has the same limits as the form, the same characters, the same choices and the same months', () => {
  const sqlLimits = JSON.parse(migration.match(/limits constant jsonb := '(\{[\s\S]*?\})'::jsonb/)[1])
  assert.deepEqual(sqlLimits, LIMITS)
  const printable = migration.match(/printable constant text := '\^\[([^\]]*)\]\*\$'/)[1]
  const ranges = [...printable.matchAll(/\\u([0-9a-f]{4})(?:-\\u([0-9a-f]{4}))?/g)].map((m) => [parseInt(m[1], 16), parseInt(m[2] || m[1], 16)])
  for (let cp = 0; cp < 0x2200; cp++) {
    const inSql = ranges.some(([a, b]) => cp >= a && cp <= b)
    assert.equal(inSql, isPrintable(cp), `U+${cp.toString(16)}: the form and the database agree on whether it can be printed`)
  }
  for (const word of [...Object.keys(DELIVERY), ...A_BASIS, ...Object.keys(INS_HOW), ...Object.keys(ATT_NOT), ...Object.keys(SUPPORT), ...NATURES]) assert.ok(migration.includes(`'${word}'`), `the SQL knows '${word}'`)
  assert.ok(migration.includes('p_months not in (6, 12)'))
  assert.ok(/between 1 and 30/.test(migration) && DAYS_RANGE.max === 30 && DAYS_RANGE.min === 1)
  assert.ok(/valid_until\s+date generated always as \(\(letter_date \+ make_interval\(months => months::int\)\)::date - 1\) stored/.test(migration), 'the last day is the day before the same date months later')
  assert.ok(/interval '24 months'/.test(migration), 'a review at most two years ahead')
})

await ok('the SQL: only the Director issues, nobody edits or deletes, a member only reads their own and marks it opened, the server alone records the email', () => {
  assert.ok(/create table if not exists public\.warning_letters/.test(migration))
  assert.ok(/alter table public\.warning_letters enable row level security/.test(migration))
  assert.ok(/Only the Director can issue a warning letter/.test(migration))
  assert.ok(/You cannot issue a warning letter to yourself/.test(migration))
  assert.ok(/policy "[^"]*" on public\.warning_letters for select[\s\S]*?member_id = auth\.uid\(\) or public\.is_director\(\)/.test(migration) || /for select[\s\S]{0,200}is_director\(\)/.test(migration), 'a member reads their own, the Director all')
  assert.ok(!/policy "[^"]*" on public\.warning_letters for (update|delete)/.test(migration), 'no policy lets anyone change or delete a letter')
  assert.ok(/cannot be changed or removed/.test(migration), 'the trigger refuses edits and deletes even with row security off')
  assert.ok(/create or replace function public\.mark_warning_letter_viewed/.test(migration))
  assert.ok(/create or replace function public\.withdraw_warning_letter/.test(migration))
  assert.ok(/revoke all on function public\.record_warning_letter_email\(bigint, text, text\) from public, anon, authenticated;\s*grant execute on function public\.record_warning_letter_email\(bigint, text, text\) to service_role;/.test(migration))
  assert.ok(/pg_notify|notify pgrst, 'reload schema'/.test(migration))
  assert.ok(/revoke all on public\.warning_letter_counters from anon, authenticated/.test(migration), 'the number counter is out of reach')
})

await ok('the rebuild script (for a new project) holds the Update 55 migration, then the Update 56 one, then the Update 57 one and then the Update 59 one, byte for byte, and schema.sql is the same file', () => {
  const full55 = read('supabase/update-55-migration.sql')
  const full56 = read('supabase/update-56-migration.sql')
  const full57 = read('supabase/update-57-migration.sql')
  const full59 = read('supabase/update-59-migration.sql')
  const whole = read('supabase/job-card-rebuild.sql')
  assert.ok(whole.endsWith(full59) || whole.endsWith(full59.trimEnd() + '\n'), 'the rebuild script ends with the Update 59 migration')
  const at55 = whole.indexOf(full55.trimEnd())
  assert.ok(at55 > 0, 'it holds the Update 55 migration')
  const at56 = whole.indexOf(full56.trimEnd())
  assert.ok(at56 > at55 + full55.trimEnd().length - 1, 'then the Update 56 one')
  const at57 = whole.indexOf(full57.trimEnd())
  assert.ok(at57 > at56 + full56.trimEnd().length - 1, 'then the Update 57 one')
  assert.ok(at57 + full57.trimEnd().length < whole.length - full59.trimEnd().length + 1, 'before the Update 59 one')
  assert.equal(read('supabase/schema.sql'), whole, 'schema.sql is the same as the rebuild script')
  assert.ok(rebuild.length > migration.length)
})

await ok('the app: letters are loaded, kept up to date and shown only where they belong', () => {
  const app = read('src/App.jsx')
  assert.ok(/fetchAll\('warning_letters'\)/.test(app), 'the letters are read')
  assert.ok(/channel\('letters-realtime'\)|letters-realtime/.test(app), 'a new letter shows up without a reload')
  assert.ok(/rpc\('mark_warning_letter_viewed'/.test(app) && /rpc\('withdraw_warning_letter'/.test(app))
  assert.ok(/sendLetterEmail/.test(app), 'the email is sent when the letter is issued')
  assert.ok(/isDirector[\s\S]{0,400}letters:/.test(app) || /letters: isDirector/.test(app) || /isDirector \? \{[\s\S]{0,200}rows: letterRows/.test(app), 'the Director\'s tools are only given to the Director')
  assert.ok(!/\.from\('warning_letters'\)\.(update|delete)/.test(app), 'the app never edits or deletes a letter')
  const staff = read('src/components/StaffDetail.jsx')
  assert.ok(/StaffLetters/.test(staff) && /canIssue/.test(staff))
  const team = read('src/components/TeamList.jsx')
  assert.ok(/StandingChip/.test(team))
  const profile = read('src/components/ProfileForm.jsx')
  assert.ok(/Warning letters/.test(profile), 'the member\'s profile has a Warning letters tab')
  for (const page of ['src/components/MemberDashboard.jsx', 'src/components/AdminDashboard.jsx']) assert.ok(/WarningLetterBanner/.test(read(page)), `${page} shows the notice`)
})

await ok('a member is never offered a way to change, withdraw or remove a letter: those buttons exist only for the Director, and the viewer only reads', () => {
  const ui = read('src/components/WarningLetters.jsx')
  const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  const memberPart = code(ui.slice(ui.indexOf('export function MemberLetters'), ui.indexOf('export function StaffLetters')))
  assert.ok(memberPart.length > 200)
  assert.ok(/forDirector=\{false\}/.test(memberPart), 'the member\'s list is drawn as the member\'s')
  assert.ok(!/onWithdraw|onResend|onIssue/.test(memberPart), 'and is given no way to withdraw, resend or issue')
  const row = code(ui.slice(ui.indexOf('function LetterRow'), ui.indexOf('export function MemberLetters')))
  assert.ok(/forDirector && !letter\.withdrawnAt && !letter\.emailedAt && \(\s*<button[\s\S]{0,250}?data-letter-resend/.test(row), 'sending the email again is for the Director')
  assert.ok(/forDirector && !letter\.withdrawnAt && !asking && \(\s*<button[\s\S]{0,250}?data-letter-withdraw/.test(row), 'withdrawing is for the Director')
  assert.ok(/forDirector && \(\s*<ul className="sns-letter-facts">/.test(row), 'who opened it and the email record are for the Director')
  assert.ok(/forDirector \? 'View' : 'Open letter'/.test(row), 'the member only opens it')
  const viewer = code(read('src/components/LetterViewer.jsx'))
  assert.ok(!/onWithdraw|onIssue|\.rpc\(|\.update\(|\.delete\(|\.insert\(/.test(viewer), 'the viewer only reads')
  const profile = code(read('src/components/ProfileForm.jsx'))
  assert.ok(!/warning_letters/.test(profile), 'the profile form never touches the letters table')
})

// ---- the look: the status colours and the small text of the new screens are readable (found in a real browser, kept here) ------------------------------------
const cssText = read('src/styles/index.css')
const variablesOf = (block) => Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1], m[2]]))
const lightColours = variablesOf((cssText.match(/^:root\s*\{([^}]*)\}/m) || [])[1] || '')
const darkColours = variablesOf((cssText.match(/^\[data-theme="dark"\]\s*\{([^}]*)\}/m) || [])[1] || '')
const channel = (hex, at) => { const v = parseInt(hex.slice(at, at + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
const lum = (hex) => 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05) }

await ok('the status colours read at 4.5:1 or better in light and in dark mode (green, yellow, red), and so does the soft ink the hints use', () => {
  for (const [mode, colours] of [['light', lightColours], ['dark', darkColours]]) {
    for (const tone of ['green', 'yellow', 'red']) {
      const fg = colours[`--standing-${tone}-fg`], bg = colours[`--standing-${tone}-bg`]
      assert.ok(fg && bg, `${mode}: the ${tone} status has its colours`)
      assert.ok(contrast(fg, bg) >= 4.5, `${mode} ${tone} status text is ${contrast(fg, bg).toFixed(2)}:1`)
    }
    for (const surface of ['--card', '--paper']) assert.ok(contrast(colours['--ink-soft'], colours[surface]) >= 4.5, `${mode}: soft ink on ${surface} is ${contrast(colours['--ink-soft'], colours[surface]).toFixed(2)}:1`)
  }
})

await ok('the new screens use no faint ink for words (it is 3.4:1 in light mode and 3.35:1 in dark mode on a card), and the "In force" badge takes the status colours', () => {
  const rules = cssText.split('\n').filter((line) => /^\s*\.sns-(wl-|letter|standing)/.test(line.split('{')[0]))
  assert.ok(rules.length > 25, `found the rules of the new screens (${rules.length})`)
  assert.deepEqual(rules.filter((line) => /--ink-faint/.test(line)), [], 'no rule of the new screens colours words with the faint ink')
  for (const file of ['WarningLetters', 'WarningLetterForm', 'LetterViewer', 'LetterPreview']) assert.ok(!/sns-text-faint/.test(read(`src/components/${file}.jsx`)), `${file} uses no faint text`)
  assert.ok(/\.sns-badge-inforce\s*\{[^}]*--standing-yellow-bg[^}]*--standing-yellow-fg/.test(cssText), 'the "In force until" badge is drawn in the status colours')
  assert.ok(/sns-badge-inforce/.test(read('src/components/WarningLetters.jsx')) && !/sns-badge-progress/.test(read('src/components/WarningLetters.jsx')), 'and the letter row uses it, not the amber badge')
})

// ---- the two windows on the keyboard ---------------------------------------------------------------------------------------------------------------------
await ok('the form and the letter window behave like windows on the keyboard: the cursor moves in and stays in, Escape steps back, and it goes back to the button that opened them', () => {
  const code = (text) => text.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  const hook = code(read('src/lib/useModal.js'))
  assert.ok(/export function useModal\(/.test(hook), 'one shared helper')
  assert.ok(/e\.key === 'Escape'/.test(hook) && /e\.key !== 'Tab'/.test(hook) && /e\.shiftKey/.test(hook), 'Escape, Tab and Shift+Tab')
  assert.ok(/root\.contains\(at\)/.test(hook), 'a cursor left on the page behind is brought back in')
  assert.ok(/openWindows\[openWindows\.length - 1\] !== root/.test(hook), 'only the window on top reacts')
  assert.ok(/opener\.isConnected/.test(hook) && /opener\.focus\(\)/.test(hook), 'the cursor goes back to the button that opened the window')
  for (const file of ['LetterViewer', 'WarningLetterForm']) {
    const src = code(read(`src/components/${file}.jsx`))
    assert.ok(/useModal\(rootRef,/.test(src) && /<div ref=\{rootRef\} className="no-print sns-letter-overlay" role="dialog" aria-modal="true"/.test(src), `${file} uses it and is a modal dialog`)
    assert.ok(!/addEventListener\('keydown'/.test(src), `${file} has no key handler of its own`)
  }
  const form = code(read('src/components/WarningLetterForm.jsx'))
  assert.ok(/const dirty = !done && JSON\.stringify\(\[level, nature, months, content\]\) !== startedAs\.current/.test(form), 'the form knows when something was filled in')
  assert.ok(/data-wl-leave="true"/.test(form) && /data-wl-keep="true"/.test(form) && /data-wl-discard="true"/.test(form), 'closing a filled-in form asks first')
  assert.ok(/onClick=\{requestClose\} disabled=\{busy\} className="sns-icon-btn"/.test(form), 'the cross asks')
  assert.ok(/onClick=\{requestClose\} disabled=\{busy\} data-wl-cancel="true"/.test(form), 'Cancel asks')
  assert.ok(!/onClick=\{onClose\}[^>]*>\s*Cancel/.test(form), 'Cancel never closes a filled-in form directly')
  assert.ok(/if \(done\) onClose\(\); else if \(leaving \|\| confirming\) backToForm\(\); else requestClose\(\)/.test(form), 'Escape steps back: the done screen closes, the question and the last look go back to the form, the form asks')
  assert.ok(/role="alertdialog" aria-label="Confirm the warning letter" tabIndex=\{-1\} ref=\{confirmRef\}/.test(form), 'the cursor is put on the confirmation question, not on the Yes button')
  assert.ok(/ref=\{doneRef\}/.test(form) && /if \(done && doneRef\.current\) doneRef\.current\.focus\(\)/.test(form), 'and on "Done" once the letter is issued')
})

console.log(`${n} warning letter checks passed`)
