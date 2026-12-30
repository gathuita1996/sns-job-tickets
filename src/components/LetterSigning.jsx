import { useState } from 'react'
import { AlertCircle, Check, PenLine } from 'lucide-react'
import SignatureField from './SignatureField'
import { useLetterSigning, useSavedSignatures } from './SignaturesContext'
import { NO_CHOICE, hasSignature, keepChoice } from '../lib/signatureChoice'
import { longDate, signingStatus } from '../lib/warningLetter'
import { eatDateKey } from '../lib/eat'

// Signing a warning letter on the screen (Update 59): the two cards that sit under an open letter, and the line above it that says where it stands.
//
//   AcknowledgeCard     the member's: the day the letter was received (fixed), the day they acknowledge it (their choice: the day they received it, or any
//                       day after it up to today), and their signature. Once it is sent, both are on the letter. It can be done once.
//   DirectorSignCard    the Director's, for a letter that was issued without his signature (the form asks for it from update 59 on).
//   onDone(who, kept)   called after the letter has been signed: who is 'member' or 'director', kept is what keepChoice() answered (the signature kept for later)

export function SigningNotes({ notes, onGo }) {
  if (!notes || notes.length === 0) return null
  return (
    <ul className="sns-sign-notes" data-sign-notes="true">
      {notes.map((n) => (
        <li key={n.key} className="sns-sign-note" data-sign-note={n.key} data-tone={n.tone}>
          {n.tone === 'done' ? <Check size={15} aria-hidden="true" /> : <PenLine size={15} aria-hidden="true" />}
          <span>{n.text}</span>
          {n.go && onGo && <button type="button" className="sns-btn-secondary sns-sign-go" onClick={onGo} data-sign-go="true">Go to the signing box</button>}
        </li>
      ))}
    </ul>
  )
}

function CardFrame({ cardRef, kind, title, children }) {
  return (
    <section ref={cardRef} className="sns-sign-card" tabIndex={-1} aria-labelledby={`sign-card-${kind}`} data-sign-card={kind}>
      <h4 id={`sign-card-${kind}`} className="sns-sign-card-title"><PenLine size={16} aria-hidden="true" /> {title}</h4>
      {children}
    </section>
  )
}

export function AcknowledgeCard({ letter, cardRef, onDone }) {
  const { acknowledge } = useLetterSigning()
  const signatures = useSavedSignatures()
  const received = signingStatus(letter).receivedOn
  const [date, setDate] = useState(() => eatDateKey(new Date()))
  const [sign, setSign] = useState(NO_CHOICE)
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')

  const today = eatDateKey(new Date())
  const dateError = !date ? 'Choose the day you are acknowledging the letter.'
    : received && date < received ? `The day cannot be before the day you received the letter (${longDate(received)}).`
    : date > today ? 'The day cannot be later than today.' : ''
  const signed = hasSignature(sign)
  const signError = attempted && !signed ? (sign.problem || 'Draw your signature, or choose one you saved.') : ''

  async function submit() {
    if (busy) return
    setAttempted(true); setProblem('')
    if (dateError || !signed) return
    setBusy(true)
    let result
    try { result = await acknowledge(letter, sign.signature, date) } catch { result = { ok: false, message: 'Your signature could not be added to the letter. Please check the connection and try again.' } }
    if (!result || !result.ok) { setBusy(false); setProblem((result && result.message) || 'Your signature could not be added to the letter. Please try again.'); return }
    // the letter is signed and stays signed; keeping the signature for next time is done after, and is only reported
    const kept = await keepChoice(sign, signatures.save)
    setBusy(false)
    if (onDone) onDone('member', kept)
  }

  return (
    <CardFrame cardRef={cardRef} kind="member" title="Sign to confirm you received this letter">
      <p className="sns-sign-intro">
        Read the letter above, then sign here. Signing confirms that you received the letter. It does not mean you agree with what it says.
      </p>
      <dl className="sns-sign-dates">
        <div><dt>Date received</dt><dd data-sign-received={received}>{received ? longDate(received) : ''}<span className="sns-text-soft"> ({letter.receivedOn ? 'the day the letter was emailed to you' : 'the day the letter was issued'})</span></dd></div>
      </dl>
      <div className="sns-sign-date">
        <label htmlFor="sign-ack-date">Date you are acknowledging it</label>
        <input id="sign-ack-date" type="date" className="sns-input" value={date} min={received || undefined} max={today} onChange={(e) => { setDate(e.target.value); setProblem('') }}
          aria-invalid={attempted && dateError ? 'true' : undefined} aria-describedby="sign-ack-date-hint" disabled={busy} data-sign-date="true" />
        <p id="sign-ack-date-hint" className="sns-wl-hint">It may be later than the day you received the letter. It cannot be before that day or after today.</p>
        {attempted && dateError && <p className="sns-wl-error" role="alert" data-sign-date-error="true">{dateError}</p>}
      </div>
      <SignatureField id="sign-ack" who="Your signature" onChange={setSign} error={signError} disabled={busy} />
      {problem && <p className="sns-wl-error" role="alert" data-sign-problem="true"><AlertCircle size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} /> {problem}</p>}
      <div className="sns-sign-actions">
        <button type="button" className="sns-btn-primary" onClick={submit} disabled={busy} data-sign-submit="member"><PenLine size={16} aria-hidden="true" /> {busy ? 'Signing…' : 'Sign the letter'}</button>
        <span className="sns-text-soft" style={{ fontSize: '0.76rem' }}>Your signature and the date then appear on the letter. This can be done once.</span>
      </div>
    </CardFrame>
  )
}

export function DirectorSignCard({ letter, cardRef, onDone }) {
  const { sign: signLetter } = useLetterSigning()
  const signatures = useSavedSignatures()
  const [sign, setSign] = useState(NO_CHOICE)
  const [attempted, setAttempted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const signed = hasSignature(sign)
  const signError = attempted && !signed ? (sign.problem || 'Draw your signature, or choose one you saved.') : ''

  async function submit() {
    if (busy) return
    setAttempted(true); setProblem('')
    if (!signed) return
    setBusy(true)
    let result
    try { result = await signLetter(letter, sign.signature) } catch { result = { ok: false, message: 'Your signature could not be added to the letter. Please check the connection and try again.' } }
    if (!result || !result.ok) { setBusy(false); setProblem((result && result.message) || 'Your signature could not be added to the letter. Please try again.'); return }
    const kept = await keepChoice(sign, signatures.save)
    setBusy(false)
    if (onDone) onDone('director', kept)
  }

  return (
    <CardFrame cardRef={cardRef} kind="director" title="Sign this letter">
      <p className="sns-sign-intro">
        This letter was issued without your signature. Sign it here: your signature then appears on the letter, above your name, and in the PDF and the email copy that are made from now on. A signature cannot be changed afterwards.
      </p>
      <SignatureField id="sign-director" who="Your signature" onChange={setSign} error={signError} disabled={busy} />
      {problem && <p className="sns-wl-error" role="alert" data-sign-problem="true"><AlertCircle size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} /> {problem}</p>}
      <div className="sns-sign-actions">
        <button type="button" className="sns-btn-primary" onClick={submit} disabled={busy} data-sign-submit="director"><PenLine size={16} aria-hidden="true" /> {busy ? 'Signing…' : 'Sign the letter'}</button>
      </div>
    </CardFrame>
  )
}
