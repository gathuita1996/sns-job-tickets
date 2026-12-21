import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, Printer, ScrollText, X } from 'lucide-react'
import { ConfirmDialog, ErrorBanner } from './shared'
import logo from '../assets/coc-logo.png'
import globe from '../assets/logo-icon.png'
import { departmentLabel } from '../lib/helpers'
import {
  COMPANY, CURRENT_CODE_VERSION, DISAGREE_REASON_MAX, codeForVersion, conductAnswer, conductState, currentCode, departmentBoxes, disagreementFor, signedCopy, signedOnLabel,
  reasonLength, startingSignature, validateReason, validateSignature,
} from '../lib/codeOfConduct'

// The Swahili Net Solution Code of Conduct (Update 54): the paper itself, the reader that opens it full screen, the part of "My profile" that
// leads to it, and the small pieces the admin sees (who has signed). The words and the rules are in lib/codeOfConduct.js.
//
// The paper is set like the company's own document: Calibri (or Carlito, which has the same letter widths, on a device without Calibri),
// the letterhead and footer, the blue headings. It is always a white page with dark writing, in Light mode and in Dark mode alike.

// ---- the paper ---------------------------------------------------------------------------------------------------------------
function Item({ item }) {
  return typeof item === 'string' ? <>{item}</> : <><strong>{item.lead}</strong> {item.text}</>
}

function Blocks({ blocks }) {
  return blocks.map((b, i) => {
    if (b.t === 'p') return <p key={i} className="sns-coc-p">{b.text}</p>
    if (b.t === 'sub') return <p key={i} className="sns-coc-sub">{b.text}</p>
    const List = b.t === 'ol' ? 'ol' : 'ul'
    return <List key={i} className={b.t === 'ol' ? 'sns-coc-ol' : 'sns-coc-ul'}>{b.items.map((item, j) => <li key={j}><Item item={item} /></li>)}</List>
  })
}

// ☐ / ☒ drawn with CSS (not a font symbol), so they look the same everywhere. The words "(ticked)" are there for a screen reader.
function DepartmentBoxes({ department }) {
  return (
    <>
      {departmentBoxes(department).map((d) => (
        <span key={d.key} className="sns-coc-dept">
          <span className={`sns-coc-box${d.ticked ? ' on' : ''}`} aria-hidden="true" />
          <span>{d.label}</span>
          {d.ticked && <span className="sns-coc-sr"> (ticked)</span>}
        </span>
      ))}
    </>
  )
}

// What the person typed, written on the lines at the bottom of the Code like a filled-in form. It is the signature.
function SignedLines({ copy }) {
  return (
    <dl className="sns-coc-signed" aria-label="Signed by">
      <div><dt>Full Name:</dt><dd>{copy.fullName}</dd></div>
      <div><dt>ID Number:</dt><dd>{copy.idNumber}</dd></div>
      <div><dt>Phone Number:</dt><dd>{copy.phone}</dd></div>
      <div><dt>Department:</dt><dd className="sns-coc-depts"><DepartmentBoxes department={copy.department} /></dd></div>
      <div><dt>Signed:</dt><dd>Electronically on {signedOnLabel(copy.acceptedAt)} (Kenya time)</dd></div>
    </dl>
  )
}

// code : a version from lib/codeOfConduct.js      signed : the signed copy to write on the lines at the bottom, or null
// children : what goes under the acknowledgement when nobody has signed (the reader puts its Agree / Disagree area there)
export function CodePaper({ code, signed = null, children = null }) {
  return (
    <article className="sns-coc-paper" lang="en-GB" aria-label={code.title}>
      <div className="sns-coc-watermark" aria-hidden="true"><img src={logo} alt="" /></div>
      <header className="sns-coc-letterhead">
        <img className="sns-coc-logo" src={logo} alt={COMPANY.name} />
        <div className="sns-coc-vrule" aria-hidden="true" />
        <dl className="sns-coc-contact">
          <dt>Location:</dt><dd>{COMPANY.location}</dd>
          <dt>Email:</dt><dd><a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a></dd>
          <dt>Contact:</dt><dd>{COMPANY.phones.map((p) => <span key={p} className="sns-coc-line">{p}</span>)}</dd>
          <dt>Website:</dt><dd>{COMPANY.website}</dd>
        </dl>
      </header>
      <div className="sns-coc-rule" aria-hidden="true" />
      <p className="sns-coc-date"><strong>Date:</strong> {code.dateLabel}</p>
      <h1 className="sns-coc-title">{code.title}</h1>
      <p className="sns-coc-subtitle">{code.subtitle}</p>
      {code.sections.map((s) => (
        <section key={s.n} aria-labelledby={`coc-h-${s.n}`}>
          <h2 className="sns-coc-h2" id={`coc-h-${s.n}`}>{s.n}. {s.heading}</h2>
          <Blocks blocks={s.blocks} />
        </section>
      ))}
      <section aria-labelledby={`coc-h-${code.acknowledgement.n}`}>
        <h2 className="sns-coc-h2" id={`coc-h-${code.acknowledgement.n}`}>{code.acknowledgement.n}. {code.acknowledgement.heading}</h2>
        <p className="sns-coc-p">{code.acknowledgement.text}</p>
        {signed ? <SignedLines copy={signed} /> : children}
      </section>
      <footer className="sns-coc-footer">
        <div className="sns-coc-rule right" aria-hidden="true" />
        <p className="sns-coc-tagline"><img src={globe} alt="" /><b>{COMPANY.tagline.blue}</b><b>{COMPANY.tagline.orange}</b></p>
        <p className="sns-coc-footline">{COMPANY.footerLine}</p>
      </footer>
    </article>
  )
}

// ---- the answer: Agree or Disagree, then the details --------------------------------------------------------------------------
function Field({ id, label, error, children }) {
  return (
    <div className="sns-coc-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p className="sns-coc-err" id={`${id}-error`} data-field-error="true">{error}</p>}
    </div>
  )
}

// The two boxes. Under "Agree" the person types three things and signs; under "Disagree" they may say why, and the answer is recorded
// (Update 55). Neither is saved until its button, and then only after one more "are you sure", because a signed copy and a recorded answer
// can never be changed. A person who disagreed can still change their mind and sign: the recorded answer stays.
//   disagreement : the person's recorded Disagree answer for this version, or null      onDisagree(reason) answers { ok, message }
function Answer({ profile, onSign, onDisagree = null, disagreement = null }) {
  const [choice, setChoice] = useState(null)                 // null | 'agree' | 'disagree'
  const [form, setForm] = useState(() => startingSignature(profile))
  const [errors, setErrors] = useState({})
  const [confirm, setConfirm] = useState(null)                // what is about to be signed, waiting for "Submit"
  const [reason, setReason] = useState('')                    // the optional reason for disagreeing
  const [reasonError, setReasonError] = useState('')
  const [confirmReason, setConfirmReason] = useState(null)    // the reason (possibly '') about to be recorded, waiting for "Record"
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [backToSubmit, setBackToSubmit] = useState(0)     // goes up each time the keyboard should return to the Submit button
  const [backToRecord, setBackToRecord] = useState(0)     // ... and to the Record button
  const formRef = useRef(null)
  const submitRef = useRef(null)
  const recordRef = useRef(null)
  const reasonRef = useRef(null)
  const disagreeFormRef = useRef(null)
  const confirmRef = useRef(null)
  const refs = { fullName: useRef(null), idNumber: useRef(null), phone: useRef(null) }
  const recorded = Boolean(disagreement)
  const asking = confirm !== null || confirmReason !== null

  useEffect(() => {
    if (choice === 'agree' && formRef.current && formRef.current.scrollIntoView) formRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    if (choice === 'disagree' && disagreeFormRef.current && disagreeFormRef.current.scrollIntoView) disagreeFormRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [choice])

  // Once the answer is recorded the form that recorded it is gone: nothing is left ticked.
  useEffect(() => { if (recorded) { setChoice((c) => (c === 'disagree' ? null : c)); setReason(''); setReasonError('') } }, [recorded])

  // The keyboard follows the "are you sure" box. It opens on Cancel (the safe answer to a question that cannot be undone). When it goes
  // away without a signature (Cancel, Escape, or the database saying no) the cursor goes back to Submit, where the person was, so it is never
  // lost behind the box. (Once signed, the reader brings the cursor back to Close: see ConductReader.)
  useEffect(() => {
    if (asking && confirmRef.current) { const cancel = confirmRef.current.querySelector('button'); if (cancel) cancel.focus() }
  }, [asking])
  useEffect(() => {
    if (backToSubmit && submitRef.current && !submitRef.current.disabled) submitRef.current.focus()
  }, [backToSubmit])
  useEffect(() => {
    if (backToRecord && recordRef.current && !recordRef.current.disabled) recordRef.current.focus()
  }, [backToRecord])
  const cancelConfirm = () => { setConfirm(null); setBackToSubmit((n) => n + 1) }
  const cancelRecord = () => { setConfirmReason(null); setBackToRecord((n) => n + 1) }
  // The box is a small dialog of its own: Escape closes only it, and Tab goes round its two buttons instead of out to the Code behind it.
  function confirmKeys(e, cancel) {
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); return }
    if (e.key !== 'Tab') return
    e.stopPropagation()
    const buttons = [...e.currentTarget.querySelectorAll('button')]
    if (buttons.length === 0) return
    const first = buttons[0], last = buttons[buttons.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  const pick = (which) => { setChoice((c) => (c === which ? null : which)); setErrors({}); setReasonError(''); setFailure('') }
  const set = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); setFailure('') }

  function submit(e) {
    e.preventDefault()
    if (busy) return
    const result = validateSignature(form)
    setErrors(result.errors)
    if (!result.ok) {
      const first = ['fullName', 'idNumber', 'phone'].find((k) => result.errors[k])
      if (first && refs[first].current) refs[first].current.focus()
      return
    }
    setConfirm(result.clean)
  }

  async function confirmed() {
    const clean = confirm
    setConfirm(null); setBusy(true); setFailure('')
    let answer
    try { answer = await onSign(clean) } catch { answer = { ok: false, message: 'Your signature could not be saved. Please try again.' } }
    setBusy(false)
    if (answer && !answer.ok) { setFailure(answer.message || 'Your signature could not be saved. Please try again.'); setBackToSubmit((n) => n + 1) }
  }

  function submitDisagree(e) {
    e.preventDefault()
    if (busy) return
    const result = validateReason(reason)
    setReasonError(result.error)
    if (!result.ok) { if (reasonRef.current) reasonRef.current.focus(); return }
    setConfirmReason(result.clean)
  }

  async function recorded_() {
    const clean = confirmReason
    setConfirmReason(null); setBusy(true); setFailure('')
    let answer
    try { answer = await onDisagree(clean) } catch { answer = { ok: false, message: 'Your answer could not be saved. Please try again.' } }
    setBusy(false)
    if (answer && !answer.ok) { setFailure(answer.message || 'Your answer could not be saved. Please try again.'); setBackToRecord((n) => n + 1) }
  }

  const left = DISAGREE_REASON_MAX - reasonLength(reason)
  return (
    <div className="sns-coc-answer no-print">
      <p className="sns-coc-answer-title" id="coc-answer-title">Your answer</p>
      <div className="sns-coc-choices" role="group" aria-labelledby="coc-answer-title">
        <label className="sns-coc-choice"><input type="checkbox" checked={choice === 'agree'} onChange={() => pick('agree')} /><span className="sns-coc-box" aria-hidden="true" /><span>Agree</span></label>
        <label className={`sns-coc-choice${recorded ? ' is-locked' : ''}`}><input type="checkbox" checked={choice === 'disagree'} disabled={recorded} onChange={() => pick('disagree')} /><span className="sns-coc-box" aria-hidden="true" /><span>Disagree</span></label>
      </div>

      {recorded && (
        <div className="sns-coc-note" role="status" data-coc-recorded="true">
          <p><strong>You recorded that you disagree</strong> on {signedOnLabel(disagreement.disagreedAt)}. The Director can see this, and it cannot be changed or removed.</p>
          {disagreement.reason && <p style={{ marginTop: '0.35rem' }}>Your reason: {disagreement.reason}</p>}
          <p style={{ marginTop: '0.35rem' }}>If you change your mind, tick Agree and sign. Your earlier answer stays on record.</p>
        </div>
      )}

      {choice === 'disagree' && !recorded && (
        <form ref={disagreeFormRef} onSubmit={submitDisagree} noValidate className="sns-coc-form" aria-label="Record that you disagree with the Code of Conduct">
          <p className="sns-coc-hint">Your answer is recorded with today's date and the Director can see it. Once you record it, it cannot be changed or removed. You can still tick Agree and sign later if you change your mind.</p>
          <Field id="coc-reason" label="What do you disagree with? (optional)" error={reasonError}>
            <textarea id="coc-reason" ref={reasonRef} className="sns-coc-input" rows={3} value={reason} aria-invalid={Boolean(reasonError)} aria-describedby={reasonError ? 'coc-reason-error coc-reason-count' : 'coc-reason-count'}
              onChange={(e) => { setReason(e.target.value); setReasonError(''); setFailure('') }} />
          </Field>
          <p id="coc-reason-count" className={`sns-coc-count${left < 0 ? ' over' : ''}`}>{left >= 0 ? `${left} letters left` : `${-left} letters too many`}</p>
          {failure && <p className="sns-coc-err" role="alert">{failure}</p>}
          <button type="submit" ref={recordRef} className="sns-coc-submit" disabled={busy}>{busy ? 'Recording…' : 'Record that I disagree'}</button>
        </form>
      )}

      {choice === 'agree' && (
        <form ref={formRef} onSubmit={submit} noValidate className="sns-coc-form" aria-label="Sign the Code of Conduct">
          <p className="sns-coc-hint">Type your details as they are on your ID. They are your signature. Once you submit, they cannot be edited.</p>
          <Field id="coc-fullname" label="Full Name" error={errors.fullName}>
            <input id="coc-fullname" ref={refs.fullName} className="sns-coc-input" autoComplete="name" value={form.fullName} aria-invalid={Boolean(errors.fullName)} aria-describedby={errors.fullName ? 'coc-fullname-error' : undefined} onChange={(e) => set('fullName', e.target.value)} />
          </Field>
          <Field id="coc-idnumber" label="ID Number" error={errors.idNumber}>
            <input id="coc-idnumber" ref={refs.idNumber} className="sns-coc-input" autoComplete="off" value={form.idNumber} aria-invalid={Boolean(errors.idNumber)} aria-describedby={errors.idNumber ? 'coc-idnumber-error' : undefined} onChange={(e) => set('idNumber', e.target.value)} />
          </Field>
          <Field id="coc-phone" label="Phone Number" error={errors.phone}>
            <input id="coc-phone" ref={refs.phone} type="tel" inputMode="tel" className="sns-coc-input" autoComplete="tel" value={form.phone} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? 'coc-phone-error' : undefined} onChange={(e) => set('phone', e.target.value)} />
          </Field>
          <p className="sns-coc-deptline"><strong>Department:</strong> <DepartmentBoxes department={profile.department} /> <span className="sns-coc-faint">(from your profile)</span></p>
          {failure && <p className="sns-coc-err" role="alert">{failure}</p>}
          <button type="submit" ref={submitRef} className="sns-coc-submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</button>
        </form>
      )}

      {confirm && (
        <div data-coc-confirm="true" ref={confirmRef} onKeyDown={(e) => confirmKeys(e, cancelConfirm)}>
          <ConfirmDialog
            title="Sign the Code of Conduct?"
            confirmLabel="Submit"
            message={<>Once you submit, this is your signed copy and it cannot be edited or removed.<br /><br /><strong>Full Name:</strong> {confirm.fullName}<br /><strong>ID Number:</strong> {confirm.idNumber}<br /><strong>Phone Number:</strong> {confirm.phone}<br /><strong>Department:</strong> {departmentLabel(profile.department)}</>}
            onCancel={cancelConfirm}
            onConfirm={confirmed}
          />
        </div>
      )}

      {confirmReason !== null && (
        <div data-coc-confirm="true" ref={confirmRef} onKeyDown={(e) => confirmKeys(e, cancelRecord)}>
          <ConfirmDialog
            title="Record that you disagree?"
            confirmLabel="Record"
            message={<>This records that you disagree with the Code of Conduct. The Director will see it with today's date, and it cannot be changed or removed. You can still sign later if you change your mind.{confirmReason ? <><br /><br /><strong>Your reason:</strong> {confirmReason}</> : null}</>}
            onCancel={cancelRecord}
            onConfirm={recorded_}
          />
        </div>
      )}
    </div>
  )
}

// ---- the reader: the Code full screen -----------------------------------------------------------------------------------------
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// code : the version to read      acceptance : the signed copy for it (then the lines at the bottom are filled in), or null
// profile + onSign : given when the person reading may sign for themselves (onSign(clean) answers { ok, message })
// disagreement + onDisagree (Update 55): the person's recorded "Disagree" for this version, and how to record one (onDisagree(reason) answers { ok, message })
// Without onSign it is only a reader: an admin looking at someone else's signed copy.
export function ConductReader({ code, acceptance = null, profile = null, onSign = null, disagreement = null, onDisagree = null, onClose }) {
  const root = useRef(null)
  const closeButton = useRef(null)
  const canSign = Boolean(onSign && profile && !acceptance)

  useEffect(() => {
    const before = document.activeElement
    document.body.classList.add('sns-coc-open')
    if (closeButton.current) closeButton.current.focus()
    return () => {
      document.body.classList.remove('sns-coc-open')
      if (before && before.focus) before.focus()
    }
  }, [])

  // Once the copy is signed, or the Disagree answer is recorded (Update 55), the form and the button the cursor was on are gone: bring the
  // cursor back inside the reader (on Close) so Tab and Escape keep working. It does nothing while the cursor is already somewhere in the reader.
  const answered = Boolean(acceptance || disagreement)
  useEffect(() => {
    if (answered && root.current && closeButton.current && !root.current.contains(document.activeElement)) closeButton.current.focus()
  }, [answered])

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.stopPropagation(); onClose(); return
    }
    if (e.key !== 'Tab' || !root.current) return
    const nodes = [...root.current.querySelectorAll(FOCUSABLE)]
    if (nodes.length === 0) return
    const first = nodes[0], last = nodes[nodes.length - 1]
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  return createPortal(
    <div ref={root} className="sns-coc-overlay" role="dialog" aria-modal="true" aria-label="Code of Conduct" onKeyDown={onKeyDown}>
      <div className="sns-coc-bar no-print">
        <p className="sns-coc-bar-title"><ScrollText size={18} aria-hidden="true" /> <span>Code of Conduct</span> <span className="sns-coc-bar-date">{code.dateLabel}</span></p>
        <div className="sns-coc-bar-actions">
          {acceptance && <button type="button" className="sns-btn-secondary" onClick={() => window.print()}><Printer size={15} aria-hidden="true" /> Print / Save as PDF</button>}
          <button type="button" ref={closeButton} className="sns-btn-secondary" onClick={onClose}><X size={16} aria-hidden="true" /> Close</button>
        </div>
      </div>
      <div className="sns-coc-scroll">
        <CodePaper code={code} signed={acceptance}>
          {canSign && <Answer profile={profile} onSign={onSign} onDisagree={onDisagree} disagreement={disagreement} />}
        </CodePaper>
      </div>
    </div>,
    document.body,
  )
}

// ---- "My profile" > Code of Conduct ---------------------------------------------------------------------------------------------
// The tab inside the profile window. It says whether the person has signed and opens the reader.
//   profile : the person      acceptances : the signed copies the person can see (their own)      loaded / error : did reading them work
//   onSign(clean) : saves a signature, answering { ok, message }
//   disagreements (Update 55) : the "Disagree" answers the person can see (their own)      onDisagree(reason) : records one, answering { ok, message }
export function ConductTab({ profile, acceptances = [], disagreements = [], loaded = true, error = '', onSign, onDisagree = null }) {
  const [reading, setReading] = useState(null)             // the version being read
  const code = currentCode()
  const mine = signedCopy(acceptances, profile.id, code.version)
  const disagreed = disagreementFor(disagreements, profile.id, code.version)
  const earlier = acceptances.filter((a) => a.userId === profile.id && a.codeVersion !== code.version && codeForVersion(a.codeVersion))
    .sort((a, b) => String(b.codeVersion).localeCompare(String(a.codeVersion)))
  const readingCode = reading ? codeForVersion(reading) : null
  const readingCopy = reading ? signedCopy(acceptances, profile.id, reading) : null

  return (
    <div>
      <h4 className="sns-display" style={{ fontWeight: 700, fontSize: '0.98rem', marginBottom: '0.25rem' }}>Code of Conduct</h4>
      <p className="sns-text-soft" style={{ fontSize: '0.84rem', marginBottom: '1rem' }}>
        How we work at Swahili Net Solution ({code.dateLabel}). Open it, read it, then tick Agree or Disagree. If you agree, you type your full name, ID number and phone number and submit. If you disagree, you can say why, and your answer is recorded. After you submit, it cannot be edited.
      </p>
      {error ? <ErrorBanner message={error} /> : !loaded ? <p className="sns-text-faint" style={{ fontSize: '0.85rem' }}>Loading…</p> : (
        <div className="sns-card" style={{ padding: '1rem 1.1rem' }}>
          {mine ? (
            <>
              <p className="flex items-center gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                <span className="sns-badge sns-badge-done"><Lock size={12} aria-hidden="true" /> Signed</span>
                <span style={{ fontSize: '0.85rem' }}>on {signedOnLabel(mine.acceptedAt)} as <strong>{mine.fullName}</strong></span>
              </p>
              <button type="button" className="sns-btn-secondary" onClick={() => setReading(code.version)}>View signed copy</button>
            </>
          ) : (
            <>
              <p className="flex items-center gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.6rem' }}>
                {disagreed
                  ? <><span className="sns-badge sns-badge-overdue">Disagreed</span><span style={{ fontSize: '0.85rem' }}>on {signedOnLabel(disagreed.disagreedAt)}. Not signed.</span></>
                  : <span className="sns-badge sns-badge-progress">Not signed yet</span>}
                {profile.role === 'admin' && <span className="sns-text-faint" style={{ fontSize: '0.8rem' }}>The Code is asked of members. Admins can read it and sign too.</span>}
              </p>
              {disagreed && disagreed.reason && <p className="sns-text-soft" style={{ fontSize: '0.84rem', marginBottom: '0.6rem' }}>Your reason: {disagreed.reason}</p>}
              <button type="button" className="sns-btn-primary" onClick={() => setReading(code.version)}>{disagreed ? 'Open the Code' : 'Read and sign'}</button>
            </>
          )}
        </div>
      )}
      {earlier.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <p className="sns-eyebrow sns-text-faint" style={{ marginBottom: '0.4rem' }}>Earlier versions you signed</p>
          {earlier.map((a) => (
            <p key={a.id} className="flex items-center gap-2" style={{ fontSize: '0.84rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
              <span>{codeForVersion(a.codeVersion).dateLabel}: signed {signedOnLabel(a.acceptedAt)}</span>
              <button type="button" className="sns-btn-link" onClick={() => setReading(a.codeVersion)}>View signed copy</button>
            </p>
          ))}
        </div>
      )}
      {readingCode && <ConductReader code={readingCode} acceptance={readingCopy} profile={profile} onSign={reading === CURRENT_CODE_VERSION ? onSign : null}
        disagreement={reading === CURRENT_CODE_VERSION ? disagreed : null} onDisagree={reading === CURRENT_CODE_VERSION ? onDisagree : null} onClose={() => setReading(null)} />}
    </div>
  )
}

// ---- on a member's dashboard --------------------------------------------------------------------------------------------------
// The notice at the top of a member's dashboard until they have signed. It opens "My profile" on the Code of Conduct tab.
//   state : 'unsigned' (not answered yet) | 'disagreed' (Update 55: the person recorded that they disagree) | anything else (nothing shown)
export function ConductBanner({ state, onOpen }) {
  if (state === 'disagreed') {
    return (
      <section className="sns-conduct-banner" aria-label="You disagreed with the Code of Conduct">
        <ScrollText size={20} className="sns-conduct-banner-icon" aria-hidden="true" />
        <div className="sns-conduct-banner-text">
          <p className="sns-conduct-banner-title">You recorded that you disagree with the Code of Conduct</p>
          <p>The Director can see your answer. Please speak to the Director about it. If you change your mind, you can still read the Code again and sign it.</p>
        </div>
        <button type="button" className="sns-btn-primary sns-conduct-banner-btn" onClick={onOpen}>Open the Code</button>
      </section>
    )
  }
  if (state !== 'unsigned') return null
  return (
    <section className="sns-conduct-banner" aria-label="The Code of Conduct is not signed">
      <ScrollText size={20} className="sns-conduct-banner-icon" aria-hidden="true" />
      <div className="sns-conduct-banner-text">
        <p className="sns-conduct-banner-title">Please read and sign the Code of Conduct</p>
        <p>Open it from your profile, read it, then tick Agree or Disagree. If you agree, add your full name, ID number and phone number and submit.</p>
      </div>
      <button type="button" className="sns-btn-primary sns-conduct-banner-btn" onClick={onOpen}>Read and sign</button>
    </section>
  )
}

// ---- what an admin sees -------------------------------------------------------------------------------------------------------
// A small badge for a person in the staff list: signed or not. Nothing for an admin who has not signed (nothing is asked of an admin).
export function ConductBadge({ person, acceptances, disagreements = [] }) {
  const state = conductAnswer(person, acceptances, disagreements)
  if (state === 'signed') return <span className="sns-badge sns-badge-done" title="Has signed the Code of Conduct"><Lock size={11} aria-hidden="true" /> Code signed</span>
  if (state === 'disagreed') {
    const when = signedOnLabel((disagreementFor(disagreements, person.id) || {}).disagreedAt)
    return <span className="sns-badge sns-badge-overdue" title={`Recorded that they disagree with the Code of Conduct on ${when}`}>Code disagreed</span>
  }
  if (state === 'unsigned') return <span className="sns-badge sns-badge-progress" title="Has not signed the Code of Conduct yet">Code not signed</span>
  return null
}

// The Code of Conduct part of a person's page for an admin (the page puts it in its own titled box): whether they signed, and their signed
// copy to read and print. Update 55: and whether they recorded that they disagree (with their reason), even if they signed afterwards.
export function ConductStatus({ person, acceptances = [], disagreements = [], loaded = true, error = '' }) {
  const [open, setOpen] = useState(false)
  const code = currentCode()
  const copy = signedCopy(acceptances, person.id, code.version)
  const copyCode = copy ? codeForVersion(copy.codeVersion) : null
  const disagreed = disagreementFor(disagreements, person.id, code.version)
  if (error) return <p className="sns-text-soft" style={{ fontSize: '0.85rem' }}>{error}</p>
  if (!loaded) return <p className="sns-text-faint" style={{ fontSize: '0.85rem' }}>Loading…</p>
  const disagreedLine = disagreed && (
    <p data-coc-disagreed="true" className="sns-text-soft" style={{ fontSize: '0.84rem', marginTop: '0.5rem' }}>
      <strong>Disagreed</strong> on {signedOnLabel(disagreed.disagreedAt)}. {disagreed.reason ? <>Reason: {disagreed.reason}</> : 'No reason was given.'}
    </p>
  )
  if (!copy) {
    return (
      <div>
        <p className="flex items-center gap-2" style={{ fontSize: '0.85rem', flexWrap: 'wrap' }}>
          {disagreed ? <span className="sns-badge sns-badge-overdue">Disagreed</span> : <span className="sns-badge sns-badge-progress">Not signed yet</span>}
          <span className="sns-text-soft">{person.role === 'admin' ? 'The Code is asked of members.' : `${person.fullName} has not signed the Code of Conduct (${code.dateLabel}).`}</span>
        </p>
        {disagreedLine}
      </div>
    )
  }
  return (
    <div>
      <p className="flex items-center gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.6rem' }}>
        <span className="sns-badge sns-badge-done"><Lock size={12} aria-hidden="true" /> Signed</span>
        <span style={{ fontSize: '0.85rem' }}>on {signedOnLabel(copy.acceptedAt)} as <strong>{copy.fullName}</strong></span>
      </p>
      <button type="button" className="sns-btn-secondary" onClick={() => setOpen(true)}>View signed copy</button>
      {disagreedLine}
      {open && copyCode && <ConductReader code={copyCode} acceptance={copy} onClose={() => setOpen(false)} />}
    </div>
  )
}
