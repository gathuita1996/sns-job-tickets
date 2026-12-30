// Emails a warning letter to the member it is for, with the letter attached as a PDF, and writes down what happened (Update 55).
// Written as a plain function of (request, deps) so it can be tested against pretend versions of Resend and the database; the Netlify
// function (netlify/functions/warning-letter-email.mjs) only passes the real ones in.
//
//   POST { letterId }   email that letter to its member            (the Director only)
//
// What it checks, in this order: someone is signed in; they are the Director; the letter exists and has not been withdrawn; the member's
// account still exists and has an email address. The PDF is built here from the stored words (the same code the portal uses), so the file in
// the email is exactly the file in the portal, and the browser cannot send anything else. The result (when it went and to whom, or why it
// did not) is written on the letter, and the Director sees it, with a "Send the email again" when it failed.
import { mapWarningLetter } from '../../src/lib/mappers.js'
import { buildLetterFile } from '../../src/lib/letterFile.js'
import { LEVEL_NAME, firstNameOf, longDate, DAYS_RANGE } from '../../src/lib/warningLetter.js'
import { COMPANY } from '../../src/lib/codeOfConduct.js'
import { eatDateKey } from '../../src/lib/eat.js'
import { readAlertConfig, EMAIL_ADDRESS } from './alertConfig.mjs'
import { supabaseApi } from './supabaseRest.mjs'
import { sendEmail, AlertError } from './lateAlert.mjs'

// Netlify stops a function after 10 seconds, so every call has a short limit of its own and the retries wait only briefly
export const REQUEST_TIMEOUT_MS = 3500
const RETRY_WAIT_MS = 300
const clean = (value) => String(value == null ? '' : value).trim()

const fail = (reason, message, extra = {}) => ({ ok: false, reason, message, ...extra })
function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } })
}
function bearerToken(request) {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '')
  return m ? m[1] : ''
}

export function readLetterEmailConfig(env = {}) {
  const c = readAlertConfig(env)
  c.anonKey = clean(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY)
  c.missing = [['supabaseUrl', 'SUPABASE_URL'], ['anonKey', 'SUPABASE_ANON_KEY'], ['serviceKey', 'SUPABASE_SERVICE_ROLE_KEY'], ['resendKey', 'RESEND_API_KEY']]
    .filter(([key]) => !c[key]).map(([, name]) => name)
  return c
}

// In words the Director can act on: what Resend said, when it is something the Director can fix
export function explainEmailFailure(message) {
  const text = String(message || '')
  if (/verify a domain|only send testing emails|not verified|domain is not/i.test(text)) {
    return 'The email was not sent: Resend only delivers to the account owner until your own domain is verified. Verify the domain in Resend, put an address on it in ALERT_EMAIL_FROM, then send again (see EMAIL-ALERT-SETUP.md).'
  }
  if (/API key is invalid|restricted_api_key|Resend answered 401/i.test(text)) {
    return 'The email was not sent: Resend did not accept the API key (RESEND_API_KEY). Check it in Netlify, then send again.'
  }
  if (/could not be reached/i.test(text)) return 'The email was not sent: Resend could not be reached. Please try again in a minute.'
  return text || 'The email was not sent.'
}

// The day the member is treated as having received the letter (Update 59): the day the email first went. When it has gone before, that day stands (the
// database keeps it); the first time it is today in Kenya (never before the letter's own date). The same rule is in record_warning_letter_email.
export function receivedDay(letter, now = new Date()) {
  if (letter.receivedOn) return letter.receivedOn
  const today = eatDateKey(now)
  return letter.letterDate && letter.letterDate > today ? letter.letterDate : today
}

// The message that goes with the attached letter. Short: the letter itself says everything.
//   receivedOn   the day the letter counts as received (see receivedDay): the day of this email
export function buildLetterEmail({ letter, portalUrl = '', receivedOn = '' }) {
  const c = letter.content || {}
  const days = Number(c.r_days) || DAYS_RANGE.standard
  const first = firstNameOf(letter.memberName)
  const level = LEVEL_NAME[letter.level] || 'Written warning'
  const ref = `SNS/HR/WL/${letter.refYear}/${String(letter.refNo).padStart(3, '0')}`
  // who signed: name, position, and the company when the position does not already say it
  const signature = [clean(c.sign_name), clean(c.sign_title)].filter(Boolean)
  if (!signature.some((line) => /Swahili Net Solution/i.test(line))) signature.push(COMPANY.name)
  const lines = [
    first ? `Dear ${first},` : 'Dear colleague,', '',
    `Please find attached your ${level.toLowerCase()} (reference ${ref}), dated ${longDate(letter.letterDate)}.`, '',
    (portalUrl ? `Please sign in to the staff portal (${portalUrl}), open My profile, then Warning letters, and open the letter.` : 'Please sign in to the staff portal, open My profile, then Warning letters, and open the letter.')
      + ' Below the letter you can sign it, with your finger, a pen or the mouse, and choose the date you are signing, to confirm that you have received it.'
      + (receivedOn ? ` The day you received the letter is the day of this email, ${longDate(receivedOn)}.` : ''), '',
    `Signing confirms receipt only. It does not mean that you agree with the letter. If you disagree, you may submit a written response within ${days} ${days === 1 ? 'day' : 'days'} of receiving the letter.`, '',
    'This message and the letter are private and confidential.', '',
    ...signature, '',
    `Ukunda Diani, Kwale County, Kenya | ${COMPANY.phones[0]} | ${COMPANY.email}`,
  ].filter((line, i, all) => line !== '' || (i > 0 && all[i - 1] !== ''))
  return { subject: `${level}: ${ref} (private and confidential)`, text: lines.join('\n') + '\n' }
}

export async function handleLetterEmail(request, deps) {
  const log = deps.log || ((...args) => console.error(...args))
  const cfg = readLetterEmailConfig(deps.env || {})
  if (request.method !== 'POST') return reply(405, fail('bad_request', 'That kind of request is not used here.'))
  const jwt = bearerToken(request)
  if (!jwt) return reply(401, fail('unauthorized', 'Please sign in again.'))
  if (!cfg.supabaseUrl || !cfg.anonKey) return reply(503, fail('not_configured', 'Emailing letters is not set up yet.', { missing: cfg.missing }))

  const withTimeout = (url, init = {}) => deps.fetch(url, init.signal ? init : { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  const db = supabaseApi({ url: cfg.supabaseUrl, anonKey: cfg.anonKey, serviceKey: cfg.serviceKey, fetch: withTimeout })
  const who = await db.getUser(jwt)
  if (who.unreachable) return reply(503, fail('server_error', 'The database could not be reached. Please try again.'))
  if (!who.user) return reply(401, fail('unauthorized', 'Please sign in again.'))
  const director = await db.isDirector(jwt)
  if (director == null) return reply(503, fail('server_error', 'The database could not be reached. Please try again.'))
  if (director !== true) return reply(403, fail('not_allowed', 'Only the Director can send a warning letter.'))
  if (cfg.missing.length > 0) return reply(503, fail('not_configured', 'Emailing letters is not set up yet.', { missing: cfg.missing }))

  let body
  try { body = await request.json() } catch { body = null }
  const letterId = Number(body && body.letterId)
  if (!Number.isInteger(letterId) || letterId <= 0) return reply(400, fail('bad_request', 'Which letter? The request did not say.'))

  const found = await db.serviceGet(`warning_letters?id=eq.${letterId}&select=*`)
  if (found.unreachable || !found.ok || !Array.isArray(found.data)) return reply(503, fail('server_error', 'The letter could not be read. Please try again.'))
  if (!found.data[0]) return reply(404, fail('letter_not_found', 'That letter was not found.'))
  const letter = mapWarningLetter(found.data[0])
  if (letter.withdrawnAt) return reply(409, fail('withdrawn', 'This letter has been withdrawn, so it is not sent.'))

  // where it goes: the member's email address as it is now in the app
  // (update 59: a successful send also says which day it was, which becomes the day the letter was received; the database keeps the first one)
  const record = (to, error, receivedOn) => db.serviceRpc('record_warning_letter_email', { p_id: letter.id, p_to: to || '', p_error: error || null, ...(receivedOn ? { p_received_on: receivedOn } : {}) })
  if (!letter.memberId) {
    const message = 'This person\'s account no longer exists, so there is nobody to email.'
    await record('', message)
    return reply(409, fail('no_member', message))
  }
  const who2 = await db.serviceGet(`profiles?id=in.(${letter.memberId},${who.user.id})&select=id,email,full_name`)
  if (who2.unreachable || !who2.ok || !Array.isArray(who2.data)) return reply(503, fail('server_error', 'The member\'s details could not be read. Please try again.'))
  const member = who2.data.find((p) => String(p.id) === String(letter.memberId))
  const me = who2.data.find((p) => String(p.id) === String(who.user.id))
  const to = clean(member && member.email)
  if (!to || !EMAIL_ADDRESS.test(to)) {
    const message = 'This member has no email address on their account, so the letter could not be emailed. It is still in the portal.'
    await record('', message)
    return reply(422, fail('no_email', message))
  }

  // the letter, built here from what is stored; the day it is received (the day of this email, the first time) is filled in on it, so the copy in the
  // email already says when it was received
  const receivedOn = receivedDay(letter, new Date((deps.now || Date.now)()))
  let file
  try { file = buildLetterFile({ ...letter, receivedOn }) } catch (error) {
    log('warning-letter-email: the PDF could not be built', letter.id, String((error && error.message) || error).slice(0, 200))
    return reply(500, fail('pdf_failed', 'The letter could not be prepared for the email. It is still in the portal.'))
  }
  const message = buildLetterEmail({ letter, portalUrl: cfg.appUrl, receivedOn })
  const replyTo = me && EMAIL_ADDRESS.test(clean(me.email)) ? clean(me.email) : undefined

  try {
    const sent = await sendEmail({
      key: cfg.resendKey, from: cfg.from, to: [to], subject: message.subject, text: message.text,
      attachments: [{ filename: file.fileName, content: Buffer.from(file.bytes).toString('base64') }],
      replyTo, userAgent: 'sns-job-cards/warning-letter',
      idempotencyKey: `warning-letter-${letter.id}-${letter.emailAttempts + 1}`,
      fetch: withTimeout, sleep: deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, RETRY_WAIT_MS)))),
    })
    const recorded = await record(to, null, receivedOn)
    if (!recorded.ok) log('warning-letter-email: could not write down the result', letter.id, recorded.status)
    return reply(200, { ok: true, to, duplicate: Boolean(sent.duplicate), emailedAt: new Date((deps.now || Date.now)()).toISOString() })
  } catch (error) {
    const text = explainEmailFailure(error instanceof AlertError ? error.message : 'The email was not sent.')
    log('warning-letter-email: not sent', letter.id, String((error && error.message) || error).slice(0, 200))
    await record(to, text)
    return reply(502, fail('email_failed', text, { to }))
  }
}
