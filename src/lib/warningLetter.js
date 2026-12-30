// Update 55: written warning letters.
//
// Only the Director can issue one. It is written on the company letterhead from the template "SNS Warning Letter Template" (the words
// below are the template's own, with the blanks filled from the Director's form), it is set on as many A4 pages as its words need (Update 56:
// letterLayout.js, on the new letterhead), and once it is issued it can never be edited or deleted: the member gets it in the portal (and by email) and it stays in their profile. This file holds everything that is
// plain logic, so that it can be tested without a screen or a database:
//   * the lists, the limits and the rules for a letter (the database has the same rules in supabase/update-55-migration.sql, and the
//     tests compare the two);
//   * a member's standing: green, 1st / 2nd warning (yellow), 3rd warning (red, dismissal);
//   * the words of the letter, put together from the form (composeLetter). The drawing of the page is in letterLayout.js.
import { DAY_MS, dayKeyOf, dayNumberOfKey } from './eat.js'
import { JOB_TITLE_OTHER as OTHER_TITLE, STANDARD_JOB_TITLES } from './jobTitles.js'

export const TEMPLATE_VERSION = '2026-12-21'
export const REF_PREFIX = 'SNS/HR/WL'

// Who signs. It is copied into each letter when it is issued (so an old letter never changes), and the Director can correct it on the form.
export const SIGNATORY = { name: 'Florian Musau', title: 'Managing Director, Swahili Net Solution' }

// ---- the choices -----------------------------------------------------------------------------------------------------------------
export const LEVELS = [1, 2, 3]
export const LEVEL_WORD = { 1: 'FIRST', 2: 'SECOND', 3: 'FINAL' }                         // RE: FIRST WRITTEN WARNING - ...
export const LEVEL_NAME = { 1: 'First written warning', 2: 'Second written warning', 3: 'Final written warning' }
export const LEVEL_SHORT = { 1: '1st warning letter', 2: '2nd warning letter', 3: '3rd warning letter' }
export const OPTION_LETTER = { 1: 'A', 2: 'B', 3: 'C' }                                    // Option A / B / C in the template

export const NATURES = ['attendance', 'performance', 'misconduct', 'insubordination']
export const NATURE_LABEL = {
  attendance: 'Poor attendance / lateness',
  performance: 'Poor performance or negligence',
  misconduct: 'Misconduct or breach of policy',
  insubordination: 'Insubordination',
}
export const NATURE_ISSUE = {                                                               // what goes after the dash in the "RE:" line, until the Director changes it
  attendance: 'POOR ATTENDANCE / LATENESS',
  performance: 'POOR PERFORMANCE OR NEGLIGENCE',
  misconduct: 'MISCONDUCT OR BREACH OF POLICY',
  insubordination: 'INSUBORDINATION',
}
export const MONTHS_CHOICES = [6, 12]
export const DELIVERY = { email: 'Delivered by email', hand: 'Delivered by hand', hand_email: 'Delivered by hand and email' }
export const A_BASIS = ['verbal', 'observed']
export const R_FINDING = ['inadequate', 'substantiated']
export const INS_HOW = { refused: 'refused', failed: 'failed to follow' }
export const ATT_NOT = { notify: 'notify your supervisor in advance', reason: 'provide a satisfactory reason', documentation: 'provide supporting documentation' }
export const SUPPORT = { coaching: 'coaching', training: 'training', checkins: 'regular check-ins' }
export const DAYS_RANGE = { min: 1, max: 30, standard: 7 }
export const DEPARTMENT_NAME = { sales: 'Sales & Marketing', technical: 'Technical', admin: 'Admin' }

// The job titles the Director picks from on a letter (Update 56). "Other" opens a box to type a title that is not on the list, so any title can
// still be written. The letter keeps the title as plain words (the same 60 letters at most), so the database does not need to know about the list.
// Since Update 57 the list the form shows is the company's shared list of job titles (src/lib/jobTitles.js: the four below, and any title somebody added with
// "Other" when signing up); this constant is the four the company started with, and what the form offers when the shared list cannot be read.
export const JOB_TITLES = [...STANDARD_JOB_TITLES]
export const JOB_TITLE_OTHER = OTHER_TITLE

// ---- the limits ------------------------------------------------------------------------------------------------------------------
// The most letters each line of words may have. They were chosen so that a letter fits one page; since Update 56 a letter may run over several pages
// (the database still enforces these numbers); the form shows what is left, and shows the pages as they will print. (They are the same numbers as in the database function warning_letter_check.)
export const LIMITS = {
  first_name: 40, job_title: 60, issue: 60,
  c_earlier_dates: 120,
  att_dates: 200,
  perf_dates: 80, perf_what: 260, perf_impact: 160,
  mis_act: 260, mis_policy: 140, mis_reason: 160,
  ins_supervisor: 60, ins_instruction: 260,
  d_dates: 90, d_place: 90, d_witnesses: 120, d_raised: 90, d_explanation: 200, d_previous: 120,
  r_where: 70,
  e1: 120, e2: 120, e3: 120, review_by: 60,
  sign_name: 60, sign_title: 80,
}
export const DATE_FIELDS_PAST = ['a_verbal_date', 'b_first_date', 'mis_date', 'ins_date', 'r_date']      // today or earlier
export const DATE_FIELD_REVIEW = 'review_date'                                                          // from the letter date to two years after it

// what a letter has to have, besides the fields every level and kind need
export const COMMON_REQUIRED = ['delivery', 'job_title', 'first_name', 'issue', 'd_dates', 'd_place', 'd_witnesses', 'd_raised', 'd_explanation', 'd_previous',
  'r_date', 'r_where', 'r_finding', 'r_days', 'e1', 'review_date', 'review_by', 'support', 'sign_name', 'sign_title']
export const COMMON_OPTIONAL = ['e2', 'e3']
export const LEVEL_REQUIRED = { 1: ['a_basis'], 2: ['b_first_date'], 3: ['c_earlier_dates'] }
export const NATURE_REQUIRED = {
  attendance: ['att_dates', 'att_not'],
  performance: ['perf_dates', 'perf_what', 'perf_impact'],
  misconduct: ['mis_date', 'mis_act', 'mis_policy', 'mis_reason'],
  insubordination: ['ins_date', 'ins_how', 'ins_supervisor', 'ins_instruction'],
}

// What the printed letter can show: the printable ASCII, Latin-1 and the extra characters of Windows-1252 (curly quotes, dashes, the euro
// sign ...). Anything else could not be drawn in the PDF, so it is refused on the form and in the database.
export const EXTRA_PRINTABLE = [0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d,
  0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178]
export function isPrintable(codePoint) {
  return (codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0xff) || EXTRA_PRINTABLE.includes(codePoint)
}
export const firstUnprintable = (text) => { for (const ch of String(text == null ? '' : text)) { if (!isPrintable(ch.codePointAt(0))) return ch } return null }

// ---- dates -----------------------------------------------------------------------------------------------------------------------
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
// "2026-12-21" -> "21 December 2026" ("" when it is not a date)
export function longDate(key) {
  const n = dayNumberOfKey(key)
  if (n == null) return ''
  const t = new Date(n * DAY_MS)
  return `${t.getUTCDate()} ${MONTH_NAMES[t.getUTCMonth()]} ${t.getUTCFullYear()}`
}
export const isDateKey = (key) => dayNumberOfKey(key) != null

// "2026-12-21" + 6 months = "2027-06-21"; a day that does not exist in that month becomes the last day of it (31 Aug + 6 = 28 Feb),
// the same as the database does.
export function addMonthsClamped(key, months) {
  const n = dayNumberOfKey(key)
  if (n == null) return null
  const t = new Date(n * DAY_MS)
  const total = t.getUTCFullYear() * 12 + t.getUTCMonth() + Number(months)
  const y = Math.floor(total / 12), m = total - y * 12
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return dayKeyOf(Math.round(Date.UTC(y, m, Math.min(t.getUTCDate(), dim)) / DAY_MS))
}
// the last day a warning counts: "for 6 months from the date of this letter" (21 Dec + 6 months = 21 Jun, so the last day is 20 Jun)
export function validUntil(letterDate, months) {
  const end = addMonthsClamped(letterDate, months)
  return end == null ? null : dayKeyOf(dayNumberOfKey(end) - 1)
}
export const addDays = (key, days) => (dayNumberOfKey(key) == null ? null : dayKeyOf(dayNumberOfKey(key) + days))

// ---- references and names ---------------------------------------------------------------------------------------------------------
// (no number yet = the letter is still being written: the database hands the number out when it is issued)
export const formatRef = (year, no) => `${REF_PREFIX}/${year}/${no == null ? '###' : String(no).padStart(3, '0')}`
export const firstNameOf = (fullName) => String(fullName || '').trim().split(/\s+/)[0] || ''
export const departmentName = (department) => DEPARTMENT_NAME[department] || ''

// ---- text ------------------------------------------------------------------------------------------------------------------------
// one tidy line: spaces, tabs and line breaks round it are taken off, and inside it become single spaces (the database checks the same)
export const tidy = (s) => String(s == null ? '' : s).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')
export const isTidyLine = (s) => /^[^ \t\r\n]+( [^ \t\r\n]+)*$/.test(s)
// which entry of the list a title is (capitals and extra spaces do not matter): the title as it is listed, or '' for anything else
// (`list` is the shared list of job titles the form shows; the four standard ones when it is not given)
export const listedJobTitle = (title, list = JOB_TITLES) => { const t = tidy(title).toLowerCase(); return list.find((j) => j.toLowerCase() === t) || '' }
// what the dropdown shows for a title: the listed title, "Other" for any other words, and nothing when it is empty
export const jobTitleChoice = (title, list = JOB_TITLES) => listedJobTitle(title, list) || (tidy(title) ? JOB_TITLE_OTHER : '')
// letters as the database counts them (a picture or emoji is one, not two)
export const lettersIn = (s) => Array.from(String(s == null ? '' : s)).length
// a person's name and number as the letter shows them: tidy, only characters the letter can print, and no longer than the database keeps
export const NAME_MAX = 80
export const NUMBER_MAX = 30
export const printableOnly = (s) => Array.from(String(s == null ? '' : s)).map((ch) => (isPrintable(ch.codePointAt(0)) ? ch : '?')).join('')
export const asShown = (s, max) => Array.from(printableOnly(tidy(s))).slice(0, max).join('').trim()
// a sentence that ends with a full stop (or ! or ?) once, however the person typed it
export const sentence = (s) => { const t = tidy(s); return /[.!?]["')\]]?$/.test(t) ? t : `${t}.` }

export function joinWith(items, last = 'and') {
  const list = items.filter(Boolean)
  if (list.length <= 1) return list.join('')
  return `${list.slice(0, -1).join(', ')} ${last} ${list[list.length - 1]}`
}
const blank = (n) => '_'.repeat(n)
const ordered = (chosen, order) => order.filter((k) => (chosen || []).includes(k))

// ---- what a letter needs, and checking it -----------------------------------------------------------------------------------------
export function requiredFields(level, nature, content = {}) {
  const need = [...COMMON_REQUIRED, ...(LEVEL_REQUIRED[level] || []), ...(NATURE_REQUIRED[nature] || [])]
  if (Number(level) === 1 && content.a_basis === 'verbal') need.push('a_verbal_date')
  return need
}
export const allowedFields = (level, nature, content) => [...requiredFields(level, nature, content), ...COMMON_OPTIONAL]

const FIELD_NAME = {
  first_name: 'First name', job_title: 'Job title', issue: 'The issue in the heading', c_earlier_dates: 'The dates of the earlier warnings', att_dates: 'The dates and times',
  perf_dates: 'The date(s)', perf_what: 'What was not met', perf_impact: 'The impact', mis_act: 'What the person did', mis_policy: 'The policy or rule',
  mis_reason: 'Why the Company treats it seriously', ins_supervisor: 'The supervisor', ins_instruction: 'The instruction', d_dates: 'Date(s) of incident', d_place: 'Place',
  d_witnesses: 'Witnesses / records', d_raised: 'Date matter was raised', d_explanation: 'Their explanation', d_previous: 'Previous warnings', r_where: 'Place or time',
  e1: 'The first expectation', e2: 'The second expectation', e3: 'The third expectation', review_by: 'Who reviews', sign_name: 'Name of the person who signs', sign_title: 'Their position',
  delivery: 'How it is delivered', a_basis: 'What the warning follows', a_verbal_date: 'The date of the verbal discussion', b_first_date: 'The date of the first warning',
  mis_date: 'The date', ins_date: 'The date', ins_how: 'What happened to the instruction', att_not: 'What the person did not do', r_date: 'The date they could explain',
  r_finding: 'What the Company found', r_days: 'Days to respond', review_date: 'The review date', support: 'The support offered',
}
export const fieldName = (key) => FIELD_NAME[key] || key

// What is saved: only the parts that belong to this level and kind of letter, each line tidy, ticks in a fixed order, numbers as numbers.
export function normalizeContent(level, nature, draft = {}) {
  const out = {}
  const lvl = Number(level)
  for (const key of allowedFields(lvl, nature, draft)) {
    const v = draft[key]
    if (v === undefined || v === null) continue
    if (key === 'att_not') out[key] = ordered(Array.isArray(v) ? v : [], Object.keys(ATT_NOT))
    else if (key === 'support') out[key] = ordered(Array.isArray(v) ? v : [], Object.keys(SUPPORT))
    else if (key === 'r_days') { const n = Number(String(v).trim()); out[key] = Number.isFinite(n) && String(v).trim() !== '' ? n : v }
    else if (typeof v === 'string') { const t = tidy(v); if (t !== '' || !COMMON_OPTIONAL.includes(key)) out[key] = t }
    else out[key] = v
  }
  for (const key of COMMON_OPTIONAL) if (out[key] === '') delete out[key]
  return out
}

// { ok, errors: { field: words }, content } - the same rules as the database function warning_letter_check, in friendlier words.
// today: the Kenya day as "YYYY-MM-DD" (the letter is dated the day it is issued)
export function validateLetter({ level, nature, months, content: draft }, today) {
  const errors = {}
  const lvl = Number(level)
  if (!LEVELS.includes(lvl)) errors.level = 'The warning level must be 1, 2 or 3.'
  if (!NATURES.includes(nature)) errors.nature = 'Choose the nature of the concern.'
  if (!MONTHS_CHOICES.includes(Number(months))) errors.months = 'The warning must stay on the file for 6 or 12 months.'
  const content = normalizeContent(lvl, nature, draft || {})
  if (errors.level || errors.nature) return { ok: false, errors, content }
  const need = requiredFields(lvl, nature, content)
  const text = (k) => typeof content[k] === 'string' ? content[k] : ''
  for (const key of need) {
    const v = content[key]
    const missing = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
    if (missing) { errors[key] = key === 'att_not' || key === 'support' ? `Tick at least one choice.` : `${fieldName(key)} is needed.`; continue }
    if (LIMITS[key] != null) {
      if (typeof v !== 'string' || !isTidyLine(v)) errors[key] = `${fieldName(key)} is needed.`
      else if (lettersIn(v) > LIMITS[key]) errors[key] = `${fieldName(key)} is too long (${LIMITS[key]} letters at most; it is ${lettersIn(v)}).`
      else if (firstUnprintable(v)) errors[key] = `${fieldName(key)} has a character that cannot be printed in the letter (${JSON.stringify(firstUnprintable(v)).slice(1, -1)}).`
      else if (key === 'job_title' && v.toLowerCase() === JOB_TITLE_OTHER.toLowerCase()) errors[key] = 'Type the job title itself, not the word "Other".'    // a help on the form only; the database does not need it
    } else if (DATE_FIELDS_PAST.includes(key)) {
      if (typeof v !== 'string' || !isDateKey(v)) errors[key] = `${fieldName(key)} is not a real date.`
      else if (v < '2000-01-01' || (today && v > today)) errors[key] = `${fieldName(key)} cannot be in the future.`
    } else if (key === DATE_FIELD_REVIEW) {
      if (typeof v !== 'string' || !isDateKey(v)) errors[key] = `${fieldName(key)} is not a real date.`
      else if (today && (v < today || v > addMonthsClamped(today, 24))) errors[key] = 'The review date must be between today and two years from today.'
    } else if (key === 'delivery') { if (!Object.keys(DELIVERY).includes(v)) errors[key] = 'Choose how the letter is delivered.' }
    else if (key === 'a_basis') { if (!A_BASIS.includes(v)) errors[key] = 'Choose what the first warning follows.' }
    else if (key === 'r_finding') { if (!R_FINDING.includes(v)) errors[key] = 'Choose what the Company found.' }
    else if (key === 'ins_how') { if (!Object.keys(INS_HOW).includes(v)) errors[key] = 'Choose whether the instruction was refused or not followed.' }
    else if (key === 'r_days') { if (!Number.isInteger(v) || v < DAYS_RANGE.min || v > DAYS_RANGE.max) errors[key] = `The days to respond must be a whole number from ${DAYS_RANGE.min} to ${DAYS_RANGE.max}.` }
    else if (key === 'att_not' || key === 'support') {
      const choices = Object.keys(key === 'att_not' ? ATT_NOT : SUPPORT)
      if (!Array.isArray(v) || v.some((x) => !choices.includes(x)) || new Set(v).size !== v.length) errors[key] = 'Tick the choices that apply.'
    }
  }
  for (const key of COMMON_OPTIONAL) {                          // the 2nd and 3rd expectations are optional, but not half-valid
    if (content[key] === undefined) continue
    if (!isTidyLine(text(key))) errors[key] = `${fieldName(key)} has stray spaces.`
    else if (lettersIn(text(key)) > LIMITS[key]) errors[key] = `${fieldName(key)} is too long (${LIMITS[key]} letters at most; it is ${lettersIn(text(key))}).`
    else if (firstUnprintable(text(key))) errors[key] = `${fieldName(key)} has a character that cannot be printed in the letter.`
  }
  if (content.e3 && !content.e2) errors.e3 = 'Fill in the second expectation before the third.'
  return { ok: Object.keys(errors).length === 0, errors, content }
}

// ---- a member's standing ----------------------------------------------------------------------------------------------------------
// letters as the app reads them: { id, memberId, level, letterDate, validUntil, withdrawnAt ... }
// The highest warning in force: not withdrawn, and still inside its 6 or 12 months. 0 = none (green).
export function warningLevel(letters, memberId, today) {
  let level = 0
  for (const l of letters || []) {
    if (l.memberId !== memberId || l.withdrawnAt) continue
    if (l.validUntil && today && l.validUntil < today) continue
    if (l.level > level) level = l.level
  }
  return level
}
export const STATUS = {
  0: { key: 'good', level: 0, tone: 'green', label: 'Good standing', short: 'Good standing' },
  1: { key: 'first', level: 1, tone: 'yellow', label: '1st warning letter', short: '1st warning' },
  2: { key: 'second', level: 2, tone: 'yellow', label: '2nd warning letter', short: '2nd warning' },
  3: { key: 'dismissal', level: 3, tone: 'red', label: '3rd warning letter \u2013 Dismissal', short: 'Dismissal' },
}
export const standingFor = (letters, memberId, today) => ({ ...STATUS[warningLevel(letters, memberId, today)] })

// the next warning a person can be given: one above what is in force. null when the 3rd (final) warning is already in force.
export function nextLevel(letters, memberId, today) {
  const now = warningLevel(letters, memberId, today)
  return now >= 3 ? null : now + 1
}

// a person's letters, newest first
export const lettersOf = (letters, memberId) => (letters || []).filter((l) => l.memberId === memberId).sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || '') || b.id - a.id)
// letters a member has not opened yet (the notification)
export const unopenedLetters = (letters, memberId) => lettersOf(letters, memberId).filter((l) => !l.viewedAt)

// ---- the two signatures (Update 59) -----------------------------------------------------------------------------------------------
// Where a letter stands for signing. The Director's signature is put on when the letter is issued (a letter issued before update 59 may not have one,
// and the Director can add it); the member's acknowledgement is a signature and the day they acknowledge it, added once they have the letter. A
// withdrawn letter is not signed any more (what it already carries stays).
//   receivedOn      the day the letter counts as received: the day the email went (fixed once the member acknowledges), or the day it was issued
//                   when no email has gone
//   acknowledgedOn  the day the member put on the letter (it may be later than the day it was received), or ''
export function signingStatus(letter) {
  const withdrawn = Boolean(letter && letter.withdrawnAt)
  const directorSigned = Boolean(letter && letter.directorSignature)
  const acknowledged = Boolean(letter && letter.memberSignature && letter.acknowledgedOn)
  return {
    directorSigned,
    acknowledged,
    receivedOn: (letter && (letter.receivedOn || letter.letterDate)) || '',
    acknowledgedOn: (letter && letter.acknowledgedOn) || '',
    needsDirector: !withdrawn && !directorSigned,
    needsMember: !withdrawn && !acknowledged,
  }
}
// the letters of a member that are waiting for their signature (not withdrawn, not yet acknowledged)
export const awaitingSignature = (letters, memberId) => lettersOf(letters, memberId).filter((l) => signingStatus(l).needsMember)

// ---- the form's starting point ----------------------------------------------------------------------------------------------------
// member: { id, fullName, title, department, employeeNumber }; letters: every letter; today: "YYYY-MM-DD"
export function startingDraft({ member, letters = [], today, level, titles = JOB_TITLES }) {
  const lvl = level || nextLevel(letters, member.id, today) || 3
  const mine = lettersOf(letters, member.id).filter((l) => !l.withdrawnAt).sort((a, b) => a.letterDate.localeCompare(b.letterDate))
  const dates = mine.map((l) => longDate(l.letterDate))
  const firstWarning = mine.filter((l) => l.level === 1).pop()                    // the most recent first warning
  const content = {
    delivery: 'email', job_title: listedJobTitle(member.title, titles) || member.title || '', first_name: firstNameOf(member.fullName), issue: '',
    d_dates: '', d_place: '', d_witnesses: '', d_raised: '', d_explanation: '', d_previous: dates.length ? joinWith(dates) : 'None',
    r_date: '', r_where: '', r_finding: 'inadequate', r_days: DAYS_RANGE.standard, e1: '', e2: '', e3: '', review_date: addDays(today, 30) || '', review_by: '', support: [],
    sign_name: SIGNATORY.name, sign_title: SIGNATORY.title,
    att_dates: '', att_not: [], perf_dates: '', perf_what: '', perf_impact: '', mis_date: '', mis_act: '', mis_policy: '', mis_reason: '',
    ins_date: '', ins_how: 'refused', ins_supervisor: '', ins_instruction: '',
    a_basis: 'observed', a_verbal_date: '', b_first_date: firstWarning ? firstWarning.letterDate : '', c_earlier_dates: dates.length ? joinWith(dates) : '',
  }
  return { level: lvl, nature: '', months: lvl === 1 ? 6 : 12, content }
}

// ---- the words of the letter ------------------------------------------------------------------------------------------------------
// letter: { refYear, refNo, level, nature, months, letterDate, memberName, memberDepartment, memberNumber, content }
// The result is plain data (no drawing): the template's wording with the blanks filled in. letterLayout.js puts it on the page.
// A run is a piece of a paragraph with its own weight: { text, bold }.
//   blanks: for the form's live preview. A part that has not been filled in yet shows as {what goes here}, like the template's curly braces, and the
//   reference number as ###, instead of being left empty.
export function composeLetter(letter, { blanks = false } = {}) {
  const c = letter.content || {}
  const level = Number(letter.level)
  const date = (key) => longDate(c[key]) || (blanks ? '{date}' : '')
  const val = (key) => tidy(c[key]) || (blanks ? `{${fieldName(key)}}` : '')
  const p = (...runs) => ({ type: 'p', runs: runs.map((r) => (typeof r === 'string' ? { text: r } : r)) })
  const lead = (text) => ({ text, bold: true })

  // 1. Purpose of this letter (the template's Option A, B or C)
  let purpose
  if (level === 1) {
    const follows = c.a_basis === 'verbal' ? `a verbal discussion on ${date('a_verbal_date')}` : 'our observations of the matters set out below'
    purpose = `This letter is a first written warning. It follows ${follows} and records that your conduct or performance has fallen short of the standard the Company expects.`
  } else if (level === 2) {
    purpose = `This letter is a second written warning. It follows the first written warning dated ${date('b_first_date')}, after which the required improvement has not been achieved or the matter has recurred.`
  } else {
    purpose = `This letter is a final written warning. It follows the earlier warning(s) dated ${val('c_earlier_dates').replace(/[.]+$/, '')}, and the matter remains unresolved or has recurred. This is the last step before further disciplinary action.`
  }

  // 2. Nature of the concern (only the paragraph that applies)
  let nature
  if (!NATURES.includes(letter.nature)) {
    nature = p(blanks ? '{Nature of the concern}' : '')
  } else if (letter.nature === 'attendance') {
    const not = joinWith(ordered(c.att_not, Object.keys(ATT_NOT)).map((k) => ATT_NOT[k]), 'or') || (blanks ? '{what was not done}' : '')
    nature = p(lead(`${NATURE_LABEL.attendance}:`), ` Company records show that you were absent or late on the following dates: ${val('att_dates').replace(/[.]+$/, '')}. You did not ${not}. Regular and punctual attendance is required under your contract of employment and the Company's staff policies, and it directly affects our ability to serve customers.`)
  } else if (letter.nature === 'performance') {
    nature = p(lead(`${NATURE_LABEL.performance}:`), ` On ${val('perf_dates')}, ${sentence(val('perf_what'))} This falls below the standard expected of your role as ${val('job_title')}. The impact on the Company or customers was ${sentence(val('perf_impact'))}`)
  } else if (letter.nature === 'misconduct') {
    nature = p(lead(`${NATURE_LABEL.misconduct}:`), ` On ${date('mis_date')}, you ${sentence(val('mis_act'))} This breaches ${sentence(val('mis_policy'))} The Company treats such conduct seriously because ${sentence(val('mis_reason'))}`)
  } else {
    nature = p(lead(`${NATURE_LABEL.insubordination}:`), ` On ${date('ins_date')}, you ${INS_HOW[c.ins_how]} a lawful and reasonable instruction from ${val('ins_supervisor')}, namely ${sentence(val('ins_instruction'))} Staff are required to follow reasonable instructions from management, and concerns about an instruction should be raised respectfully through the proper channel.`)
  }

  // 3. Details
  const details = [
    ['Date(s) of incident', c.d_dates], ['Place', c.d_place], ['Witnesses / records', c.d_witnesses],
    ['Date matter was raised with you', c.d_raised], ['Your explanation (summary)', c.d_explanation], ['Previous warnings', c.d_previous],
  ].map(([k, v]) => [k, tidy(v) || (blanks ? `{${k}}` : '')])

  // 4. Your opportunity to respond
  const finding = c.r_finding === 'substantiated' ? 'the concern is substantiated' : 'your explanation did not adequately address the concern'
  const days = Number(c.r_days) || DAYS_RANGE.standard
  const respond = `You were given the opportunity to explain your side on ${date('r_date')} at ${val('r_where')}. Having considered your response, the Company found that ${finding}. If you disagree with this warning, you may submit a written response within ${days} ${days === 1 ? 'day' : 'days'} of receiving this letter, and you may be accompanied by a fellow employee of your choice at any meeting about it.`

  // 5. Expected improvement
  const expectations = [c.e1, c.e2, c.e3].map(tidy).filter(Boolean)
  if (expectations.length === 0 && blanks) expectations.push(`{${fieldName('e1')}}`)
  const support = joinWith(ordered(c.support, Object.keys(SUPPORT)).map((k) => SUPPORT[k])) || (blanks ? '{support}' : '')
  const progress = `Your progress will be reviewed on ${date('review_date')} by ${val('review_by')}. Support available to you includes ${support}.`

  // 6. Consequences of non-improvement (the one that matches the level)
  const consequence = level === 1
    ? p(lead('First warning:'), ' Failure to improve, or a repeat of this or similar conduct, may lead to a second written warning.')
    : level === 2
      ? p(lead('Second warning:'), ' Failure to improve, or a repeat of this or similar conduct, may lead to a final written warning.')
      : p(lead('Final warning:'), ' Failure to improve, or any repeat of this or similar conduct, may lead to further disciplinary action, up to and including termination of employment, in accordance with your contract and applicable law.')

  const dept = departmentName(letter.memberDepartment)
  // the day the letter was received: the day the email first went, and the letter's own day until an email has gone (Update 59);
  // the form's preview does not know it yet
  const receivedText = longDate(letter.receivedOn) || (blanks ? '{date received}' : longDate(letter.letterDate))
  const who = asShown(letter.memberName, NAME_MAX)
  const number = asShown(letter.memberNumber, NUMBER_MAX)
  const issue = val('issue').toUpperCase()
  return {
    ref: formatRef(letter.refYear, letter.refNo),
    date: longDate(letter.letterDate),
    confidential: 'PRIVATE AND CONFIDENTIAL',
    delivered: DELIVERY[c.delivery] || '',
    addressee: [
      who,
      `${val('job_title')}${dept ? `, ${dept} Department` : ''}`,
      number ? `Employee number: ${number}` : '',
    ].filter(Boolean),
    salutation: `Dear ${val('first_name')},`,
    subject: `RE: ${LEVEL_WORD[level]} WRITTEN WARNING \u2013 ${issue}`,
    sections: [
      { heading: '1. Purpose of this letter', blocks: [p(purpose)] },
      { heading: '2. Nature of the concern', blocks: [nature] },
      { heading: '3. Details', blocks: [{ type: 'table', head: ['Item', 'Detail'], rows: details }] },
      { heading: '4. Your opportunity to respond', blocks: [p(respond)] },
      { heading: '5. Expected improvement', blocks: [p('With immediate effect, the Company requires you to:'), { type: 'bullets', items: expectations }, p(progress)] },
      { heading: '6. Consequences of non-improvement', blocks: [consequence] },
      { heading: '7. Duration', blocks: [p(`This warning will remain on your personnel file for ${Number(letter.months)} months from the date of this letter, after which it will be disregarded if there is no further concern.`)] },
      { heading: '8. Acknowledgement', blocks: [p('Please sign the copy of this letter to confirm you have received it. Signing confirms receipt only and does not mean you agree with its contents.')] },
    ],
    closing: 'Yours sincerely,',
    signName: val('sign_name'),
    signTitle: val('sign_title'),
    cc: 'cc: Personnel file',
    // Update 59: the Director's signature (null until he has signed: the page then shows the place for it)
    directorSignature: letter.directorSignature || null,
    // the employee's acknowledgement of receipt (Update 59): the day the letter was received, a place for the employee's signature (drawn in the
    // portal, or signed by hand on a printed copy) and the day they acknowledged it, which may be a later day than the day they received it.
    // A word is kept with what follows it (a no-break space), so a line never ends with "on" or a blank on its own.
    ack: {
      heading: 'Employee acknowledgement of receipt',
      intro: [{ text: `I, ${who}, acknowledge that I have received this letter on\u00a0${receivedText.replace(/ /g, '\u00a0')}.` }],
      signLabel: 'Signature:',
      signature: letter.memberSignature || null,
      dateLabel: 'Date acknowledged:',
      acknowledged: Boolean(letter.memberSignature),
      date: letter.acknowledgedOn ? longDate(letter.acknowledgedOn).replace(/ /g, '\u00a0') : blank(14),
      decline: [{ text: 'If the employee declines to sign: ', italic: true }, { text: `Delivered in the presence\u00a0of\u00a0${blank(14)} on\u00a0${blank(10)}. Witness\u00a0signature:\u00a0${blank(18)}`, italic: true }],
    },
    issued: `Issued electronically through the staff portal on ${longDate(letter.letterDate)}.`,
    fileName: `${['Warning-letter', formatRef(letter.refYear, letter.refNo).replace(/\//g, '-'), who.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '')].filter(Boolean).join('-')}.pdf`,
  }
}

// ---- what the person is told when the database says no --------------------------------------------------------------------------
export const LETTER_NEEDS_UPDATE = 'This needs update 55 in the database: run supabase/update-55-migration.sql first.'
// Update 59: the new code was put up before update 59 was run. Without this, the missing columns would be reported with the sentence above, which sends the person to a file that was run long ago.
export const SIGNING_NEEDS_UPDATE = 'Signing letters needs update 59 in the database: run supabase/update-59-migration.sql first.'
const SIGNING_PARTS = /director_signature|director_signed|member_signature|received_on|acknowledged_on|acknowledged_at|sign_warning_letter|acknowledge_warning_letter/i
// The database's own sentences are already plain; only the field names inside them are swapped for the words on the form.
const FIELD_KEYS = Object.keys(FIELD_NAME).sort((a, b) => b.length - a.length)
const withFieldNames = (text) => text.replace(new RegExp(`\\b(${FIELD_KEYS.join('|')})\\b`, 'g'), (key) => FIELD_NAME[key])
export function letterErrorMessage(error, fallback = 'The letter could not be saved. Please try again.') {
  if (!error) return ''
  const text = String(error.message || '')
  if (SIGNING_PARTS.test(text) && (['PGRST202', 'PGRST204', '42703', '42883'].includes(error.code) || /schema cache|does not exist|could not find/i.test(text))) return SIGNING_NEEDS_UPDATE
  if (error.code === 'PGRST205' || error.code === '42P01' || (/warning_letters/i.test(text) && /schema cache|does not exist|relation/i.test(text))) return LETTER_NEEDS_UPDATE
  if (error.code === '42501' || /row-level security|permission denied/i.test(text)) return 'Only the Director can issue a warning letter.'
  if (error.code === '23505' || /warning_letters_ref_unique|duplicate key/i.test(text)) return 'Another letter was issued at the same moment. Please try again.'
  if (/^(Only the Director|You cannot issue|This person already|Choose who|That person is not|Please sign in|Say why|Please keep the reason|This letter is already|A warning letter cannot|Sign the letter|The signature could not|A signature on|This letter has been withdrawn|This letter is not addressed|This letter does not exist|You have already acknowledged|Choose the date|The date cannot)/.test(text)) return text
  if (/^(The warning|The nature|The part |The date |The choice |The days |The review date|Tick at least|Choose )/.test(text) || /is missing|cannot be in the future/.test(text)) return withFieldNames(text)
  return fallback
}
