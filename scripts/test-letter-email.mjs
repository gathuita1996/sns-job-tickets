// Update 55: emailing a warning letter to the member (netlify/functions/warning-letter-email.mjs, with its code in netlify/lib/warningLetterEmail.mjs)
// and the screen's side of it (src/lib/letterApi.js).
// Plain logic and pretend servers only (no real database, no real Resend, no network):
//   * who may ask (someone signed in, and only the Director), what is refused and in what order, nothing sent and nothing written for a refusal
//   * the email itself: who it goes to (the member's address as it is now in the app), the subject, the short text, the reply-to, and the PDF attached,
//     which is byte for byte the file the portal makes
//   * what is written on the letter afterwards: when and to whom it went, or why it did not (with what to fix), and the number of tries
//   * Resend's answers: a passing hiccup is tried again (once, with the same idempotency key), a real failure is reported in words the Director can act
//     on, a repeat is harmless, and no secret ever reaches a response, a log line or the letter
//   * the screen's call: signed-in token, the answer in plain words, never an exception
//   * (Update 58) the words on the screen when the email did not go: every sentence said once, and advice that fits what happened
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { COMPANY } from '../src/lib/codeOfConduct.js'
import { SIGNATORY, validateLetter } from '../src/lib/warningLetter.js'
import { mapWarningLetter } from '../src/lib/mappers.js'
import { buildLetterFile } from '../src/lib/letterFile.js'
import { buildLetterEmail, explainEmailFailure, handleLetterEmail, readLetterEmailConfig, receivedDay, REQUEST_TIMEOUT_MS } from '../netlify/lib/warningLetterEmail.mjs'
import { RESEND_URL } from '../netlify/lib/lateAlert.mjs'
import { DEFAULT_SENDER } from '../netlify/lib/alertConfig.mjs'
import { EMAIL_ENDPOINT, EMAIL_TIMEOUT_MS, emailNotSentText, letterEmailNotice, sendLetterEmail } from '../src/lib/letterApi.js'
import { compactSignature } from '../src/lib/signature.js'
import handler from '../netlify/functions/warning-letter-email.mjs'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')

const SUPA = 'https://proj.supabase.co'
const ANON = 'anon-key-public'
const SERVICE_KEY = 'service-key-SECRET'
const RESEND_KEY = 're_SECRET_key_123'
const ENV = { SUPABASE_URL: SUPA, SUPABASE_ANON_KEY: ANON, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, RESEND_API_KEY: RESEND_KEY, ALERT_APP_URL: 'https://snsjobcard.netlify.app' }
const SECRETS = [SERVICE_KEY, RESEND_KEY]
const NOW = new Date('2026-12-21T13:30:00Z')

// ---- people and a letter, as the database holds them ----------------------------------------------------------------------------
const PEOPLE = {
  'u-boss': { id: 'u-boss', email: 'florian@example.com', full_name: 'Florian Musau', director: true },
  'u-grace': { id: 'u-grace', email: 'grace@example.com', full_name: 'Grace Wanjiru', director: false },
  'u-tim': { id: 'u-tim', email: 'tim@example.com', full_name: 'Timothy Mwakazi', director: false },
  'u-noemail': { id: 'u-noemail', email: '', full_name: 'No Email', director: false },
  'u-bad': { id: 'u-bad', email: 'not an address', full_name: 'Bad Email', director: false },
}
const TOKENS = { 'tok-boss': 'u-boss', 'tok-grace': 'u-grace', 'tok-tim': 'u-tim' }
const CONTENT = {
  delivery: 'email', job_title: 'Network Technician', first_name: 'Timothy', issue: 'POOR ATTENDANCE / LATENESS',
  d_dates: '3 and 4 December 2026', d_place: 'Ukunda office', d_witnesses: 'Attendance register', d_raised: '8 December 2026', d_explanation: 'You said the matatu was late.', d_previous: '1 October 2026',
  r_date: '2026-12-09', r_where: 'the Ukunda office at 10:00 am', r_finding: 'inadequate', r_days: 7,
  e1: 'Arrive by 8:00 am every working day', review_date: '2027-01-20', review_by: 'Grace Wanjiru', support: ['coaching'], sign_name: SIGNATORY.name, sign_title: SIGNATORY.title,
  b_first_date: '2026-10-01', att_dates: '3 December (arrived 9:40 am)', att_not: ['notify'],
}
const letterRow = (over = {}) => {
  const check = validateLetter({ level: 2, nature: 'attendance', months: 12, content: CONTENT }, '2026-12-21')
  assert.ok(check.ok, JSON.stringify(check.errors))
  return {
    id: 5, member_id: 'u-tim', ref_year: 2026, ref_no: 7, level: 2, nature: 'attendance', months: 12, letter_date: '2026-12-21', valid_until: '2027-12-20',
    member_name: 'Timothy Mwakazi', member_department: 'technical', member_number: 'SNS-0003', content: check.content, issued_by: 'u-boss', issued_at: '2026-12-21T10:30:00+00:00',
    viewed_at: null, withdrawn_at: null, withdrawn_by: null, withdraw_reason: null, emailed_at: null, email_to: null, email_error: null, email_attempts: 0, ...over,
  }
}

// ---- pretend servers: the database and Resend, recording everything asked of them --------------------------------------------------
function world({ letters = [letterRow()], resend = [{ status: 200, body: { id: 'em_1' } }], authDown = false, recordStatus = 200, isDirectorBroken = false, profilesStatus = 200 } = {}) {
  const w = { calls: [], resendCalls: [], recorded: [], logs: [], sleeps: [], resend: [...resend] }
  const json = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
  w.fetch = async (url, init = {}) => {
    const u = String(url)
    const headers = init.headers || {}
    w.calls.push({ url: u, method: init.method || 'GET', headers, body: init.body, hasTimeout: Boolean(init.signal) })
    if (u.startsWith(RESEND_URL)) {
      w.resendCalls.push({ headers, payload: JSON.parse(init.body) })
      const next = w.resend.length > 1 ? w.resend.shift() : w.resend[0]
      if (next.throws) throw new Error('network down')
      return json(next.status, next.body)
    }
    if (u === `${SUPA}/auth/v1/user`) {
      if (authDown) throw new Error('auth down')
      const id = TOKENS[String(headers.Authorization || '').replace(/^Bearer /, '')]
      return id ? json(200, { id }) : json(401, { message: 'invalid JWT' })
    }
    if (u === `${SUPA}/rest/v1/rpc/is_director`) {
      if (isDirectorBroken) return json(500, { message: 'boom' })
      const id = TOKENS[String(headers.Authorization || '').replace(/^Bearer /, '')]
      return json(200, Boolean(PEOPLE[id] && PEOPLE[id].director))
    }
    // from here on only the server's own key may ask
    assert.ok(headers.apikey === SERVICE_KEY && headers.Authorization === `Bearer ${SERVICE_KEY}`, `a server call without the service key: ${u}`)
    const lm = u.match(/\/rest\/v1\/warning_letters\?id=eq\.(\d+)&select=\*$/)
    if (lm) return json(200, letters.filter((l) => String(l.id) === lm[1]))
    const pm = u.match(/\/rest\/v1\/profiles\?id=in\.\(([^)]*)\)&select=id,email,full_name$/)
    if (pm) return profilesStatus !== 200 ? json(profilesStatus, { message: 'boom' }) : json(200, pm[1].split(',').map((id) => PEOPLE[id]).filter(Boolean).map(({ director, ...p }) => p))
    if (u === `${SUPA}/rest/v1/rpc/record_warning_letter_email`) {
      const args = JSON.parse(init.body)
      w.recorded.push(args)
      return recordStatus === 200 ? json(200, null) : json(recordStatus, { message: 'boom' })
    }
    throw new Error(`the pretend server was asked for something unexpected: ${u}`)
  }
  w.deps = (over = {}) => ({ env: ENV, fetch: w.fetch, log: (...args) => w.logs.push(args.map(String).join(' ')), sleep: async (ms) => { w.sleeps.push(ms) }, now: () => NOW.getTime(), ...over })
  return w
}
const ask = async (w, { token = 'tok-boss', body = { letterId: 5 }, method = 'POST', env, raw, now } = {}) => {
  const headers = {}
  if (token) headers.authorization = token.startsWith('Bearer ') || token.startsWith('Token ') ? token : `Bearer ${token}`
  const request = new Request('https://snsjobcard.netlify.app/.netlify/functions/warning-letter-email', { method, headers, body: method === 'GET' ? undefined : (raw !== undefined ? raw : JSON.stringify(body)) })
  const res = await handleLetterEmail(request, w.deps({ ...(env ? { env } : {}), ...(now ? { now: () => now.getTime() } : {}) }))
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null, text }
}
const noSecrets = (w, ...more) => {
  const everything = JSON.stringify([w.logs, w.recorded, ...more])
  for (const secret of SECRETS) assert.ok(!everything.includes(secret), `a secret leaked: ${secret.slice(0, 6)}…`)
}
const nothingSent = (w) => assert.equal(w.resendCalls.length, 0, 'nothing was sent')

// ======================================================================================================================
// 1. settings
// ======================================================================================================================
await ok('the settings are the late-payment email\'s, plus the public (anon) key, and only the names of what is missing are ever reported', () => {
  assert.deepEqual(readLetterEmailConfig({}).missing, ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'RESEND_API_KEY'])
  assert.deepEqual(readLetterEmailConfig(ENV).missing, [])
  assert.deepEqual(readLetterEmailConfig({ ...ENV, SUPABASE_ANON_KEY: '' }).missing, ['SUPABASE_ANON_KEY'])
  assert.equal(readLetterEmailConfig({ ...ENV, SUPABASE_ANON_KEY: undefined, VITE_SUPABASE_ANON_KEY: ' vite-anon ' }).anonKey, 'vite-anon', 'the build\'s own variable also works')
  assert.equal(readLetterEmailConfig({ ...ENV, SUPABASE_URL: undefined, VITE_SUPABASE_URL: `${SUPA}/` }).supabaseUrl, SUPA)
  assert.equal(readLetterEmailConfig(ENV).from, DEFAULT_SENDER)
  assert.equal(readLetterEmailConfig({ ...ENV, ALERT_EMAIL_FROM: 'HR <hr@swahilinet.example>' }).from, 'HR <hr@swahilinet.example>')
  assert.equal(readLetterEmailConfig(ENV).appUrl, 'https://snsjobcard.netlify.app')
  assert.equal(readLetterEmailConfig({ ...ENV, ALERT_APP_URL: 'not a web address' }).appUrl, '')
})

// ======================================================================================================================
// 2. who may ask
// ======================================================================================================================
await ok('only POST is answered', async () => {
  const w = world()
  const r = await ask(w, { method: 'GET' })
  assert.equal(r.status, 405)
  assert.equal(w.calls.length, 0, 'not even the database was asked')
})

await ok('nobody signed in (no token, a wrong kind of token, a token the database does not know) is turned away before anything is read or sent', async () => {
  for (const token of [null, '', 'Token tok-boss', 'Bearer', 'Bearer a b', 'tok-unknown']) {
    const w = world()
    const r = await ask(w, { token })
    assert.equal(r.status, 401, String(token))
    assert.equal(r.body.reason, 'unauthorized')
    nothingSent(w); assert.equal(w.recorded.length, 0)
    assert.ok(!w.calls.some((c) => c.url.includes('warning_letters')), 'the letter was not even read')
  }
})

await ok('the sign-in server being down is a "try again" (503), not a refusal', async () => {
  const w = world({ authDown: true })
  const r = await ask(w)
  assert.equal(r.status, 503)
  assert.equal(r.body.reason, 'server_error')
  nothingSent(w)
})

await ok('an admin who is not the Director, and an ordinary member, are refused (403) and nothing is read, sent or written', async () => {
  for (const token of ['tok-grace', 'tok-tim']) {
    const w = world()
    const r = await ask(w, { token })
    assert.equal(r.status, 403, token)
    assert.deepEqual([r.body.ok, r.body.reason], [false, 'not_allowed'])
    assert.equal(r.body.message, 'Only the Director can send a warning letter.')
    nothingSent(w); assert.equal(w.recorded.length, 0)
    assert.ok(!w.calls.some((c) => c.url.includes('warning_letters') || c.url.includes('profiles')), 'no letter and no profile was read')
  }
})

await ok('when the database cannot say whether this is the Director, the answer is "try again" and nothing is sent', async () => {
  const w = world({ isDirectorBroken: true })
  const r = await ask(w)
  assert.equal(r.status, 503)
  nothingSent(w)
})

await ok('a missing setting is reported by name (never its value) and nothing is sent; a stranger cannot learn it, because the Director check comes first', async () => {
  const w = world()
  const r = await ask(w, { env: { ...ENV, RESEND_API_KEY: '' } })
  assert.equal(r.status, 503)
  assert.deepEqual([r.body.reason, r.body.missing], ['not_configured', ['RESEND_API_KEY']])
  nothingSent(w)
  const stranger = await ask(world(), { token: 'tok-tim', env: { ...ENV, RESEND_API_KEY: '' } })
  assert.equal(stranger.status, 403, 'someone who is not the Director is refused before the settings are mentioned')
  const noAnon = await ask(world(), { env: { ...ENV, SUPABASE_ANON_KEY: '' } })
  assert.deepEqual([noAnon.status, noAnon.body.reason, noAnon.body.missing], [503, 'not_configured', ['SUPABASE_ANON_KEY']])
})

// ======================================================================================================================
// 3. which letter, and whether it can go
// ======================================================================================================================
await ok('the request must name a letter (a whole number above zero)', async () => {
  for (const body of [{}, { letterId: 0 }, { letterId: -3 }, { letterId: 'abc' }, { letterId: 1.5 }, { letterId: null }, null]) {
    const w = world()
    const r = await ask(w, { body })
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.body.reason, 'bad_request')
    nothingSent(w)
  }
  const w = world()
  assert.equal((await ask(w, { raw: '{not json' })).status, 400)
  assert.equal((await ask(world(), { body: { letterId: '5' } })).status, 200, 'a number written as text is fine')
})

await ok('a letter that is not there is a 404; a withdrawn one is not sent (409) and nothing is written on it', async () => {
  const w1 = world()
  const r1 = await ask(w1, { body: { letterId: 99 } })
  assert.deepEqual([r1.status, r1.body.reason], [404, 'letter_not_found'])
  nothingSent(w1)
  const w2 = world({ letters: [letterRow({ withdrawn_at: '2026-12-22T08:00:00Z', withdrawn_by: 'u-boss', withdraw_reason: 'Issued to the wrong person' })] })
  const r2 = await ask(w2)
  assert.deepEqual([r2.status, r2.body.reason], [409, 'withdrawn'])
  nothingSent(w2); assert.equal(w2.recorded.length, 0)
})

await ok('a member whose account is gone cannot be emailed: the reason is written on the letter', async () => {
  const w = world({ letters: [letterRow({ member_id: null })] })
  const r = await ask(w)
  assert.deepEqual([r.status, r.body.reason], [409, 'no_member'])
  nothingSent(w)
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: '', p_error: 'This person\'s account no longer exists, so there is nobody to email.' }])
})

await ok('a member with no email address, or one that is not an address, is refused (422) with what to do, and the reason is written on the letter', async () => {
  for (const memberId of ['u-noemail', 'u-bad']) {
    const w = world({ letters: [letterRow({ member_id: memberId })] })
    const r = await ask(w)
    assert.deepEqual([r.status, r.body.reason], [422, 'no_email'], memberId)
    assert.equal(r.body.message, 'This member has no email address on their account, so the letter could not be emailed. It is still in the portal.')
    nothingSent(w)
    assert.deepEqual(w.recorded, [{ p_id: 5, p_to: '', p_error: r.body.message }])
  }
})

await ok('the profile lookup failing is "try again", not a failed email', async () => {
  const w = world({ profilesStatus: 500 })
  const r = await ask(w)
  assert.equal(r.status, 503)
  nothingSent(w); assert.equal(w.recorded.length, 0)
})

// ======================================================================================================================
// 4. the email that goes out
// ======================================================================================================================
await ok('a letter goes to the member\'s address as it is now in the app, once, and the answer says where', async () => {
  const w = world()
  const r = await ask(w)
  assert.equal(r.status, 200)
  assert.deepEqual([r.body.ok, r.body.to, r.body.duplicate, r.body.emailedAt], [true, 'tim@example.com', false, NOW.toISOString()])
  assert.equal(w.resendCalls.length, 1)
  const { headers, payload } = w.resendCalls[0]
  assert.equal(headers.Authorization, `Bearer ${RESEND_KEY}`)
  assert.equal(headers['User-Agent'], 'sns-job-cards/warning-letter')
  assert.equal(headers['Idempotency-Key'], 'warning-letter-5-1')
  assert.deepEqual(payload.to, ['tim@example.com'])
  assert.equal(payload.from, DEFAULT_SENDER)
  assert.equal(payload.reply_to, 'florian@example.com', 'replies go to the Director who sent it')
  assert.equal(payload.subject, 'Second written warning: SNS/HR/WL/2026/007 (private and confidential)')
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: 'tim@example.com', p_error: null, p_received_on: '2026-12-21' }], 'when and to whom is written on the letter, and (update 59) the day it went, which is the day it was received')
  noSecrets(w, r.body)
})

await ok('the attachment is the letter as a PDF, byte for byte the file the portal makes, with the file name the member sees', async () => {
  const w = world()
  await ask(w)
  const { attachments } = w.resendCalls[0].payload
  assert.equal(attachments.length, 1)
  const expected = buildLetterFile(mapWarningLetter(letterRow()))
  assert.equal(attachments[0].filename, 'Warning-letter-SNS-HR-WL-2026-007-Timothy-Mwakazi.pdf')
  assert.equal(attachments[0].filename, expected.fileName)
  const bytes = Buffer.from(attachments[0].content, 'base64')
  assert.equal(Buffer.compare(bytes, Buffer.from(expected.bytes)), 0, 'the same bytes the browser makes')
  const pages = (bytes.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || []).length
  assert.ok(bytes.subarray(0, 5).toString() === '%PDF-' && pages === expected.pageCount && pages >= 1, `a PDF with the ${expected.pageCount} pages the portal shows (Update 56: as many pages as the letter needs)`)
  assert.equal((bytes.toString('latin1').match(/\/Subtype\s*\/Image/g) || []).length, 3, 'with the letterhead\'s three pictures')
})

// ---- Update 59: the day received, and the Director's signature on the copy in the email ------------------------------------------------------------
const SCRIBBLE = compactSignature([
  Array.from({ length: 60 }, (_, i) => [20 + i * 8, 100 + 50 * Math.sin(i / 4)]),
  Array.from({ length: 30 }, (_, i) => [40 + i * 14, 30 + (i % 5) * 9]),
]).signature
const INK = /0\.06 0\.11 0\.42 RG/g
const pdfOf = (w) => Buffer.from(w.resendCalls[0].payload.attachments[0].content, 'base64')
const pdfText = (bytes) => bytes.toString('latin1')

await ok('the day a letter is received is the day its email first goes: today in Kenya, never before the letter\'s own date, and the first day stands', () => {
  assert.equal(receivedDay({ letterDate: '2026-12-21', receivedOn: null }, new Date('2026-12-21T13:30:00Z')), '2026-12-21')
  assert.equal(receivedDay({ letterDate: '2026-12-21', receivedOn: null }, new Date('2026-12-23T08:00:00Z')), '2026-12-23', 'sent two days later: the day it went')
  assert.equal(receivedDay({ letterDate: '2026-12-21', receivedOn: null }, new Date('2026-12-21T22:30:00Z')), '2026-12-22', 'after 9 pm UTC it is already tomorrow in Kenya')
  assert.equal(receivedDay({ letterDate: '2026-12-21', receivedOn: '2026-12-22' }, new Date('2026-12-30T08:00:00Z')), '2026-12-22', 'sent again later: the first day stands')
  assert.equal(receivedDay({ letterDate: '2026-12-25', receivedOn: null }, new Date('2026-12-21T08:00:00Z')), '2026-12-25', 'never before the day on the letter')
})

await ok('a first send on a later day: the copy in the email says it was received that day, and that day is what is written down', async () => {
  const w = world()
  const r = await ask(w, { now: new Date('2026-12-23T08:00:00Z') })
  assert.equal(r.status, 200)
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: 'tim@example.com', p_error: null, p_received_on: '2026-12-23' }])
  const expected = buildLetterFile({ ...mapWarningLetter(letterRow()), receivedOn: '2026-12-23' })
  assert.equal(Buffer.compare(pdfOf(w), Buffer.from(expected.bytes)), 0, 'the letter in the email is the letter with that day on it')
  assert.ok(w.resendCalls[0].payload.text.includes('The day you received the letter is the day of this email, 23 December 2026.'))
  assert.ok(pdfText(pdfOf(w)).includes('on\xa023\xa0December\xa02026.') || /23.{0,6}December.{0,6}2026/.test(pdfText(pdfOf(w))), 'the PDF says 23 December 2026')
})

await ok('sent again after it was received: the first day stands, on the copy and in the record', async () => {
  const w = world({ letters: [letterRow({ received_on: '2026-12-22', emailed_at: '2026-12-22T08:00:00+00:00', email_attempts: 1 })] })
  const r = await ask(w, { now: new Date('2026-12-30T08:00:00Z') })
  assert.equal(r.status, 200)
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: 'tim@example.com', p_error: null, p_received_on: '2026-12-22' }])
  const expected = buildLetterFile(mapWarningLetter(letterRow({ received_on: '2026-12-22' })))
  assert.equal(Buffer.compare(pdfOf(w), Buffer.from(expected.bytes)), 0)
  assert.ok(w.resendCalls[0].payload.text.includes('is the day of this email, 22 December 2026.'), 'the email names the day it first went')
})

await ok('a failed send writes down no day: the letter is not received until an email has really gone', async () => {
  const w = world({ resend: [{ status: 403, body: { message: 'You can only send testing emails to your own email address' } }] })
  const r = await ask(w, { now: new Date('2026-12-23T08:00:00Z') })
  assert.equal(r.status, 502)
  assert.equal(w.recorded.length, 1)
  assert.ok(!('p_received_on' in w.recorded[0]), JSON.stringify(w.recorded[0]))
  assert.ok(w.recorded[0].p_error)
})

await ok('a letter the Director signed goes out with his signature on it, drawn from the stored strokes: the same bytes the portal makes', async () => {
  assert.ok(SCRIBBLE, 'the sample signature is valid')
  const row = letterRow({ director_signature: SCRIBBLE, director_signed_at: '2026-12-21T10:30:00+00:00' })
  const w = world({ letters: [row] })
  const r = await ask(w)
  assert.equal(r.status, 200)
  const bytes = pdfOf(w)
  const expected = buildLetterFile({ ...mapWarningLetter(row), receivedOn: '2026-12-21' })
  assert.equal(Buffer.compare(bytes, Buffer.from(expected.bytes)), 0)
  assert.equal((pdfText(bytes).match(INK) || []).length, 1, 'one signature in ink: the Director\'s (the employee\'s box is empty until they sign)')
  const unsigned = world()
  await ask(unsigned)
  assert.equal((pdfText(pdfOf(unsigned)).match(INK) || []).length, 0, 'no ink on a letter that is not signed')
  assert.ok(bytes.length > pdfOf(unsigned).length, 'the signed letter is the larger file')
})

await ok('a letter that was already acknowledged (sent again later) shows both signatures and both days', async () => {
  const row = letterRow({ director_signature: SCRIBBLE, director_signed_at: '2026-12-21T10:30:00+00:00', received_on: '2026-12-21', member_signature: SCRIBBLE, acknowledged_on: '2026-12-24', acknowledged_at: '2026-12-24T07:00:00+00:00' })
  const w = world({ letters: [row] })
  const r = await ask(w)
  assert.equal(r.status, 200)
  assert.equal((pdfText(pdfOf(w)).match(INK) || []).length, 2, 'two signatures in ink')
  const expected = buildLetterFile(mapWarningLetter(row))
  assert.equal(Buffer.compare(pdfOf(w), Buffer.from(expected.bytes)), 0)
})

await ok('the From address is the one set in ALERT_EMAIL_FROM (a verified domain); the reply-to is left out when the Director has no usable address', async () => {
  const w = world()
  await ask(w, { env: { ...ENV, ALERT_EMAIL_FROM: 'Swahili Net HR <hr@swahilinet.example>' } })
  assert.equal(w.resendCalls[0].payload.from, 'Swahili Net HR <hr@swahilinet.example>')
  const saved = PEOPLE['u-boss'].email
  PEOPLE['u-boss'].email = ''
  try {
    const w2 = world()
    const r = await ask(w2)
    assert.equal(r.status, 200)
    assert.ok(!('reply_to' in w2.resendCalls[0].payload), 'no reply_to rather than a wrong one')
  } finally { PEOPLE['u-boss'].email = saved }
})

await ok('each try has its own number: the first is warning-letter-5-1, a second try after a failure is -2 (so Resend does not mistake it for the first)', async () => {
  const w = world({ letters: [letterRow({ email_attempts: 1, email_error: 'earlier problem' })] })
  await ask(w)
  assert.equal(w.resendCalls[0].headers['Idempotency-Key'], 'warning-letter-5-2')
})

await ok('every call to the outside world has a time limit well inside Netlify\'s 10 seconds, and the retries wait only briefly', async () => {
  assert.ok(REQUEST_TIMEOUT_MS * 3 <= 10500 - 0 && REQUEST_TIMEOUT_MS <= 3500)
  const w = world({ resend: [{ status: 429, body: {} }, { status: 200, body: { id: 'x' } }] })
  await ask(w)
  for (const c of w.calls) assert.ok(c.hasTimeout, `no time limit on ${c.url}`)
  assert.ok(w.sleeps.length === 1)
})

await ok('the email text: short, in plain words, with the first name, the reference, the date, where to read it, the days to answer, and who signed', () => {
  const letter = mapWarningLetter(letterRow())
  const { subject, text } = buildLetterEmail({ letter, portalUrl: 'https://snsjobcard.netlify.app' })
  assert.equal(subject, 'Second written warning: SNS/HR/WL/2026/007 (private and confidential)')
  assert.ok(text.startsWith('Dear Timothy,\n\n'))
  assert.ok(text.includes('Please find attached your second written warning (reference SNS/HR/WL/2026/007), dated 21 December 2026.'))
  assert.ok(text.includes('Please sign in to the staff portal (https://snsjobcard.netlify.app), open My profile, then Warning letters, and open the letter.'))
  assert.ok(text.includes('Below the letter you can sign it, with your finger, a pen or the mouse, and choose the date you are signing, to confirm that you have received it.'))
  assert.ok(/Signing confirms receipt only\. It does not mean that you agree with the letter\./.test(text))
  assert.ok(!text.includes('Signing a copy of the letter'), 'the old "sign a copy" sentence is gone: the signing is done in the portal')
  assert.ok(text.includes('within 7 days of'))
  assert.ok(text.includes('private and confidential'))
  assert.ok(text.includes('Florian Musau\nManaging Director, Swahili Net Solution\n\nUkunda Diani, Kwale County, Kenya | 0119 995 491 | swahilinet25@gmail.com'), 'the signature block, without the company name twice, then the address')
  assert.ok(text.endsWith('\n') && !text.endsWith('\n\n') && !/\n\n\n/.test(text), 'no stray blank lines')
  assert.ok(text.length < 1500, `${text.length} letters`)
  assert.ok(!/[{}<>]|undefined|null/.test(text))
})

await ok('the email text adapts: no portal address, a single day, no first name, a title without the company name, each level', () => {
  const base = mapWarningLetter(letterRow())
  assert.ok(buildLetterEmail({ letter: base, portalUrl: '' }).text.includes('Please sign in to the staff portal, open My profile, then Warning letters, and open the letter.'))
  const oneDay = { ...base, content: { ...base.content, r_days: 1 } }
  assert.ok(buildLetterEmail({ letter: oneDay }).text.includes('within 1 day of') && !buildLetterEmail({ letter: oneDay }).text.includes('1 days'))
  assert.ok(buildLetterEmail({ letter: { ...base, memberName: '' } }).text.startsWith('Dear colleague,'))
  const other = { ...base, content: { ...base.content, sign_name: 'Grace Wanjiru', sign_title: 'Operations Manager' } }
  assert.ok(buildLetterEmail({ letter: other }).text.includes(`Grace Wanjiru\nOperations Manager\n${COMPANY.name}\n\nUkunda`), 'the company is named when the title does not')
  assert.equal(buildLetterEmail({ letter: { ...base, level: 1 } }).subject.split(':')[0], 'First written warning')
  assert.equal(buildLetterEmail({ letter: { ...base, level: 3 } }).subject.split(':')[0], 'Final written warning')
  assert.ok(buildLetterEmail({ letter: { ...base, level: 3 } }).text.includes('your final written warning'))
  assert.equal(buildLetterEmail({ letter: { ...base, content: {} } }).text.includes('within 7 days'), true, 'the standard 7 days when the letter says nothing')
})

// ======================================================================================================================
// 5. what Resend says
// ======================================================================================================================
await ok('a passing hiccup (a busy answer, a server error, no connection) is tried again, with the same idempotency key, and sent once', async () => {
  for (const first of [{ status: 429, body: { message: 'slow down' } }, { status: 500, body: {} }, { throws: true }]) {
    const w = world({ resend: [first, { status: 200, body: { id: 'em_2' } }] })
    const r = await ask(w)
    assert.equal(r.status, 200, JSON.stringify(first))
    assert.equal(w.resendCalls.length, 2)
    assert.equal(w.resendCalls[0].headers['Idempotency-Key'], w.resendCalls[1].headers['Idempotency-Key'])
    assert.equal(w.recorded.length, 1)
    assert.equal(w.recorded[0].p_error, null)
  }
})

await ok('a real refusal is not repeated: the domain is not verified -> words that say what to do, written on the letter and shown to the Director', async () => {
  const w = world({ resend: [{ status: 403, body: { name: 'validation_error', message: 'You can only send testing emails to your own email address. To send emails to other recipients, verify a domain at resend.com/domains.' } }] })
  const r = await ask(w)
  assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.to], [502, false, 'email_failed', 'tim@example.com'])
  assert.equal(w.resendCalls.length, 1, 'a refusal is not retried')
  assert.ok(/domain is verified/i.test(r.body.message) && /ALERT_EMAIL_FROM/.test(r.body.message))
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: 'tim@example.com', p_error: r.body.message }])
  noSecrets(w, r.body)
})

await ok('a wrong Resend key says so in plain words, and the key itself is never written anywhere', async () => {
  const w = world({ resend: [{ status: 401, body: { name: 'restricted_api_key', message: `API key is invalid: ${RESEND_KEY}` } }] })
  const r = await ask(w)
  assert.equal(r.status, 502)
  assert.ok(/RESEND_API_KEY/.test(r.body.message))
  noSecrets(w, r.body)
})

await ok('Resend not answering at all: tried three times, then "could not be reached" is written on the letter', async () => {
  const w = world({ resend: [{ throws: true }] })
  const r = await ask(w)
  assert.equal(r.status, 502)
  assert.equal(w.resendCalls.length, 3)
  assert.ok(/could not be reached/.test(r.body.message))
  assert.equal(w.recorded.length, 1)
  assert.equal(w.recorded[0].p_error, r.body.message)
  assert.ok(w.logs.length >= 1, 'the Netlify log has a line about it')
})

await ok('a repeat of an email that already went is harmless: it is reported as sent, flagged as a duplicate', async () => {
  const w = world({ resend: [{ status: 409, body: { name: 'invalid_idempotent_request', message: 'same key' } }] })
  const r = await ask(w)
  assert.deepEqual([r.status, r.body.ok, r.body.duplicate], [200, true, true])
})

await ok('if writing the result on the letter fails, the Director still hears that the email went, and the log has the problem', async () => {
  const w = world({ recordStatus: 500 })
  const r = await ask(w)
  assert.deepEqual([r.status, r.body.ok], [200, true])
  assert.ok(w.logs.some((l) => /could not write down the result/.test(l)))
})

await ok('the Director can send it again after a failure and it records a second, successful try', async () => {
  const w = world({ letters: [letterRow({ email_attempts: 1, email_error: 'The email was not sent: Resend could not be reached. Please try again in a minute.' })] })
  const r = await ask(w)
  assert.equal(r.status, 200)
  assert.deepEqual(w.recorded, [{ p_id: 5, p_to: 'tim@example.com', p_error: null, p_received_on: '2026-12-21' }], 'success clears the earlier problem (the database does that for a null error), and says the day')
})

await ok('the words for each failure the Director can act on', () => {
  assert.ok(/verified/.test(explainEmailFailure('Resend answered 403: You can only send testing emails to your own email address')))
  assert.ok(/verified/.test(explainEmailFailure('The domain is not verified')))
  assert.ok(/RESEND_API_KEY/.test(explainEmailFailure('The email was not sent. Resend answered 401: API key is invalid')))
  assert.ok(/RESEND_API_KEY/.test(explainEmailFailure('restricted_api_key')))
  assert.equal(explainEmailFailure('The email was not sent. Resend could not be reached'), 'The email was not sent: Resend could not be reached. Please try again in a minute.')
  assert.equal(explainEmailFailure('Some other problem'), 'Some other problem')
  assert.equal(explainEmailFailure(''), 'The email was not sent.')
  assert.equal(explainEmailFailure(null), 'The email was not sent.')
})

// ======================================================================================================================
// 6. the Netlify function and the site's settings
// ======================================================================================================================
await ok('the Netlify function only hands the real settings and the real network to the handler (answers 405 to anything but a POST, with no settings at all)', async () => {
  const res = await handler(new Request('https://x.example/.netlify/functions/warning-letter-email', { method: 'GET' }))
  assert.equal(res.status, 405)
  const file = read('netlify/functions/warning-letter-email.mjs')
  assert.ok(/handleLetterEmail\(request, \{ env: process\.env, fetch: globalThis\.fetch \}\)/.test(file))
  assert.ok(!/schedule/.test(file), 'it is called by the app, not on a timer')
})

await ok('the setup guide and the site settings tell the owner what the member email needs', () => {
  const guide = read('EMAIL-ALERT-SETUP.md')
  assert.ok(/warning letter/i.test(guide) && /SUPABASE_ANON_KEY/.test(guide) && /verif(y|ied) (a |your )?domain/i.test(guide), 'EMAIL-ALERT-SETUP.md covers the warning letter email, the anon key and the verified domain')
  const toml = read('netlify.toml')
  assert.ok(/warning-letter-email/.test(toml), 'netlify.toml mentions the function')
})

// ======================================================================================================================
// 7. the screen's call
// ======================================================================================================================
const client = (token = 'tok-boss') => ({ auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) } })
const reply = (status, body, raw) => async () => new Response(raw !== undefined ? raw : JSON.stringify(body), { status })

await ok('the screen sends the letter number with the signed-in person\'s token, to the function on the same site, and gets where it went', async () => {
  let seen
  const r = await sendLetterEmail(client(), 5, { fetchImpl: async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ ok: true, to: 'tim@example.com', emailedAt: '2026-12-21T13:30:00.000Z' }), { status: 200 }) } })
  assert.deepEqual(r, { ok: true, to: 'tim@example.com', emailedAt: '2026-12-21T13:30:00.000Z' })
  assert.equal(seen.url, '/.netlify/functions/warning-letter-email')
  assert.equal(EMAIL_ENDPOINT, '/.netlify/functions/warning-letter-email')
  assert.equal(seen.init.method, 'POST')
  assert.equal(seen.init.headers.Authorization, 'Bearer tok-boss')
  assert.deepEqual(JSON.parse(seen.init.body), { letterId: 5 })
  assert.equal(seen.init.cache, 'no-store')
})

await ok('nobody signed in: no call is made at all', async () => {
  let called = false
  const r = await sendLetterEmail(client(null), 5, { fetchImpl: async () => { called = true; return new Response('{}') } })
  assert.deepEqual([r.ok, r.reason, called], [false, 'signin', false])
  const broken = await sendLetterEmail({ auth: { getSession: async () => { throw new Error('x') } } }, 5, { fetchImpl: async () => new Response('{}') })
  assert.equal(broken.reason, 'signin')
})

await ok('every kind of answer becomes plain words and never an exception: a refusal, a missing setting (named), the function not being there, a platform error page, no connection, too slow', async () => {
  const refused = await sendLetterEmail(client(), 5, { fetchImpl: reply(502, { ok: false, reason: 'email_failed', message: 'The email was not sent: Resend could not be reached. Please try again in a minute.' }) })
  assert.deepEqual([refused.ok, refused.reason, refused.message], [false, 'email_failed', 'The email was not sent: Resend could not be reached. Please try again in a minute.'])
  const notSet = await sendLetterEmail(client(), 5, { fetchImpl: reply(503, { ok: false, reason: 'not_configured', message: 'Emailing letters is not set up yet.', missing: ['RESEND_API_KEY', 'SUPABASE_ANON_KEY'] }) })
  assert.equal(notSet.message, 'Emailing letters is not set up yet. (missing: RESEND_API_KEY, SUPABASE_ANON_KEY)')
  const absent = await sendLetterEmail(client(), 5, { fetchImpl: reply(404, null, '<html>Not found</html>') })
  assert.equal(absent.reason, 'unavailable')
  assert.ok(/not available on this site/.test(absent.message) && /in the portal/.test(absent.message))
  const page = await sendLetterEmail(client(), 5, { fetchImpl: reply(502, null, '<html>Bad gateway</html>') })
  assert.deepEqual([page.ok, page.reason], [false, 'failed'])
  const down = await sendLetterEmail(client(), 5, { fetchImpl: async () => { throw new TypeError('Failed to fetch') } })
  assert.deepEqual([down.ok, down.reason, down.unknown], [false, 'network', true])
  const slow = await sendLetterEmail(client(), 5, { timeoutMs: 20, fetchImpl: (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) })
  assert.deepEqual([slow.ok, slow.reason, slow.unknown], [false, 'timeout', true])
  assert.ok(/may still arrive/.test(slow.message), 'it says the email may still arrive, so the Director checks before sending again')
  assert.ok(EMAIL_TIMEOUT_MS >= 15000 && EMAIL_TIMEOUT_MS <= 30000)
})

// ======================================================================================================================
// 8. the words on the screen when the email did not go (Update 58)
// ======================================================================================================================
// The box after a letter is issued said "The email was not sent. The email was not sent: Resend only delivers to the account owner ...", because the
// server's reason already began with those words and the screen put them in front again; the member's page did the same with the result written on the letter.
const times = (text, re) => (text.match(re) || []).length
const WHY_403 = explainEmailFailure('The email was not sent. Resend answered 403: You can only send testing emails to your own email address')
const NO_EMAIL = 'This member has no email address on their account, so the letter could not be emailed. It is still in the portal.'
const NO_MEMBER = 'This person\'s account no longer exists, so there is nobody to email.'

await ok('"The email was not sent" is said once, whatever the reason begins with (the case on the Director\'s screen: Resend refusing an address before the domain is verified)', () => {
  assert.ok(/^The email was not sent: Resend only delivers to the account owner/.test(WHY_403), 'the server\'s reason begins with the sentence already')
  const box = letterEmailNotice({ ok: false, reason: 'email_failed', message: WHY_403 }, 'Test')
  assert.equal(times(box, /The email was not sent/g), 1)
  assert.ok(box.startsWith('The email was not sent: Resend only delivers to the account owner until your own domain is verified.'))
  assert.ok(box.endsWith('The letter is in the portal; you can send the email again from Test’s page.'))
  // the member's page shows the result written on the letter, the same way
  assert.equal(emailNotSentText(WHY_403), WHY_403)
  assert.equal(emailNotSentText('The email was not sent. Resend answered 422: x'), 'The email was not sent. Resend answered 422: x')
  assert.equal(emailNotSentText(emailNotSentText(WHY_403)), WHY_403, 'saying it again changes nothing')
})

await ok('a reason that does not begin with the sentence gets it once, as before (": " on the member\'s page, ". " in the box)', () => {
  assert.equal(emailNotSentText(NO_EMAIL), `The email was not sent: ${NO_EMAIL}`)
  assert.equal(emailNotSentText(NO_EMAIL, '. '), `The email was not sent. ${NO_EMAIL}`)
  for (const nothing of ['', '   ', null, undefined]) assert.equal(emailNotSentText(nothing), 'The email was not sent.')
  assert.equal(letterEmailNotice({ ok: false, reason: 'signin', message: 'Please sign in again.' }, 'Test'), 'The email was not sent. Please sign in again. The letter is in the portal; you can send the email again from Test’s page.')
  assert.equal(
    letterEmailNotice({ ok: false, reason: 'not_configured', message: 'Emailing letters is not set up yet. (missing: RESEND_API_KEY)' }, 'Test'),
    'The email was not sent. Emailing letters is not set up yet. (missing: RESEND_API_KEY) The letter is in the portal; you can send the email again from Test’s page.',
    'the words of the first message the Director saw are the same as before')
})

await ok('every answer sendLetterEmail can give reads well in the box: each sentence once, no gaps or double stops, and advice that fits what happened', async () => {
  const slow = await sendLetterEmail(client(), 5, { timeoutMs: 20, fetchImpl: (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) })
  const answers = {
    refused: await sendLetterEmail(client(), 5, { fetchImpl: reply(502, { ok: false, reason: 'email_failed', message: WHY_403 }) }),
    keyRefused: await sendLetterEmail(client(), 5, { fetchImpl: reply(502, { ok: false, reason: 'email_failed', message: explainEmailFailure('The email was not sent. Resend answered 401: API key is invalid') }) }),
    busy: await sendLetterEmail(client(), 5, { fetchImpl: reply(502, { ok: false, reason: 'email_failed', message: explainEmailFailure('The email was not sent. Resend could not be reached') }) }),
    other: await sendLetterEmail(client(), 5, { fetchImpl: reply(502, { ok: false, reason: 'email_failed', message: explainEmailFailure('The email was not sent. Resend answered 422: invalid to') }) }),
    notSet: await sendLetterEmail(client(), 5, { fetchImpl: reply(503, { ok: false, reason: 'not_configured', message: 'Emailing letters is not set up yet.', missing: ['RESEND_API_KEY'] }) }),
    absent: await sendLetterEmail(client(), 5, { fetchImpl: reply(404, null, '<html>Not found</html>') }),
    page: await sendLetterEmail(client(), 5, { fetchImpl: reply(502, null, '<html>Bad gateway</html>') }),
    database: await sendLetterEmail(client(), 5, { fetchImpl: reply(503, { ok: false, reason: 'server_error', message: 'The database could not be reached. Please try again.' }) }),
    signedOut: await sendLetterEmail(client(null), 5, { fetchImpl: reply(200, {}) }),
    noEmail: await sendLetterEmail(client(), 5, { fetchImpl: reply(422, { ok: false, reason: 'no_email', message: NO_EMAIL }) }),
    noMember: await sendLetterEmail(client(), 5, { fetchImpl: reply(409, { ok: false, reason: 'no_member', message: NO_MEMBER }) }),
    down: await sendLetterEmail(client(), 5, { fetchImpl: async () => { throw new TypeError('Failed to fetch') } }),
    slow,
  }
  for (const [kind, answer] of Object.entries(answers)) {
    assert.equal(answer.ok, false, kind)
    const box = letterEmailNotice(answer, 'Test')
    assert.ok(times(box, /The email was not sent/gi) <= 1, `${kind}: "The email was not sent" once at the most: ${box}`)
    assert.ok(times(box, /in the portal/gi) <= 1, `${kind}: "in the portal" once at the most: ${box}`)
    assert.ok(!/ {2}|\.\.|\. \./.test(box), `${kind}: no double space or double stop: ${box}`)
    assert.ok(/[.)]$/.test(box) && /^[A-Z]/.test(box), `${kind}: a whole sentence: ${box}`)
    if (answer.unknown) {
      // nobody knows whether it went: not "was not sent", and the Director looks at the member's page before sending again
      assert.ok(!/was not sent/i.test(box) && /Look at Test’s page before you send the email again\.$/.test(box) && !/you can send the email again/i.test(box), `${kind}: ${box}`)
    } else if (answer.reason === 'no_email' || answer.reason === 'no_member') {
      assert.ok(!/send the email again/i.test(box) && /in the portal/.test(box), `${kind}: sending again would not help, and the letter is in the portal: ${box}`)
    } else {
      assert.ok(/send the email again from Test’s page\.$/.test(box), `${kind}: ${box}`)
    }
  }
  assert.deepEqual(['down', 'slow'].map((k) => answers[k].unknown), [true, true])
  assert.ok(/may still arrive/.test(letterEmailNotice(answers.slow, 'Test')), 'a slow answer still says the email may arrive')
})

await ok('without a first name the box says "the member"; without any result it still says something plain', () => {
  assert.ok(/from the member’s page\.$/.test(letterEmailNotice({ ok: false, reason: 'failed', message: 'Please try again in a minute.' }, '')))
  assert.ok(/Look at the member’s page/.test(letterEmailNotice({ ok: false, reason: 'timeout', unknown: true, message: 'The email is taking too long.' }, undefined)))
  assert.equal(letterEmailNotice(undefined, 'Test'), 'The email was not sent. The letter is in the portal; you can send the email again from Test’s page.')
  assert.equal(letterEmailNotice({ ok: false, unknown: true }, 'Test'), 'It is not known whether the email went. The letter is in the portal. Look at Test’s page before you send the email again.')
})

await ok('both screens take these words from letterApi, and neither writes "The email was not sent" in front of the server\'s words any more', () => {
  const code = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const form = code(read('src/components/WarningLetterForm.jsx'))
  const page = code(read('src/components/WarningLetters.jsx'))
  assert.match(form, /import \{ letterEmailNotice \} from '\.\.\/lib\/letterApi'/)
  assert.match(form, /<span>\{letterEmailNotice\(done\.email, member\.fullName\.split\(' '\)\[0\]\)\}<\/span>/)
  assert.match(page, /import \{ emailNotSentText \} from '\.\.\/lib\/letterApi'/)
  assert.match(page, /\{emailNotSentText\(letter\.emailError\)\}/)
  for (const [where, source] of [['the box after a letter is issued', form], ['the member\'s page', page]]) {
    assert.ok(!/The email was not sent[.:]? ?\{/.test(source), `${where} does not put the sentence in front of the server's words`)
  }
})

await ok('the setup guide takes the Director through verifying the domain, click by click, and what to put in ALERT_EMAIL_FROM', () => {
  const guide = read('EMAIL-ALERT-SETUP.md')
  const start = guide.indexOf('### Verifying the domain in Resend, click by click')
  assert.ok(start > 0, 'the section is in the guide')
  const steps = guide.slice(start, guide.indexOf('\n---', start))
  for (const [what, re] of [
    ['to open Domains and press Add Domain', /\*\*Domains\*\*[\s\S]*?\*\*Add Domain\*\*/],
    ['the company\'s own domain', /`swahilinetsolution\.co\.ke`/],
    ['the Records tab', /\*\*Records\*\*/],
    ['where the DNS is managed', /DNS zone/],
    ['to paste only the first part of the name, not the whole name with the domain at the end', /paste only the first part/],
    ['to press Verify DNS Records', /\*\*Verify DNS Records\*\*/],
    ['what to put in ALERT_EMAIL_FROM: an address on the verified domain', /`ALERT_EMAIL_FROM` with the value `Swahili Net Solution <letters@swahilinetsolution\.co\.ke>`/],
    ['to redeploy and then press Send the email again', /\*\*redeploy\*\*[\s\S]*?\*\*Send the email again\*\*/],
  ]) assert.ok(re.test(steps), `the guide says ${what}`)
})

console.log(`${n} letter email checks passed`)
