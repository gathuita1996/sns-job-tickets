import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { deleteSavedSignature, fetchSavedSignatures, saveSignature } from '../lib/signaturesApi'

// Two small shared things for signing (Update 59). They are light on purpose: the drawing pad and the letter pages are loaded only when a letter is
// opened (SignatureField.jsx, LetterViewer.jsx, WarningLetterForm.jsx), the rest of the app never pays for them.
//
//   SignaturesProvider      the signatures the signed-in person has saved for later letters. It is given the person (userId): when somebody else signs in
//                           on the same screen the list starts again, so one person's saved signatures are never offered to another (the database
//                           refuses to hand them out as well: each person reads only their own).
//   useSavedSignatures()    { saved, loaded, ok, message, reload, save({ label, signature }), remove(id) }   saved is newest first; every action answers { ok, message? }
//
//   LetterSigningProvider   what a letter on the screen needs to be signed: who is looking, and the two actions that sign it (the member acknowledges
//                           it, the Director signs it). Given once by the app, so the six places that open a letter need nothing passed to them.
//   useLetterSigning()      { meId, isDirector, acknowledge(letter, signature, date), sign(letter, signature) }   acknowledge and sign are null where nobody can sign

const NOT_HERE = { ok: false, message: 'Saved signatures are not available here.' }
const NONE = { saved: [], loaded: false, ok: true, message: '', reload: async () => ({ ok: false }), save: async () => NOT_HERE, remove: async () => NOT_HERE }
export const SavedSignaturesContext = createContext(NONE)               // (exported so the tests can give the signature box a list without a database)
export const useSavedSignatures = () => useContext(SavedSignaturesContext)

const FRESH = { saved: [], loaded: false, ok: true, message: '' }

export function SignaturesProvider({ client, userId, children }) {
  const [state, setState] = useState(FRESH)
  const alive = useRef(true)
  const owner = useRef(userId)
  owner.current = userId
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const reload = useCallback(async () => {
    const asked = userId
    const result = await fetchSavedSignatures(client)
    // an answer that arrives after somebody else has signed in is not for them
    if (alive.current && owner.current === asked) {
      setState((old) => (result.ok ? { saved: result.rows, loaded: true, ok: true, message: '' } : { saved: old.saved, loaded: true, ok: false, message: result.message }))
    }
    return result
  }, [client, userId])

  useEffect(() => {
    setState(FRESH)
    if (userId) reload()
  }, [userId, reload])

  const save = useCallback(async ({ label, signature }) => {
    const asked = userId
    const result = await saveSignature(client, { label, signature })
    if (result.ok && alive.current && owner.current === asked) setState((old) => ({ ...old, saved: [result.row, ...old.saved.filter((r) => r.id !== result.row.id)] }))
    return result
  }, [client, userId])

  const remove = useCallback(async (id) => {
    const asked = userId
    const result = await deleteSavedSignature(client, id)
    if (result.ok && alive.current && owner.current === asked) setState((old) => ({ ...old, saved: old.saved.filter((r) => r.id !== id) }))
    return result
  }, [client, userId])

  const value = useMemo(() => ({ ...state, reload, save, remove }), [state, reload, save, remove])
  return <SavedSignaturesContext.Provider value={value}>{children}</SavedSignaturesContext.Provider>
}

const NOBODY = { meId: null, isDirector: false, acknowledge: null, sign: null }
const LetterSigningContext = createContext(NOBODY)
export const useLetterSigning = () => useContext(LetterSigningContext)

export function LetterSigningProvider({ meId, isDirector, acknowledge, sign, children }) {
  // the actions are made fresh on every drawing of the app; the screens are given ones that stay the same, which always call the latest
  const latest = useRef({ acknowledge, sign })
  latest.current = { acknowledge, sign }
  const canAcknowledge = typeof acknowledge === 'function', canSign = typeof sign === 'function'
  const value = useMemo(() => ({
    meId: meId || null,
    isDirector: Boolean(isDirector),
    acknowledge: canAcknowledge ? (letter, signature, date) => latest.current.acknowledge(letter, signature, date) : null,
    sign: canSign ? (letter, signature) => latest.current.sign(letter, signature) : null,
  }), [meId, isDirector, canAcknowledge, canSign])
  return <LetterSigningContext.Provider value={value}>{children}</LetterSigningContext.Provider>
}
