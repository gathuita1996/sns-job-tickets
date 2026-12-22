// Communications (Update 56): the papers the company sends to its people. Everything that is plain logic is here, so that it can be tested without a
// screen or a database:
//   * the seven kinds (the six official ones, which only the Director sends, and news and updates, which any admin can post), their names,
//     their reference codes and who may send them;
//   * the limits and the checking of a paper (the database has the same rules in supabase/update-56-migration.sql; the tests compare the two);
//   * the words of a paper as a letter's model for the page (composeCommunication), which letterLayout.js puts on the company letterhead;
//   * the list a person reads (feedItems): the papers sent to them, with the warning letters among the official letters, what is unread and
//     how many there are of each kind.
import { asShown, departmentName, firstNameOf, firstUnprintable, isPrintable, lettersIn, longDate, tidy } from './warningLetter.js'
import { photoProblem } from './newsPhoto.js'

export const TEMPLATE_VERSION = '2026-12-22'

// ---- the kinds ---------------------------------------------------------------------------------------------------------------------
export const KINDS = ['letter', 'memo', 'notice', 'circular', 'directive', 'document', 'news']
export const FORMAL_KINDS = ['letter', 'memo', 'notice', 'circular', 'directive', 'document']          // printed on the letterhead; the Director sends them
export const isFormal = (kind) => FORMAL_KINDS.includes(kind)
export const KIND_LABEL = {
  letter: 'Official letter', memo: 'Internal memo', notice: 'Notice or announcement', circular: 'Circular', directive: 'Management directive',
  document: 'Other official document', news: 'News and update',
}
export const KIND_PLURAL = {
  letter: 'Official letters', memo: 'Internal memos', notice: 'Notices and announcements', circular: 'Circulars', directive: 'Management directives',
  document: 'Other official documents', news: 'News and updates',
}
// the short names on the tabs of the portal
export const KIND_TAB = {
  letter: 'Letters', memo: 'Memos', notice: 'Notices', circular: 'Circulars', directive: 'Directives', document: 'Documents', news: 'News & updates',
}
export const KIND_HINT = {
  letter: 'A letter written to one person.',
  memo: 'An internal memo, to everyone, a department or chosen people.',
  notice: 'A notice or an announcement.',
  circular: 'A circular for everyone or for a department.',
  directive: 'An instruction from management.',
  document: 'Any other official document.',
  news: 'A short piece of news or an update, without a letterhead.',
}
// the reference code: SNS/MEMO/2026/001 (news has no number)
export const KIND_CODE = { letter: 'LET', memo: 'MEMO', notice: 'NOT', circular: 'CIR', directive: 'DIR', document: 'DOC' }
// the heading in the middle of the page (a letter has none: it has "Dear …" and "RE: …")
export const KIND_HEADING = { memo: 'INTERNAL MEMO', notice: 'NOTICE', circular: 'CIRCULAR', directive: 'MANAGEMENT DIRECTIVE', document: 'OFFICIAL DOCUMENT' }
// who signs, in the papers that are not letters, in the line "From"
export const SHOWS_FROM = ['memo', 'circular', 'directive']

export const AUDIENCES = ['all', 'department', 'members']
export const AUDIENCE_LABEL = { all: 'All staff', department: 'A department', members: 'Chosen people' }
export const DEPARTMENTS = ['sales', 'technical', 'admin']

// the limits (the database has the same numbers in communication_clean)
export const COMM_LIMITS = { title: 150, title_min: 3, body: 8000, lines: 150, sign_name: 60, sign_title: 80, reason: 300, reason_min: 5 }

// what a person may send: the Director every kind, any other admin the news, nobody else anything
export const kindsFor = (user) => (user && user.isDirector ? KINDS : user && user.role === 'admin' ? ['news'] : [])
export const canSend = (user, kind) => kindsFor(user).includes(kind)

export const formatCommRef = (kind, year, no) => (KIND_CODE[kind] ? `SNS/${KIND_CODE[kind]}/${year}/${no == null ? '###' : String(no).padStart(3, '0')}` : '')

// ---- the words ---------------------------------------------------------------------------------------------------------------------
// The message as the database keeps it: line breaks as \n, no spaces at the start or the end of a line, no more than one blank line in a row, and
// nothing blank at either end. (communication_clean does the same; the tests send both the same text.)
export function normalizeBody(text) {
  let b = String(text == null ? '' : text).replace(/\r\n?/g, '\n')
  b = b.replace(/[ \t]+(\n|$)/g, '$1')
  b = b.replace(/(^|\n)[ \t]+/g, '$1')
  b = b.replace(/\n{3,}/g, '\n\n')
  b = b.replace(/^\n+|\n+$/g, '')
  return b
}
export const bodyLines = (body) => (body === '' ? 0 : body.split('\n').length)

// The message as blocks of the page: a blank line starts a new paragraph, a line break inside one stays a line break, lines that begin with "- " (or
// "* " or "•") are a bulleted list, and lines that begin with "1. " (or "1)") are a numbered list.
const BULLET = /^(?:[-*\u2022])\s+(.*)$/
const NUMBER = /^\d{1,3}[.)]\s+(.*)$/
export function bodyBlocks(body) {
  const blocks = []
  let lines = null
  const flush = () => { if (lines && lines.length) blocks.push({ type: 'lines', lines }); lines = null }
  let list = null
  const endList = () => { list = null }
  for (const raw of String(body == null ? '' : body).split('\n')) {
    if (raw === '') { flush(); endList(); continue }
    const bullet = raw.match(BULLET), number = raw.match(NUMBER)
    if (bullet || number) {
      flush()
      const type = bullet ? 'bullets' : 'numbered'
      const text = (bullet || number)[1]
      if (list && list.type === type) list.items.push(text)
      else { list = { type, items: [text] }; blocks.push(list) }
    } else {
      endList()
      if (!lines) lines = []
      lines.push(raw)
    }
  }
  flush()
  return blocks
}
// ---- checking a paper --------------------------------------------------------------------------------------------------------------
// f: { kind, title, body, audience, department, members: [ids], signName, signTitle, photo }      me: the signed-in person's id
//   photo (Update 57): a piece of news can have one picture, as "data:image/jpeg;base64,..." (newsPhoto.js); it is optional, and no other kind has one
// -> { errors: { field: sentence }, clean: { kind, title, body, audience, department, members, signName, signTitle, photo } }
export function validateCommunication(f, { me } = {}) {
  const errors = {}
  const kind = f.kind
  const formal = isFormal(kind)
  if (!KINDS.includes(kind)) errors.kind = 'Choose what you are sending.'
  const title = tidy(f.title)
  const body = normalizeBody(f.body)
  if (!title) errors.title = 'Write the subject.'
  else if (lettersIn(title) < COMM_LIMITS.title_min) errors.title = `The subject is too short (${COMM_LIMITS.title_min} letters at least).`
  else if (lettersIn(title) > COMM_LIMITS.title) errors.title = `The subject is too long (${COMM_LIMITS.title} letters at most).`
  else if (formal && firstUnprintable(title)) errors.title = 'The subject has a character that cannot be printed in the paper.'
  else if (!formal && /[\u0001-\u001f\u007f]/.test(title)) errors.title = 'The news has a character that cannot be shown.'
  if (body === '') errors.body = 'Write the message.'
  else if (lettersIn(body) > COMM_LIMITS.body) errors.body = `The message is too long (${COMM_LIMITS.body} letters at most).`
  else if (bodyLines(body) > COMM_LIMITS.lines) errors.body = `The message has too many lines (${COMM_LIMITS.lines} at most).`
  else if (formal ? Array.from(body).some((ch) => ch !== '\n' && !isPrintable(ch.codePointAt(0))) : /[\u0001-\u0009\u000b-\u001f\u007f]/.test(body)) {
    errors.body = formal ? 'The message has a character that cannot be printed in the paper.' : 'The news has a character that cannot be shown.'
  }

  let signName = '', signTitle = ''
  if (formal) {
    signName = tidy(f.signName); signTitle = tidy(f.signTitle)
    if (!signName) errors.signName = 'Write the name of the person who signs.'
    else if (lettersIn(signName) > COMM_LIMITS.sign_name) errors.signName = `The name is too long (${COMM_LIMITS.sign_name} letters at most).`
    else if (firstUnprintable(signName)) errors.signName = 'The signature has a character that cannot be printed in the paper.'
    if (!signTitle) errors.signTitle = 'Write the title of the person who signs.'
    else if (lettersIn(signTitle) > COMM_LIMITS.sign_title) errors.signTitle = `The title is too long (${COMM_LIMITS.sign_title} letters at most).`
    else if (firstUnprintable(signTitle)) errors.signTitle = 'The signature has a character that cannot be printed in the paper.'
  }

  let photo = null
  if (kind === 'news' && f.photo) {
    const problem = photoProblem(f.photo)
    if (problem) errors.photo = problem
    else photo = f.photo
  }

  const audience = f.audience
  const members = Array.from(new Set((f.members || []).filter(Boolean)))
  let department = null
  if (!AUDIENCES.includes(audience)) errors.audience = 'Choose who it is for.'
  else if (kind === 'letter' && audience !== 'members') errors.audience = 'An official letter is written to one person.'
  else if (audience === 'department') {
    if (!DEPARTMENTS.includes(f.department)) errors.audience = 'Choose the department.'
    else department = f.department
  } else if (audience === 'members') {
    if (members.length === 0) errors.audience = 'Choose who it is for.'
    else if (me && members.includes(me)) errors.audience = 'You cannot send a paper to yourself.'
    else if (kind === 'letter' && members.length !== 1) errors.audience = 'An official letter is written to one person.'
  }
  return {
    errors,
    clean: { kind, title, body, audience, department, members: audience === 'members' ? members : [], signName, signTitle, photo },
  }
}

// what the form sends to issue_communication
//   p_photo (Update 57) is only sent when the news has a photo, so everything else is sent exactly as before and works whether or not update 57 is in the database yet
export function issueParams(clean) {
  return {
    p_kind: clean.kind, p_title: clean.title, p_body: clean.body, p_audience: clean.audience, p_department: clean.department,
    p_members: clean.audience === 'members' ? clean.members : null,
    p_sign_name: isFormal(clean.kind) ? clean.signName : null, p_sign_title: isFormal(clean.kind) ? clean.signTitle : null,
    ...(clean.kind === 'news' && clean.photo ? { p_photo: clean.photo } : {}),
  }
}

// who a paper is addressed to, as the database writes it (communication_issue): the person for a letter, everybody, a department, or the names
export function addresseeOf({ kind, audience, department, people }) {
  if (kind === 'letter' && people.length === 1) {
    const p = people[0]
    const dept = departmentName(p.department) || 'Admin'
    return `${asShown(p.fullName, 80)}\n${tidy(p.title) ? `${tidy(p.title)}, ` : ''}${dept} Department`
  }
  if (audience === 'all') return 'All staff'
  if (audience === 'department') return `All staff, ${departmentName(department) || 'Admin'} Department`
  const names = people.map((p) => asShown(p.fullName, 80)).sort((a, b) => a.localeCompare(b))
  return people.length <= 4 ? names.join(', ') : `Selected staff (${people.length} people)`
}

// ---- the paper as a page -----------------------------------------------------------------------------------------------------------
// comm: a paper as the app reads it (mapCommunication) -- or, while it is being written, the same shape with `blanks` set
// -> the model letterLayout.js lays out (the same shape as composeLetter's)
export function composeCommunication(comm, { blanks = false } = {}) {
  const kind = comm.kind
  const subject = tidy(comm.title) || (blanks ? '{Subject}' : '')
  const body = comm.body || ''
  const blocks = bodyBlocks(body)
  if (blocks.length === 0 && blanks) blocks.push({ type: 'lines', lines: ['{Message}'] })
  const date = longDate(comm.letterDate)
  const ref = formatCommRef(kind, comm.refYear, comm.refNo)
  const signName = tidy(comm.signName) || (blanks ? '{Name}' : '')
  const signTitle = tidy(comm.signTitle) || (blanks ? '{Position}' : '')
  const to = String(comm.addressee || '').split('\n').map(tidy).filter(Boolean)
  const base = {
    ref, date, signName, signTitle,
    issued: `Issued electronically through the staff portal on ${date}.`,
    fileName: `${[KIND_LABEL[kind].replace(/[^A-Za-z0-9]+/g, '-'), ref.replace(/\//g, '-'), subject.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '')].filter(Boolean).join('-')}.pdf`,
  }
  if (kind === 'letter') {
    const first = firstNameOf(to[0] || '')
    return {
      ...base,
      addressee: to.length ? to : (blanks ? ['{Recipient}'] : []),
      salutation: `Dear ${first || (blanks ? '{Name}' : '')},`,
      subject: `RE: ${subject.toUpperCase()}`,
      sections: [{ heading: '', blocks }],
      closing: 'Yours sincerely,',
    }
  }
  const rows = [['To', to.join(', ') || (blanks ? '{Recipients}' : '')]]
  if (SHOWS_FROM.includes(kind)) rows.push(['From', [signName, signTitle].filter(Boolean).join(', ')])
  rows.push(['Subject', subject])
  return {
    ...base,
    title: KIND_HEADING[kind] || 'OFFICIAL DOCUMENT',
    sections: [{ heading: '', blocks: [{ type: 'kv', rows, rule: true }, ...blocks] }],
  }
}

// ---- what the person is told when the database says no ------------------------------------------------------------------------------
export const COMM_NEEDS_UPDATE = 'This needs update 56 in the database: run supabase/update-56-migration.sql first.'
export const PHOTO_NEEDS_UPDATE = 'A photo needs update 57 in the database: run supabase/update-57-migration.sql first. (Until then the news can be posted without the photo.)'
//   photo: true when the paper being sent has a photo (a database without update 57 cannot take it, and the sentence says so)
export function communicationErrorMessage(error, fallback = 'It could not be sent. Please try again.', { photo = false } = {}) {
  if (!error) return ''
  const text = String(error.message || '')
  if (error.code === 'PGRST202' || error.code === 'PGRST205' || error.code === '42P01' || error.code === '42883'
    || (/issue_communication|communications|communication_recipients|communication_photos/i.test(text) && /schema cache|does not exist|relation|function/i.test(text))) return photo ? PHOTO_NEEDS_UPDATE : COMM_NEEDS_UPDATE
  if (error.code === '42501' || /row-level security|permission denied/i.test(text)) return 'You are not allowed to send this kind of paper.'
  if (error.code === '23505' || /communications_ref_unique|duplicate key/i.test(text)) return 'Another paper was sent at the same moment. Please try again.'
  if (/^(Only the Director|Only an admin|Only news|Please sign in|Choose |Write |The subject|The message|The news|The photo|The signature|The name|The title|An official letter|You cannot send|That person|There is nobody|Say why|Please keep the reason|This paper|A department)/.test(text)) return text
  return fallback
}

// ---- the list a person reads ----------------------------------------------------------------------------------------------------------
// communications  the papers the person can read (mapCommunication)       recipients  the rows they can read (mapCommunicationRecipient)
// letters         the warning letters to show among the official letters   meId        the signed-in person
// -> newest first: { key, source: 'communication' | 'warning', id, kind, tag, title, ref, date, issuedAt, from, toMe, unread, withdrawn, readBy, sentTo, item }
export function feedItems({ communications = [], recipients = [], letters = [], meId = null }) {
  const mine = new Map(recipients.filter((r) => r.memberId === meId).map((r) => [r.communicationId, r]))
  const readBy = new Map(), total = new Map()
  for (const r of recipients) {
    total.set(r.communicationId, (total.get(r.communicationId) || 0) + 1)
    if (r.viewedAt) readBy.set(r.communicationId, (readBy.get(r.communicationId) || 0) + 1)
  }
  const items = communications.map((c) => {
    const row = mine.get(c.id)
    return {
      key: `c${c.id}`, source: 'communication', id: c.id, kind: c.kind, tag: '', title: c.title, ref: formatCommRef(c.kind, c.refYear, c.refNo), date: c.letterDate, issuedAt: c.issuedAt,
      from: c.issuedByName, toMe: Boolean(row), unread: Boolean(row) && !row.viewedAt && !c.withdrawnAt, withdrawn: Boolean(c.withdrawnAt),
      readBy: readBy.get(c.id) || 0, sentTo: total.get(c.id) || c.recipientCount || 0, item: c,
    }
  })
  for (const l of letters) {
    items.push({
      key: `w${l.id}`, source: 'warning', id: l.id, kind: 'letter', tag: 'Warning letter', title: warningTitle(l), ref: `SNS/HR/WL/${l.refYear}/${String(l.refNo).padStart(3, '0')}`,
      date: l.letterDate, issuedAt: l.issuedAt, from: 'Director', toMe: l.memberId === meId, unread: l.memberId === meId && !l.viewedAt && !l.withdrawnAt, withdrawn: Boolean(l.withdrawnAt),
      readBy: l.viewedAt ? 1 : 0, sentTo: 1, item: l,
    })
  }
  return items.sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || '') || b.id - a.id)
}
const LEVEL_TITLE = { 1: 'First written warning', 2: 'Second written warning', 3: 'Final written warning' }
const NATURE_TITLE = { attendance: 'Attendance / punctuality', performance: 'Performance', misconduct: 'Misconduct', insubordination: 'Insubordination' }
const warningTitle = (l) => `${LEVEL_TITLE[l.level] || 'Warning letter'}${NATURE_TITLE[l.nature] ? ` \u2013 ${NATURE_TITLE[l.nature]}` : ''}`

// how many of each kind the person has (withdrawn papers are listed but do not count as new)
export function countKinds(items) {
  const out = { all: items.length, unread: items.filter((i) => i.unread).length }
  for (const k of KINDS) out[k] = items.filter((i) => i.kind === k).length
  out.unreadBy = {}
  for (const k of KINDS) out.unreadBy[k] = items.filter((i) => i.kind === k && i.unread).length
  return out
}
export const itemsOfKind = (items, kind) => (kind === 'all' ? items : kind === 'unread' ? items.filter((i) => i.unread) : items.filter((i) => i.kind === kind))
