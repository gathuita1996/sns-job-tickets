// The screen's side of emailing a warning letter. It talks to the Netlify function on the same site (netlify/functions/warning-letter-email.mjs)
// with the Director's own login. It never throws: it always gives back a plain result, so the screen can say what happened, and the letter is
// in the portal whatever the answer is.
//
//   sendLetterEmail(client, letterId, { fetchImpl })
//        -> { ok: true, to, emailedAt }
//         | { ok: false, reason, message, unknown? }      unknown: true when no answer came back, so it is not known whether the email went
//   emailNotSentText(why), letterEmailNotice(result, firstName)      the words for an email that did not go, each sentence said once (Update 58)
export const EMAIL_ENDPOINT = '/.netlify/functions/warning-letter-email'
export const EMAIL_TIMEOUT_MS = 20000

async function accessToken(client) {
  try {
    const { data } = await client.auth.getSession()
    return (data && data.session && data.session.access_token) || ''
  } catch { return '' }
}

export async function sendLetterEmail(client, letterId, { fetchImpl, endpoint = EMAIL_ENDPOINT, timeoutMs = EMAIL_TIMEOUT_MS } = {}) {
  const token = await accessToken(client)
  if (!token) return { ok: false, reason: 'signin', message: 'Please sign in again.' }
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null)
  if (!doFetch) return { ok: false, reason: 'network', message: 'The email could not be sent: there is no connection.', unknown: true }
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const res = await doFetch(endpoint, {
      method: 'POST', cache: 'no-store', signal: controller ? controller.signal : undefined,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ letterId }),
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON: a platform error page */ }
    if (res.status === 200 && json && json.ok === true) return { ok: true, to: String(json.to || ''), emailedAt: json.emailedAt || null }
    if (res.status === 404 && !json) return { ok: false, reason: 'unavailable', message: 'Emailing letters is not available on this site (the Netlify function is not there). The letter is in the portal.' }
    if (json && json.ok === false) {
      const missing = Array.isArray(json.missing) && json.missing.length ? ` (missing: ${json.missing.join(', ')})` : ''
      return { ok: false, reason: String(json.reason || 'failed'), message: `${String(json.message || 'The email was not sent.')}${json.reason === 'not_configured' ? missing : ''}` }
    }
    return { ok: false, reason: 'failed', message: 'The email was not sent. Please try again in a minute.' }
  } catch (err) {
    const timedOut = err && err.name === 'AbortError'
    return { ok: false, reason: timedOut ? 'timeout' : 'network', unknown: true, message: timedOut ? 'The email is taking too long. It may still arrive, so check before sending it again.' : 'The email could not be sent: check the internet connection.' }
  } finally { if (timer) clearTimeout(timer) }
}

// ---- The words on the screen when the email did not go (Update 58) ---------------------------------------------------------------------------
// What the server answers, and what it writes on the letter, usually begins with "The email was not sent" already ("The email was not sent: Resend
// only delivers to the account owner ..."). A screen that put those words in front of them again said them twice. So the sentence is said once, here,
// whatever the reason begins with, and the two screens (the box after a letter is issued, and the member's page) take their words from these.
const NOT_SENT = /^\s*The email (?:was not|could not be) sent\b/i
const IN_PORTAL = /in the portal/i
// the reasons for which sending the email again would not help: the person, or the address, is not there
const NO_RESEND = new Set(['no_email', 'no_member'])
const endsAsSentence = (text) => (/[.!?)]$/.test(text) ? text : `${text}.`)

// "The email was not sent" and then why. When the why already begins with that sentence it is given back as it is. `join` is what goes between
// the two when they are put together (": " on the member's page, ". " in the box, as they were).
export function emailNotSentText(why, join = ': ') {
  const text = String(why == null ? '' : why).trim()
  if (!text) return 'The email was not sent.'
  return NOT_SENT.test(text) ? text : `The email was not sent${join}${text}`
}

// What the Director reads in the box after a letter is issued and its email did not go. `result` is what sendLetterEmail answered.
export function letterEmailNotice(result, firstName) {
  const r = result || {}
  const name = String(firstName || '').trim() || 'the member'
  const message = String(r.message || '').trim()
  // Nothing came back (too slow, or the connection went): nobody knows whether it went, so the box does not say that it did not.
  if (r.unknown) return `${endsAsSentence(message || 'It is not known whether the email went')} The letter is in the portal. Look at ${name}’s page before you send the email again.`
  const said = endsAsSentence(emailNotSentText(message, '. '))
  const inPortal = IN_PORTAL.test(said)
  if (NO_RESEND.has(r.reason)) return inPortal ? said : `${said} The letter is in the portal.`
  return inPortal
    ? `${said} You can send the email again from ${name}’s page.`
    : `${said} The letter is in the portal; you can send the email again from ${name}’s page.`
}
