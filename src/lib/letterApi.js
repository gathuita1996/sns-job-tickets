// The screen's side of emailing a warning letter. It talks to the Netlify function on the same site (netlify/functions/warning-letter-email.mjs)
// with the Director's own login. It never throws: it always gives back a plain result, so the screen can say what happened, and the letter is
// in the portal whatever the answer is.
//
//   sendLetterEmail(client, letterId, { fetchImpl })
//        -> { ok: true, to, emailedAt }
//         | { ok: false, reason, message, unknown? }      unknown: true when no answer came back, so it is not known whether the email went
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
