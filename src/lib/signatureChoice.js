// What a person chose in the signature box of a form (Update 59, SignatureField.jsx) and what is done with it once the letter is signed.
//
//   choice = { signature, source, problem, save, label }
//     signature   the signature to put on the letter (as the database holds it), or null when nothing usable is chosen yet
//     source      'saved' (one of the person's saved signatures), 'drawn' (drawn just now) or 'none'
//     problem     a sentence when what was drawn cannot be a signature (too small, ...), else ''
//     save        true when a drawn signature is to be kept for later letters (the person ticked it, and there is room for one more)
//     label       the name the person gave it (tidied), '' when none
import { validSignature } from './signature.js'

export const NO_CHOICE = Object.freeze({ signature: null, source: 'none', problem: '', save: false, label: '' })

export const hasSignature = (choice) => Boolean(choice) && validSignature(choice.signature)
export const wantsKeeping = (choice) => hasSignature(choice) && choice.source === 'drawn' && choice.save === true

// After the letter has been signed: keep the signature that was drawn, if the person asked for that. The signing is done and stays done whatever
// happens here, so this never throws; it says what happened, for the person to be told.   save({ label, signature }) -> { ok, message? }
// -> { kept: true } | { kept: false } (nothing to keep) | { kept: false, message } (it could not be kept)
export async function keepChoice(choice, save) {
  if (!wantsKeeping(choice)) return { kept: false }
  try {
    const result = await save({ label: choice.label, signature: choice.signature })
    return result && result.ok ? { kept: true } : { kept: false, message: (result && result.message) || 'The signature could not be saved for later.' }
  } catch {
    return { kept: false, message: 'The signature could not be saved for later.' }
  }
}
