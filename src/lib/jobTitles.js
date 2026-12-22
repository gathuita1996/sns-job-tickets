// Job titles (Update 57). Every member has one, chosen from one shared list when they sign up or fill in their profile. The list starts with the four
// titles the company has; "Other" lets a person type a title that is not there, and that title is added to the list for the next person to sign up (the
// database does the adding: the trigger job_title_rules in supabase/update-57-migration.sql). The rules for a typed title are the same here and there, so a
// title the form lets through is never refused by the database; the tests compare the two.
//
//   STANDARD_JOB_TITLES   the four the company started with, in the order the company gave them (also what is offered when the list cannot be read)
//   RESERVED_JOB_TITLES   "Managing Director": nobody is offered it, and only the Director (employee number SNS001) can have it
//   DEPARTMENT_JOB_TITLE  the title that goes with a department, which the sign-up form chooses first (the person can still change it)
export const STANDARD_JOB_TITLES = [
  'ICT Support & Network Officer',
  'Office Administrator / Secretary',
  'Fiber Technician',
  'Sales & Marketing Representative',
]
export const RESERVED_JOB_TITLES = ['Managing Director']
export const DEPARTMENT_JOB_TITLE = { sales: 'Sales & Marketing Representative', technical: 'Fiber Technician' }
export const JOB_TITLE_OTHER = 'Other'
export const JOB_TITLE_LIMITS = { min: 3, max: 60, list: 60 }
export const JOB_TITLE_BLANK = 'Choose your job title, or choose Other and type it.'

// one line, single spaces
export const tidyTitle = (text) => String(text == null ? '' : text).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')
const keyOf = (text) => tidyTitle(text).toLowerCase()
export const sameTitle = (a, b) => keyOf(a) !== '' && keyOf(a) === keyOf(b)
export const isReservedTitle = (text) => RESERVED_JOB_TITLES.some((r) => sameTitle(r, text))

// A title typed after choosing "Other" -> { ok, value, error }. The same rules as the trigger in the database: 3 to 60 characters, starting with a letter,
// with letters, numbers, spaces and & / , . ( ) ' - in it, at least two letters, and not the reserved title. A title with only small letters gets a capital
// letter on each word in the database ("customer care officer" becomes "Customer Care Officer"); the form shows what was typed.
export function checkJobTitle(text) {
  const value = tidyTitle(text)
  if (value === '') return { ok: false, value, error: JOB_TITLE_BLANK }
  if (value.length < JOB_TITLE_LIMITS.min) return { ok: false, value, error: `The job title is too short (${JOB_TITLE_LIMITS.min} letters at least).` }
  if (value.length > JOB_TITLE_LIMITS.max) return { ok: false, value, error: `The job title is too long (${JOB_TITLE_LIMITS.max} letters at most).` }
  if (!/^[A-Za-z][A-Za-z0-9 &/,.()'-]*$/.test(value) || !/[A-Za-z].*[A-Za-z]/.test(value)) {
    return { ok: false, value, error: 'Use letters, numbers, spaces and the signs & / , . ( ) - in the job title.' }
  }
  if (isReservedTitle(value)) return { ok: false, value, error: 'That job title is only for the Managing Director. Choose another one.' }
  if (sameTitle(value, JOB_TITLE_OTHER)) return { ok: false, value, error: 'Type the job title itself, not the word "Other".' }
  return { ok: true, value, error: '' }
}

// The words to show under the box when the title cannot be saved, and '' when it can. A title of the list (or one of `allowed`, the titles this one
// person may also hold) is always fine; anything else is a title typed after choosing Other and has to pass checkJobTitle.
export function titleProblem(value, choices, allowed) {
  const t = tidyTitle(value)
  if (t === '') return JOB_TITLE_BLANK
  if ([...(choices || []), ...(allowed || [])].some((c) => sameTitle(c, t))) return ''
  return checkJobTitle(t).error
}

// The list the database gave (rows { title } or plain words) -> the titles to offer: no repeats (capitals do not matter), nothing reserved, the four
// standard ones first and in their own order, then the others in the order they were added. When nothing could be read, the four standard titles.
export function titleChoices(rows) {
  const given = (Array.isArray(rows) ? rows : []).map((r) => (r && typeof r === 'object' ? r.title : r)).map(tidyTitle).filter(Boolean)
  const out = []
  const add = (t) => { if (t && !isReservedTitle(t) && !out.some((o) => sameTitle(o, t))) out.push(t) }
  for (const std of STANDARD_JOB_TITLES) add(std)
  for (const t of given) add(t)
  return out
}

// the title to choose first for somebody who has just picked a department ('' for a department with no standard title)
export const defaultTitleFor = (department) => DEPARTMENT_JOB_TITLE[department] || ''

// What the choice box and the box for "Other" show for a title that is already set:
//   { choice, other }   choice: a title of the list (as the list spells it), JOB_TITLE_OTHER, or '' when there is none yet; other: what the typing box holds
// A title that is not in the list (one typed before this update) shows as Other with the title in the box. The reserved title is shown as itself.
export function titleSelection(title, choices) {
  const t = tidyTitle(title)
  if (t === '') return { choice: '', other: '' }
  const listed = (choices || []).find((c) => sameTitle(c, t))
  if (listed) return { choice: listed, other: '' }
  return { choice: JOB_TITLE_OTHER, other: t }
}

// the choice box and the typing box -> the title to save ('' while nothing is chosen or typed)
export function titleFromSelection(choice, other) {
  if (!choice) return ''
  return choice === JOB_TITLE_OTHER ? tidyTitle(other) : tidyTitle(choice)
}
