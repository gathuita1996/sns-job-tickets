import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import SignaturePad, { SignatureThumb } from './SignaturePad'
import { useSavedSignatures } from './SignaturesContext'
import { SIGNATURE, tidyLabel } from '../lib/signature'
import { roomForSignatures } from '../lib/signaturesApi'
import { formatEatDate } from '../lib/eat'

// The box where a person signs a letter (Update 59): choose one of the signatures they saved earlier, or draw a new one (and, if they like, keep it for
// their next letters). Used by the Director when issuing a letter or signing an earlier one, and by a member acknowledging a letter.
//
//   onChange(choice)   called whenever what is chosen changes; choice is what src/lib/signatureChoice.js describes:
//                      { signature, source: 'saved' | 'drawn' | 'none', problem, save, label }
//   error              a sentence to show under the box (the form says so when the person tries to go on without signing)
//   disabled           while the form is being sent
//   who                the words above the box
//
// The newest saved signature is chosen to begin with, so the usual case is one press on the button that signs. The pad stays on the page (only hidden)
// while a saved signature is looked at, so what was drawn is not lost by looking at the list.

export const savedName = (row) => row.label || (row.createdAt ? `Saved ${formatEatDate(new Date(row.createdAt))}` : 'Saved signature')

export default function SignatureField({ id, onChange, error, disabled = false, who = 'Your signature' }) {
  const generated = useId()
  const base = id || `sig-${generated.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const { saved, ok: listOk, message: listMessage, reload, remove } = useSavedSignatures()
  const room = roomForSignatures(saved)
  const [mode, setMode] = useState(null)             // 'saved' | 'draw'; null until the person chooses, and then it follows what is saved
  const [pickedId, setPickedId] = useState(null)
  const [drawn, setDrawn] = useState(null)           // what the pad last reported: null (nothing drawn), { ok: true, signature } or { ok: false, problem }
  const [keep, setKeep] = useState(true)
  const [label, setLabel] = useState('')
  const [asking, setAsking] = useState(null)         // the saved signature the person is being asked to confirm deleting
  const [deleting, setDeleting] = useState(false)
  const [deleteProblem, setDeleteProblem] = useState('')
  const changed = useRef(onChange)
  changed.current = onChange

  // a signature saved on another screen (the phone, say) is there when the box opens
  useEffect(() => { reload() }, [])                  // eslint-disable-line react-hooks/exhaustive-deps

  const effective = mode || (saved.length > 0 ? 'saved' : 'draw')
  const picked = saved.find((r) => r.id === pickedId) || saved[0] || null
  const signature = effective === 'saved' ? (picked ? picked.signature : null) : (drawn && drawn.ok ? drawn.signature : null)
  const problem = effective === 'draw' && drawn && !drawn.ok ? drawn.problem : ''
  const willKeep = effective === 'draw' && signature != null && keep && room > 0
  const cleanLabel = tidyLabel(label)

  const choice = useMemo(
    () => ({ signature, source: signature ? (effective === 'saved' ? 'saved' : 'drawn') : 'none', problem, save: willKeep, label: willKeep ? cleanLabel : '' }),
    [signature, effective, problem, willKeep, cleanLabel],
  )
  useEffect(() => { changed.current(choice) }, [choice])

  const onPad = useCallback((answer) => {
    setDrawn(answer)
    if (answer) setMode('draw')                      // a person who has started to draw is not taken back to the list when it arrives late
  }, [])

  async function removeSaved(row) {
    setDeleting(true); setDeleteProblem('')
    const result = await remove(row.id)
    setDeleting(false)
    if (!result.ok) { setDeleteProblem(result.message || 'The signature could not be deleted.'); return }
    setAsking(null)
    if (picked && picked.id === row.id) setPickedId(null)
    if (saved.length <= 1) setMode(null)             // nothing left to choose from: back to the pad
  }

  return (
    <fieldset className="sns-sigfield" data-sigfield="true" data-sigfield-mode={effective} data-sigfield-source={choice.source} disabled={disabled}
      aria-invalid={error ? 'true' : undefined} tabIndex={-1}>
      <legend className="sns-sigfield-legend">{who}</legend>

      {saved.length > 0 && (
        <div className="sns-sig-modes" role="radiogroup" aria-label="How do you want to sign?">
          <label className="sns-sig-mode" data-checked={effective === 'saved'}>
            <input type="radio" name={`${base}-mode`} checked={effective === 'saved'} onChange={() => setMode('saved')} data-sig-mode="saved" />
            <span>Use a saved signature ({saved.length})</span>
          </label>
          <label className="sns-sig-mode" data-checked={effective === 'draw'}>
            <input type="radio" name={`${base}-mode`} checked={effective === 'draw'} onChange={() => setMode('draw')} data-sig-mode="draw" />
            <span>Draw a new signature</span>
          </label>
        </div>
      )}

      {effective === 'saved' && saved.length > 0 && (
        <ul className="sns-sig-list" data-sig-list="true">
          {saved.map((row) => {
            const on = picked && picked.id === row.id
            return (
              <li key={row.id} className="sns-sig-item" data-checked={on ? 'true' : 'false'} data-sig-id={row.id}>
                <label className="sns-sig-option">
                  <input type="radio" name={`${base}-saved`} checked={Boolean(on)} onChange={() => setPickedId(row.id)} data-sig-saved={row.id} />
                  <SignatureThumb signature={row.signature} title={`Saved signature: ${savedName(row)}`} />
                  <span className="sns-sig-name">{savedName(row)}</span>
                </label>
                {asking === row.id ? (
                  <div className="sns-sig-confirm" role="group" aria-label={`Delete ${savedName(row)}?`} data-sig-confirm="true">
                    <span>Delete it? Letters already signed with it keep their signature.</span>
                    <button type="button" className="sns-btn-primary sns-btn-danger sns-sig-small" onClick={() => removeSaved(row)} disabled={deleting} data-sig-delete-yes="true">{deleting ? 'Deleting…' : 'Delete'}</button>
                    <button type="button" className="sns-btn-secondary sns-sig-small" onClick={() => { setAsking(null); setDeleteProblem('') }} disabled={deleting}>Keep it</button>
                  </div>
                ) : (
                  <button type="button" className="sns-btn-link sns-sig-delete" onClick={() => { setAsking(row.id); setDeleteProblem('') }} aria-label={`Delete the saved signature ${savedName(row)}`} data-sig-delete="true">
                    <Trash2 size={13} aria-hidden="true" /> Delete
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {deleteProblem && <p className="sns-wl-error" role="alert" data-sig-delete-problem="true">{deleteProblem}</p>}

      <div hidden={effective !== 'draw'} data-sig-draw="true">
        <SignaturePad id={`${base}-pad`} onChange={onPad} disabled={disabled} />
        {problem && <p className="sns-wl-error" role="alert" data-sig-problem="true">{problem}</p>}
        <div className="sns-sig-keep">
          <label className="sns-wl-choice">
            <input type="checkbox" checked={keep && room > 0} disabled={room === 0} onChange={(e) => setKeep(e.target.checked)} data-sig-keep="true" />
            <span>Keep this signature, so I can choose it on my next letters</span>
          </label>
          {willKeep && (
            <div className="sns-sig-label">
              <label htmlFor={`${base}-label`}>Name for it (optional)</label>
              <input id={`${base}-label`} type="text" className="sns-input" value={label} maxLength={SIGNATURE.labelMax} placeholder="e.g. My usual signature" onChange={(e) => setLabel(e.target.value)} data-sig-label="true" />
            </div>
          )}
          {room === 0 && (
            <p className="sns-wl-hint" data-sig-full="true">
              You already keep {SIGNATURE.savedMax} signatures, the most there can be. To keep this one as well, delete one of them first (under “Use a saved signature”).
            </p>
          )}
        </div>
      </div>

      {!listOk && listMessage && <p className="sns-wl-hint" data-sig-list-problem="true">{listMessage}</p>}
      {error && <p className="sns-wl-error" role="alert" data-field-error="true" data-sig-error="true">{error}</p>}
    </fieldset>
  )
}
