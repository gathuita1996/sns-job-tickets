// Saved signatures (Update 59): each person can keep up to SIGNATURE.savedMax signatures to use again on later letters. The database lets a person read, add and
// delete only their own (row-level security on saved_signatures), checks the strokes again (signature_ok), tidies the name and refuses a sixth one.
// Nothing here throws: every function answers { ok, ... } and, when something went wrong, { message } with a sentence for the person.
import { SIGNATURE, tidyLabel, validSignature } from './signature.js'
import { mapSavedSignature } from './mappers.js'

export const SAVED_SIGNATURES_NEED_UPDATE = 'Saving signatures needs update 59 to be run in the database (supabase/update-59-migration.sql). Until then you can still draw a signature, but it cannot be kept for later.'

export function signatureErrorMessage(error, fallback = 'The signature could not be saved. Please try again.') {
  if (!error) return ''
  const text = String(error.message || '')
  if (error.code === 'PGRST205' || error.code === '42P01' || (/saved_signatures/i.test(text) && /schema cache|does not exist|relation/i.test(text))) return SAVED_SIGNATURES_NEED_UPDATE
  if (/^(You can keep up to|The signature could not be read|Draw your|That is too)/.test(text)) return text
  if (error.code === '42501' || /row-level security|permission denied/i.test(text)) return 'Please sign in again, then try again.'
  return fallback
}

// -> { ok: true, rows: [{ id, label, signature, createdAt }] } newest first, or { ok: false, message }
export async function fetchSavedSignatures(client) {
  if (!client || typeof client.from !== 'function') return { ok: false, message: 'Saved signatures could not be loaded.' }
  try {
    const { data, error } = await client.from('saved_signatures').select('*').order('created_at', { ascending: false }).order('id', { ascending: false })
    if (error) return { ok: false, message: signatureErrorMessage(error, 'Your saved signatures could not be loaded. Check the connection and try again.') }
    return { ok: true, rows: (data || []).map(mapSavedSignature).filter((r) => r.signature) }
  } catch {
    return { ok: false, message: 'Your saved signatures could not be loaded. Check the connection and try again.' }
  }
}

// -> { ok: true, row } or { ok: false, message }. The name is tidied here as the database tidies it; a signature the rules refuse is not sent.
export async function saveSignature(client, { label, signature }) {
  if (!validSignature(signature)) return { ok: false, message: 'That is not a signature that can be saved. Please draw it again.' }
  try {
    const { data, error } = await client.from('saved_signatures').insert({ label: tidyLabel(label), signature }).select('*').single()
    if (error) return { ok: false, message: signatureErrorMessage(error) }
    return { ok: true, row: mapSavedSignature(data) }
  } catch {
    return { ok: false, message: 'The signature could not be saved. Check the connection and try again.' }
  }
}

export async function deleteSavedSignature(client, id) {
  try {
    const { error } = await client.from('saved_signatures').delete().eq('id', id)
    if (error) return { ok: false, message: signatureErrorMessage(error, 'The signature could not be deleted. Please try again.') }
    return { ok: true }
  } catch {
    return { ok: false, message: 'The signature could not be deleted. Check the connection and try again.' }
  }
}

// how many more a person can keep (the form says so before the person tries)
export const roomForSignatures = (rows) => Math.max(0, SIGNATURE.savedMax - (rows || []).length)
