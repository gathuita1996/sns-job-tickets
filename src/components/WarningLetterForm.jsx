import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, FileWarning, X } from 'lucide-react'
import LetterPreview from './LetterPreview'
import { prepareLetter } from '../lib/letterFile'
import { letterEmailNotice } from '../lib/letterApi'
import { SMALLEST, WARNING_LETTER_MAX_PAGES, describeLayout } from '../lib/letterLayout'
import {
  ATT_NOT, DAYS_RANGE, DELIVERY, JOB_TITLE_OTHER, LEVEL_NAME, LIMITS, MONTHS_CHOICES, NATURES, NATURE_ISSUE, NATURE_LABEL, OPTION_LETTER, SUPPORT,
  addMonthsClamped, jobTitleChoice, lettersIn, normalizeContent, requiredFields, startingDraft, tidy, validateLetter, warningLevel,
} from '../lib/warningLetter'
import { useModal } from '../lib/useModal'
import { useJobTitles } from './JobTitleField'
import SignatureField from './SignatureField'
import { useSavedSignatures } from './SignaturesContext'
import { NO_CHOICE, hasSignature, keepChoice } from '../lib/signatureChoice'

// The Director's form for a warning letter (Update 55). The Director picks the option (A, B or C: first, second or final warning), then the nature
// of the concern, then fills in every blank of the template (the parts that were in {curly braces}). The letter is drawn beside the form as it
// is typed (page after page, on the company letterhead), with the blanks still to fill shown as {curly braces}, and a note says how many pages it takes and how large the text is. Nothing is saved until
// "Issue the letter" is pressed and confirmed.
//   member    the person the letter is for         letters  every letter (to know the standing and fill in the earlier warnings)
//   today     the Kenya day as "YYYY-MM-DD"        onSubmit({ level, nature, months, content, signature }) -> { ok, message?, letter?, email? }
// Update 59: the letter is signed by the Director before it is issued (step 10): he draws his signature or chooses one he saved, it appears on the letter
// in the preview, and the letter cannot be issued without it.
const OPTION_TEXT = {
  1: 'A first formal warning. It follows a verbal discussion or our observations.',
  2: 'A second warning, after a first written warning when the improvement has not been achieved or the matter has recurred.',
  3: 'The final warning, after earlier warning(s), when the matter remains unresolved or has recurred. The last step before further disciplinary action.',
}
const FIELD = {
  job_title: { label: 'Job title', hint: 'Shown under the name at the top of the letter. Choose from the list, or choose Other to type a different title.' },
  first_name: { label: 'First name', hint: 'Shown in "Dear …,".' },
  issue: { label: 'The issue (in the heading)', ph: 'e.g. POOR ATTENDANCE / LATENESS', hint: 'The heading reads "RE: … WRITTEN WARNING – ISSUE", in capital letters.' },
  delivery: { type: 'select', label: 'How the letter is delivered', options: DELIVERY },
  a_basis: { type: 'radio', label: 'This first warning follows', options: [['verbal', 'a verbal discussion'], ['observed', 'our observations']] },
  a_verbal_date: { type: 'date', label: 'Date of the verbal discussion' },
  b_first_date: { type: 'date', label: 'Date of the first written warning' },
  c_earlier_dates: { label: 'Dates of the earlier warning(s)', ph: 'e.g. 1 October 2026 and 5 November 2026', hint: 'Filled in from the letters already in the system; change it if needed.' },
  att_dates: { long: true, label: 'Dates (and times) the person was absent or late', ph: 'e.g. 3 December (arrived 9:40 am), 4 December (absent)', hint: 'Reads: "Company records show that you were absent or late on the following dates: …".' },
  att_not: { type: 'ticks', label: 'The person did not …', options: ATT_NOT, hint: 'Reads: "You did not … ".' },
  perf_dates: { label: 'Date(s)', ph: 'e.g. 12 and 13 December 2026', hint: 'Reads: "On <date(s)>, you …".' },
  perf_what: { long: true, label: 'What was not done to the standard', ph: 'e.g. you did not complete the router installation at the customer site', hint: 'Continues "On <date(s)>, …". Write it as "you …".' },
  perf_impact: { long: true, label: 'The impact on the Company or customers', ph: 'e.g. a customer without internet for two days', hint: 'Reads: "The impact on the Company or customers was …".' },
  mis_date: { type: 'date', label: 'Date it happened' },
  mis_act: { long: true, label: 'What the person did', ph: 'e.g. collected KSh 3,500 from a customer and did not hand it to the office the same day', hint: 'Reads: "On <date>, you …".' },
  mis_policy: { long: true, label: 'The policy or rule that was broken', ph: 'e.g. the Company cash-handling policy', hint: 'Reads: "This breaches …".' },
  mis_reason: { long: true, label: 'Why the Company treats it seriously', ph: 'e.g. it concerns the security of company money', hint: 'Reads: "The Company treats such conduct seriously because …".' },
  ins_date: { type: 'date', label: 'Date of the instruction' },
  ins_how: { type: 'radio', label: 'What the person did with it', options: [['refused', 'Refused the instruction'], ['failed', 'Failed to follow it']] },
  ins_supervisor: { label: 'Who gave the instruction', ph: 'e.g. Grace Wanjiru, your supervisor', hint: 'Reads: "… an instruction from …".' },
  ins_instruction: { long: true, label: 'What the instruction was', ph: 'e.g. to attend the Friday team meeting', hint: 'Reads: "… namely …".' },
  d_dates: { label: 'Date(s) of incident', ph: 'e.g. 3, 4 and 7 December 2026' },
  d_place: { label: 'Place', ph: 'e.g. Ukunda office' },
  d_witnesses: { label: 'Witnesses / records', ph: 'e.g. Attendance register; Grace Wanjiru' },
  d_raised: { label: 'Date the matter was raised with the person', ph: 'e.g. 8 December 2026, in a meeting with their supervisor' },
  d_explanation: { long: true, label: 'The person’s explanation (summary)', ph: 'e.g. They said the matatu was delayed.' },
  d_previous: { label: 'Previous warnings', hint: 'Filled in from the letters already in the system; change it if needed.' },
  r_date: { type: 'date', label: 'Date the person was given the chance to explain' },
  r_where: { label: 'Where (and at what time)', ph: 'e.g. the Ukunda office at 10:00 am', hint: 'Reads: "… on <date> at …".' },
  r_finding: { type: 'radio', label: 'What the Company found', options: [['inadequate', 'The explanation did not adequately address the concern'], ['substantiated', 'The concern is substantiated']] },
  r_days: { type: 'number', label: 'Days the person has to respond in writing', hint: `Whole days, ${DAYS_RANGE.min} to ${DAYS_RANGE.max} (the usual is ${DAYS_RANGE.standard}).` },
  e1: { label: 'What is required (first)', ph: 'e.g. Arrive at work by 8:00 am every working day', hint: 'Shown as a bullet after "With immediate effect, the Company requires you to:".' },
  e2: { label: 'What is required (second, optional)' },
  e3: { label: 'What is required (third, optional)' },
  review_date: { type: 'date', label: 'Date progress will be reviewed' },
  review_by: { label: 'Reviewed by', ph: 'e.g. Grace Wanjiru' },
  support: { type: 'ticks', label: 'Support available to the person', options: SUPPORT },
  sign_name: { label: 'Signed by', hint: 'The name under the signature line.' },
  sign_title: { label: 'Position' },
}
const NATURE_FIELDS = {
  attendance: ['att_dates', 'att_not'],
  performance: ['perf_dates', 'perf_what', 'perf_impact'],
  misconduct: ['mis_date', 'mis_act', 'mis_policy', 'mis_reason'],
  insubordination: ['ins_date', 'ins_how', 'ins_supervisor', 'ins_instruction'],
}
const LEVEL_FIELDS = { 1: ['a_basis', 'a_verbal_date'], 2: ['b_first_date'], 3: ['c_earlier_dates'] }

function Step({ n, title, hint, children }) {
  return (
    <section className="sns-wl-step" aria-labelledby={`wl-step-${n}`}>
      <h4 id={`wl-step-${n}`} className="sns-wl-step-title"><span className="sns-wl-step-n" aria-hidden="true">{n}</span>{title}</h4>
      {hint && <p className="sns-text-soft" style={{ fontSize: '0.78rem', margin: '-0.2rem 0 0.7rem 2.1rem' }}>{hint}</p>}
      <div className="sns-wl-step-body">{children}</div>
    </section>
  )
}

export default function WarningLetterForm({ member, letters, today, onSubmit, onClose }) {
  // Update 57: the job titles offered are the company's shared list (the four it started with and any added with "Other" at sign-up); "Other" here is for a
  // title the letter needs once: it goes on the letter and is not added to the list.
  const { titles } = useJobTitles()
  const initial = useMemo(() => startingDraft({ member, letters, today, titles }), [member, letters, today])    // eslint-disable-line react-hooks/exhaustive-deps
  const standing = warningLevel(letters, member.id, today)
  const [level, setLevel] = useState(initial.level)
  const [nature, setNature] = useState('')
  const [months, setMonths] = useState(initial.months)
  const [monthsPicked, setMonthsPicked] = useState(false)
  const [content, setContent] = useState(initial.content)
  const [titleChoice, setTitleChoice] = useState(() => jobTitleChoice(initial.content.job_title, titles))     // what the job title dropdown shows: a listed title, Other, or nothing yet
  const otherTitle = useRef(titles.includes(initial.content.job_title) ? '' : initial.content.job_title || '')   // the words typed for Other, kept if the Director looks at the list and comes back
  const [touched, setTouched] = useState({})
  const [attempted, setAttempted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [pane, setPane] = useState('form')
  const [done, setDone] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const [sign, setSign] = useState(NO_CHOICE)                  // the Director's signature, as the signature box describes it (src/lib/signatureChoice.js)
  const signatures = useSavedSignatures()
  const bodyRef = useRef(null)
  const rootRef = useRef(null)
  const submitRef = useRef(null)
  const confirmRef = useRef(null)
  const leaveRef = useRef(null)
  const doneRef = useRef(null)

  // Closing a form that has been filled in asks first (Escape, the cross and Cancel all lead there), so a slip of a key does not throw away a long letter.
  const startedAs = useRef(null)
  if (startedAs.current === null) startedAs.current = JSON.stringify([initial.level, '', initial.months, initial.content])
  const dirty = !done && JSON.stringify([level, nature, months, content]) !== startedAs.current          // (the signature box appears only once the nature is chosen, which is already a change)
  const backToForm = () => {
    setLeaving(false); setConfirming(false)
    setTimeout(() => { if (submitRef.current) submitRef.current.focus() }, 0)
  }
  const requestClose = () => {
    if (busy) return
    if (dirty) { setConfirming(false); setLeaving(true) } else onClose()
  }
  // Escape goes back one step at a time: the question about leaving, then the last look at the letter, then the window itself
  useModal(rootRef, {
    onEscape: () => { if (busy) return; if (done) onClose(); else if (leaving || confirming) backToForm(); else requestClose() },
    initialFocus: (root) => root.querySelector('[data-wl-level-group] input:checked') || root.querySelector('[data-wl-level-group] input'),
  })
  useEffect(() => { if (leaving && leaveRef.current) leaveRef.current.focus() }, [leaving])
  useEffect(() => { if (confirming && confirmRef.current) confirmRef.current.focus() }, [confirming])
  useEffect(() => { if (done && doneRef.current) doneRef.current.focus() }, [done])

  const set = (key, value) => setContent((c) => ({ ...c, [key]: value }))
  const touch = (key) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }))
  // the job title: a title from the list is the title itself; Other brings back the words typed for it (empty the first time)
  const pickTitle = (choice) => {
    setTitleChoice(choice)
    set('job_title', choice === '' ? '' : choice === JOB_TITLE_OTHER ? otherTitle.current : choice)
    touch('job_title')
    setConfirming(false)
  }
  const pickLevel = (lvl) => {
    setLevel(lvl)
    if (!monthsPicked) setMonths(lvl === 1 ? 6 : 12)
    setConfirming(false)
  }
  const pickNature = (n) => {
    setContent((c) => (!c.issue || (nature && c.issue === NATURE_ISSUE[nature]) ? { ...c, issue: NATURE_ISSUE[n] } : c))
    setNature(n)
    setConfirming(false)
  }

  const validation = useMemo(() => validateLetter({ level, nature, months, content }, today), [level, nature, months, content, today])
  const shownError = (key) => (attempted || touched[key] ? validation.errors[key] : undefined)

  // the page, drawn as it is typed (a little behind the typing, so typing stays smooth)
  const draft = useDeferredValue({ level, nature, months, content, signature: sign.signature })
  const prepared = useMemo(() => prepareLetter({
    level: draft.level, nature: draft.nature, months: draft.months, letterDate: today, refYear: Number(today.slice(0, 4)), refNo: null,
    memberName: member.fullName, memberDepartment: member.department, memberNumber: member.employeeNumber, content: normalizeContent(draft.level, draft.nature, draft.content),
    directorSignature: draft.signature || null,
  }, { blanks: true }), [draft, today, member])
  const fits = prepared.layout.fits
  const size = prepared.layout.size
  const pageCount = prepared.layout.pageCount

  function renderField(key) {
    const spec = FIELD[key]
    if (!spec) return null
    const id = `wl-${key}`
    const error = shownError(key)
    const value = content[key]
    const wrap = (inner, { counter } = {}) => (
      <div className="sns-wl-field" data-wl-field={key} key={key}>
        <div className="sns-wl-labelrow">
          <label htmlFor={id}>{spec.label}</label>
          {counter != null && <span className="sns-wl-count" data-over={counter > LIMITS[key] ? 'true' : 'false'} aria-hidden="true">{counter}/{LIMITS[key]}</span>}
        </div>
        {inner}
        {spec.hint && !error && <p className="sns-wl-hint">{spec.hint}</p>}
        {error && <p className="sns-wl-error" data-field-error="true" role="alert">{error}</p>}
      </div>
    )
    if (key === 'job_title') {
      const other = titleChoice === JOB_TITLE_OTHER
      const typed = typeof value === 'string' ? value : ''
      const message = error && (titleChoice === '' ? 'Choose the job title from the list.' : other && !tidy(typed) ? 'Type the job title.' : error)
      return (
        <div className="sns-wl-field" data-wl-field="job_title" key={key}>
          <div className="sns-wl-labelrow"><label htmlFor="wl-job_title_choice">{spec.label}</label></div>
          <select id="wl-job_title_choice" className="sns-input" value={titleChoice} onChange={(e) => pickTitle(e.target.value)} onBlur={() => touch(key)}
            aria-invalid={error && !other ? 'true' : undefined} data-wl-job-title="true">
            <option value="">Select the job title…</option>
            {titles.map((t) => <option key={t} value={t}>{t}</option>)}
            <option value={JOB_TITLE_OTHER}>Other (type the job title)</option>
          </select>
          {other && (
            <div className="sns-wl-other" data-wl-field="job_title_other">
              <div className="sns-wl-labelrow">
                <label htmlFor="wl-job_title">Job title (Other)</label>
                <span className="sns-wl-count" data-over={lettersIn(tidy(typed)) > LIMITS.job_title ? 'true' : 'false'} aria-hidden="true">{lettersIn(tidy(typed))}/{LIMITS.job_title}</span>
              </div>
              <input id="wl-job_title" type="text" className="sns-input" value={typed} placeholder="Type the job title" aria-invalid={error ? 'true' : undefined} data-wl-job-title-other="true"
                onChange={(e) => { const v = e.target.value.replace(/[\r\n\t]+/g, ' '); otherTitle.current = v; set(key, v) }} onBlur={() => touch(key)} />
            </div>
          )}
          {spec.hint && !message && <p className="sns-wl-hint">{spec.hint}</p>}
          {message && <p className="sns-wl-error" data-field-error="true" role="alert">{message}</p>}
        </div>
      )
    }
    if (spec.type === 'select') {
      return wrap(<select id={id} className="sns-input" value={value || ''} onChange={(e) => set(key, e.target.value)} onBlur={() => touch(key)} aria-invalid={error ? 'true' : undefined}>
        {Object.entries(spec.options).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>)
    }
    if (spec.type === 'date') {
      const review = key === 'review_date'
      return wrap(<input id={id} type="date" className="sns-input" value={value || ''} min={review ? today : '2000-01-01'} max={review ? addMonthsClamped(today, 24) : today}
        onChange={(e) => set(key, e.target.value)} onBlur={() => touch(key)} aria-invalid={error ? 'true' : undefined} />)
    }
    if (spec.type === 'number') {
      return wrap(<input id={id} type="number" inputMode="numeric" className="sns-input" style={{ maxWidth: '8rem' }} min={DAYS_RANGE.min} max={DAYS_RANGE.max} step={1} value={value ?? ''}
        onChange={(e) => set(key, e.target.value)} onBlur={() => touch(key)} aria-invalid={error ? 'true' : undefined} />)
    }
    if (spec.type === 'radio') {
      return (
        <fieldset className="sns-wl-field sns-wl-group" data-wl-field={key} key={key}>
          <legend>{spec.label}</legend>
          <div className="sns-wl-choices">
            {spec.options.map(([k, text]) => (
              <label key={k} className="sns-wl-choice"><input type="radio" name={id} value={k} checked={value === k} onChange={() => set(key, k)} data-wl-choice={`${key}:${k}`} /> <span>{text}</span></label>
            ))}
          </div>
        </fieldset>
      )
    }
    if (spec.type === 'ticks') {
      const ticked = Array.isArray(value) ? value : []
      return (
        <fieldset className="sns-wl-field sns-wl-group" data-wl-field={key} key={key} aria-invalid={error ? 'true' : undefined}>
          <legend>{spec.label}</legend>
          <div className="sns-wl-choices">
            {Object.entries(spec.options).map(([k, text]) => (
              <label key={k} className="sns-wl-choice">
                <input type="checkbox" checked={ticked.includes(k)} data-wl-tick={`${key}:${k}`}
                  onChange={(e) => { set(key, e.target.checked ? [...ticked, k] : ticked.filter((x) => x !== k)); touch(key) }} /> <span>{text}</span>
              </label>
            ))}
          </div>
          {spec.hint && !error && <p className="sns-wl-hint">{spec.hint}</p>}
          {error && <p className="sns-wl-error" data-field-error="true" role="alert">{error}</p>}
        </fieldset>
      )
    }
    const text = typeof value === 'string' ? value : ''
    const common = {
      id, className: 'sns-input', value: text, placeholder: spec.ph, 'aria-invalid': error ? 'true' : undefined,
      onChange: (e) => set(key, e.target.value.replace(/[\r\n\t]+/g, ' ')), onBlur: () => touch(key),
    }
    return wrap(spec.long ? <textarea {...common} rows={2} /> : <input type="text" {...common} />, { counter: lettersIn(text.replace(/\s+/g, ' ').trim()) })
  }

  const levelFields = LEVEL_FIELDS[level].filter((k) => k !== 'a_verbal_date' || content.a_basis === 'verbal')
  // the signature is asked for last, and only once something has been tried (as with every other box)
  const signed = hasSignature(sign)
  const signError = attempted && !signed ? (sign.problem || 'Draw your signature, or choose one you saved. A letter cannot be issued without your signature.') : ''
  const attempt = () => {
    setAttempted(true); setProblem('')
    const bad = Object.keys(validation.errors)
    if (bad.length > 0 || !nature || !signed) {
      setConfirming(false); setPane('form')
      setTimeout(() => {
        const el = bodyRef.current && (bodyRef.current.querySelector('[aria-invalid="true"]') || bodyRef.current.querySelector('[data-wl-nature-group]'))
        if (el) { el.scrollIntoView({ block: 'center' }); if (typeof el.focus === 'function') el.focus() }
      }, 0)
      return
    }
    if (!fits) { setProblem(`This letter is too long: even set at ${SMALLEST} pt it would need ${pageCount} pages, and the most is ${WARNING_LETTER_MAX_PAGES}. Shorten the longest entries.`); return }
    setConfirming(true)
  }
  async function issue() {
    if (busy) return
    setBusy(true); setProblem('')
    try {
      const result = await onSubmit({ level, nature, months, content: validation.content, signature: sign.signature })
      if (result && result.ok) {
        // the letter is issued and signed whatever happens next; keeping the signature for later letters is done after, and is only reported
        const kept = await keepChoice(sign, signatures.save)
        setDone({ ...result, kept }); setConfirming(false)
      }
      else { setProblem((result && result.message) || 'The letter could not be issued. Please try again.'); setConfirming(false) }
    } catch {
      setProblem('The letter could not be issued. Please check the connection and try again.'); setConfirming(false)
    } finally { setBusy(false) }
  }

  return (
    <div ref={rootRef} className="no-print sns-letter-overlay" role="dialog" aria-modal="true" aria-label={`Issue a warning letter to ${member.fullName}`}>
      <div className={`sns-card sns-fade-in sns-letter-modal${done ? ' sns-letter-modal-done' : ''}`}>
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '0.9rem 1.2rem', gap: '0.75rem' }}>
          <div style={{ minWidth: 0 }}>
            <h3 className="sns-display" style={{ fontWeight: 700 }}>{done ? 'Warning letter issued' : 'Issue a warning letter'}</h3>
            <p className="sns-text-soft" style={{ fontSize: '0.78rem', overflowWrap: 'anywhere' }}>{member.fullName}{member.title ? ` · ${member.title}` : ''}</p>
          </div>
          <button type="button" onClick={requestClose} disabled={busy} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>

        {done ? (
          <div className="sns-wl-done" data-wl-done="true" style={{ padding: '1.4rem' }}>
            <p className="flex items-center gap-2" style={{ fontWeight: 700 }}><Check size={18} style={{ color: 'var(--confirmed)' }} aria-hidden="true" /> The letter has been issued to {member.fullName}.</p>
            <p className="sns-text-soft" style={{ fontSize: '0.86rem', margin: '0.6rem 0' }}>
              {done.letter ? <>Reference <strong className="sns-mono">SNS/HR/WL/{done.letter.refYear}/{String(done.letter.refNo).padStart(3, '0')}</strong>. </> : null}
              They are told in the app the next time they open it, and the letter stays in their profile. It cannot be edited or deleted; you can only withdraw it, with a reason.
            </p>
            {done.kept && done.kept.kept && <p className="flex items-center gap-2" data-wl-signature-kept="true" style={{ fontSize: '0.86rem' }}><Check size={16} style={{ color: 'var(--confirmed)' }} aria-hidden="true" /> Your signature was kept: you can choose it on your next letters.</p>}
            {done.kept && done.kept.message && <p className="flex items-start gap-2" data-wl-signature-kept="failed" role="status" style={{ fontSize: '0.86rem' }}><AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" /> <span>The letter is signed and issued. Your signature could not be kept for later: {done.kept.message}</span></p>}
            {done.email && done.email.ok && <p className="flex items-center gap-2" data-wl-email="sent" style={{ fontSize: '0.86rem' }}><Check size={16} style={{ color: 'var(--confirmed)' }} aria-hidden="true" /> The letter was emailed to {done.email.to}.</p>}
            {done.email && !done.email.ok && (
              <p className="flex items-start gap-2" data-wl-email="failed" role="alert" style={{ fontSize: '0.86rem', color: 'var(--danger)' }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
                <span>{letterEmailNotice(done.email, member.fullName.split(' ')[0])}</span>
              </p>
            )}
            <div style={{ marginTop: '1.2rem' }}><button type="button" ref={doneRef} className="sns-btn-primary" onClick={onClose} data-wl-done-button="true">Done</button></div>
          </div>
        ) : (
          <>
            <div className="sns-letter-tabs" role="tablist" aria-label="Form or preview">
              <button type="button" role="tab" aria-selected={pane === 'form'} className={`sns-tab ${pane === 'form' ? 'active' : ''}`} onClick={() => setPane('form')}>Fill in</button>
              <button type="button" role="tab" aria-selected={pane === 'preview'} className={`sns-tab ${pane === 'preview' ? 'active' : ''}`} onClick={() => setPane('preview')}>Preview</button>
            </div>
            <div className="sns-letter-grid" data-pane={pane}>
              <div className="sns-letter-formpane" ref={bodyRef}>
                <Step n={1} title="Which warning is this?" hint="Option A, B or C of the Company's warning letter.">
                  <fieldset className="sns-wl-options" data-wl-level-group="true" aria-label="Warning option">
                    {[1, 2, 3].map((lvl) => {
                      const blocked = lvl <= standing
                      return (
                        <label key={lvl} className="sns-wl-option" data-checked={level === lvl} data-disabled={blocked}>
                          <input type="radio" name="wl-level" value={lvl} checked={level === lvl} disabled={blocked} onChange={() => pickLevel(lvl)} data-wl-level={lvl} />
                          <span className="sns-wl-option-title">Option {OPTION_LETTER[lvl]}: {LEVEL_NAME[lvl]}</span>
                          <span className="sns-wl-option-text">{blocked ? `${member.fullName.split(' ')[0]} already has a warning of this level or higher in force.` : OPTION_TEXT[lvl]}</span>
                        </label>
                      )
                    })}
                  </fieldset>
                </Step>

                <Step n={2} title="Nature of the concern" hint="Choose one. The letter then asks for the details that go with it.">
                  <fieldset className="sns-wl-options" data-wl-nature-group="true" tabIndex={-1} aria-label="Nature of the concern" aria-invalid={attempted && !nature ? 'true' : undefined}>
                    {NATURES.map((n) => (
                      <label key={n} className="sns-wl-option" data-checked={nature === n}>
                        <input type="radio" name="wl-nature" value={n} checked={nature === n} onChange={() => pickNature(n)} data-wl-nature={n} />
                        <span className="sns-wl-option-title">{NATURE_LABEL[n]}</span>
                      </label>
                    ))}
                  </fieldset>
                  {attempted && !nature && <p className="sns-wl-error" data-field-error="true" role="alert">Choose the nature of the concern.</p>}
                </Step>

                {nature && (
                  <>
                    <Step n={3} title="About the letter">
                      {['job_title', 'first_name', 'delivery'].map(renderField)}
                    </Step>
                    <Step n={4} title={LEVEL_NAME[level]} hint={`What this ${level === 1 ? 'first' : level === 2 ? 'second' : 'final'} warning follows.`}>
                      {levelFields.map(renderField)}
                    </Step>
                    <Step n={5} title={`The concern: ${NATURE_LABEL[nature].toLowerCase()}`} hint="Section 2 of the letter.">
                      {['issue', ...NATURE_FIELDS[nature]].map(renderField)}
                    </Step>
                    <Step n={6} title="Details" hint="The table in section 3.">
                      {['d_dates', 'd_place', 'd_witnesses', 'd_raised', 'd_explanation', 'd_previous'].map(renderField)}
                    </Step>
                    <Step n={7} title="Opportunity to respond" hint="Section 4.">
                      {['r_date', 'r_where', 'r_finding', 'r_days'].map(renderField)}
                    </Step>
                    <Step n={8} title="Expected improvement" hint="Section 5.">
                      {['e1', 'e2', 'e3', 'review_date', 'review_by', 'support'].map(renderField)}
                    </Step>
                    <Step n={9} title="How long it stays on the file" hint="Section 7. After this the warning no longer counts.">
                      <fieldset className="sns-wl-field sns-wl-group" data-wl-field="months">
                        <legend>The warning stays on the personnel file for</legend>
                        <div className="sns-wl-choices">
                          {MONTHS_CHOICES.map((m) => (
                            <label key={m} className="sns-wl-choice"><input type="radio" name="wl-months" value={m} checked={months === m} onChange={() => { setMonths(m); setMonthsPicked(true) }} data-wl-months={m} /> <span>{m} months</span></label>
                          ))}
                        </div>
                      </fieldset>
                    </Step>
                    <Step n={10} title="Signed by" hint="Your signature goes on the letter above your name, and the letter cannot be issued without it.">
                      {['sign_name', 'sign_title'].map(renderField)}
                      <SignatureField id="wl-signature" who="Your signature" onChange={setSign} error={signError} disabled={busy} />
                    </Step>
                  </>
                )}
              </div>

              <div className="sns-letter-previewpane">
                <p className="sns-text-soft" style={{ fontSize: '0.76rem', marginBottom: '0.5rem' }}>The letter as it will be sent. Anything still in {'{curly braces}'} is not filled in yet.</p>
                <LetterPreview layout={prepared.layout} label="Preview of the warning letter" />
              </div>
            </div>

            <div className="sns-letter-footer" data-wl-footer="true">
              <p className={`sns-letter-meter ${fits ? 'ok' : 'long'}`} data-wl-fit={fits ? 'ok' : 'long'} data-wl-size={size} data-wl-pages={pageCount} role="status">
                {fits
                  ? <><Check size={14} aria-hidden="true" /> {describeLayout(prepared.layout)}{prepared.layout.shrunk ? ` (set smaller to save a page; it is never set below ${SMALLEST} pt)` : ''}.</>
                  : <><AlertCircle size={14} aria-hidden="true" /> Too long: even at the smallest text ({SMALLEST} pt) it would need {pageCount} pages, and the most is {WARNING_LETTER_MAX_PAGES}. Shorten the longest entries.</>}
              </p>
              {problem && <p role="alert" className="sns-wl-error" data-wl-problem="true">{problem}</p>}
              {leaving ? (
                <div className="sns-letter-confirm" data-wl-leave="true" role="alertdialog" aria-label="Close without issuing the letter" tabIndex={-1} ref={leaveRef}>
                  <p style={{ fontSize: '0.86rem' }}><strong>Close without issuing the letter?</strong> What you have filled in will be lost.</p>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="sns-btn-primary" onClick={backToForm} data-wl-keep="true">Keep editing</button>
                    <button type="button" className="sns-btn-secondary" onClick={onClose} data-wl-discard="true">Close and discard</button>
                  </div>
                </div>
              ) : confirming ? (
                <div className="sns-letter-confirm" data-wl-confirm="true" role="alertdialog" aria-label="Confirm the warning letter" tabIndex={-1} ref={confirmRef}>
                  <p style={{ fontSize: '0.86rem' }}><strong>Issue this {LEVEL_NAME[level].toLowerCase()} to {member.fullName}?</strong> They are told in the app and by email. The letter carries your signature. A letter cannot be edited or deleted after it is issued; it can only be withdrawn, with a reason.</p>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="sns-btn-primary" onClick={issue} disabled={busy} data-wl-confirm-yes="true"><FileWarning size={16} aria-hidden="true" /> {busy ? 'Issuing…' : 'Yes, issue the letter'}</button>
                    <button type="button" className="sns-btn-secondary" onClick={backToForm} disabled={busy}>Back to the letter</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  <button type="button" ref={submitRef} className="sns-btn-primary" onClick={attempt} disabled={busy} data-wl-submit="true"><FileWarning size={16} aria-hidden="true" /> Issue the letter</button>
                  <button type="button" className="sns-btn-secondary" onClick={requestClose} disabled={busy} data-wl-cancel="true">Cancel</button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
