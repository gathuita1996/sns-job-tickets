// Reading the shared list of job titles (Update 57). The database function job_title_choices() hands out the titles a person may choose, and it answers
// before anyone has signed in (the sign-up page needs it). If it cannot be read (the update's migration has not been run yet, or the network is down) the
// four titles the company started with are offered, so the page never has an empty list.
import { titleChoices } from './jobTitles.js'

// -> { ok, titles }   ok is false when the list could not be read (titles is then the four standard ones)
export async function fetchJobTitles(client) {
  const fallback = { ok: false, titles: titleChoices([]) }
  if (!client || typeof client.rpc !== 'function') return fallback
  try {
    const { data, error } = await client.rpc('job_title_choices')
    if (error || !Array.isArray(data)) return fallback
    return { ok: true, titles: titleChoices(data) }
  } catch {
    return fallback
  }
}
