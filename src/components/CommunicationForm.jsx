import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Camera, Check, Eye, Send, Trash2, X } from 'lucide-react'
import LetterPreview from './LetterPreview'
import NewsCard from './NewsCard'
import { prepareCommunication } from '../lib/letterFile'
import { MAX_PAGES, SMALLEST, describeLayout } from '../lib/letterLayout'
import {
  AUDIENCE_LABEL, AUDIENCES, COMM_LIMITS, DEPARTMENTS, KIND_HINT, KIND_LABEL, addresseeOf, bodyLines, formatCommRef, isFormal, kindsFor, normalizeBody, validateCommunication,
} from '../lib/communications'
import { DEPARTMENT_NAME, SIGNATORY, lettersIn, tidy } from '../lib/warningLetter'
import { eatDateKey } from '../lib/eat'
import { useModal } from '../lib/useModal'
import { PHOTO_ACCEPT, photoBytes, processPhoto } from '../lib/newsPhoto'

// The form for a paper sent through Communications (Update 56). The Director chooses what it is (an official letter, memo, notice, circular, directive or
// other official document, or news), who it is for, writes the subject and the message and says who signs; the paper is drawn beside the form as it is
// typed, on the company letterhead, page after page. An admin who is not the Director can only post news, which has no letterhead. Nothing is sent
// until "Send" is pressed and confirmed, and a paper that was sent cannot be edited or deleted (it can only be withdrawn, with a reason).
// Update 57: news can have one optional photo, and news is posted in two steps: "Preview post" shows the post exactly as people will see it, and "Post" then posts it.
//   user           the signed-in person                      people  every member of staff (the choices for who it is for)
//   initialKind    what to start with ('letter' from a member's page)           initialMember  the member to start with (a person the paper is for)
//   onSubmit(clean) -> { ok, message?, communication? }
function Step({ n, title, hint, children }) {
  return (
    <section className="sns-wl-step" aria-labelledby={`cm-step-${n}`}>
      <h4 id={`cm-step-${n}`} className="sns-wl-step-title"><span className="sns-wl-step-n" aria-hidden="true">{n}</span>{title}</h4>
      {hint && <p className="sns-text-soft" style={{ fontSize: '0.78rem', margin: '-0.2rem 0 0.7rem 2.1rem' }}>{hint}</p>}
      <div className="sns-wl-step-body">{children}</div>
    </section>
  )
}

export default function CommunicationForm({ user, people, initialKind, initialMember, onSubmit, onClose }) {
  const kinds = useMemo(() => kindsFor(user), [user])
  const today = useMemo(() => eatDateKey(new Date()), [])
  const others = useMemo(() => (people || []).filter((p) => p.id !== user.id).sort((a, b) => a.fullName.localeCompare(b.fullName)), [people, user.id])
  const firstKind = kinds.includes(initialKind) ? initialKind : kinds[0]
  const [kind, setKind] = useState(firstKind)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [audience, setAudience] = useState(firstKind === 'letter' || initialMember ? 'members' : 'all')
  const [department, setDepartment] = useState('')
  const [members, setMembers] = useState(initialMember ? [initialMember.id] : [])
  const [signName, setSignName] = useState(SIGNATORY.name)
  const [signTitle, setSignTitle] = useState(SIGNATORY.title)
  const [photo, setPhoto] = useState('')                 // the photo of a piece of news, "data:image/jpeg;base64,..." (optional)
  const [photoBusy, setPhotoBusy] = useState(false)       // the photo is being prepared
  const [photoError, setPhotoError] = useState('')
  const [previewing, setPreviewing] = useState(false)     // news only: the post is shown as people will see it, to be posted or sent back for changes
  const [touched, setTouched] = useState({})
  const [attempted, setAttempted] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const [pane, setPane] = useState('form')
  const [done, setDone] = useState(null)
  const [leaving, setLeaving] = useState(false)
  const bodyRef = useRef(null)
  const rootRef = useRef(null)
  const submitRef = useRef(null)
  const confirmRef = useRef(null)
  const leaveRef = useRef(null)
  const doneRef = useRef(null)
  const photoInput = useRef(null)
  const previewRef = useRef(null)
  const postRef = useRef(null)
  const formal = isFormal(kind)

  // Closing a form that has been written in asks first (Escape, the cross and Cancel all lead there), so a slip of a key does not throw away a long message.
  const startedAs = useRef(null)
  if (startedAs.current === null) startedAs.current = JSON.stringify([firstKind, '', '', audience, '', members, signName, signTitle, ''])
  const dirty = !done && JSON.stringify([kind, title, body, audience, department, members, signName, signTitle, photo]) !== startedAs.current
  const backToForm = () => { setLeaving(false); setConfirming(false); setPreviewing(false); setTimeout(() => { if (submitRef.current) submitRef.current.focus() }, 0) }
  const requestClose = () => { if (busy || photoBusy) return; if (dirty) { setConfirming(false); setPreviewing(false); setLeaving(true) } else onClose() }
  useModal(rootRef, {
    onEscape: () => { if (busy) return; if (done) onClose(); else if (leaving || confirming || previewing) backToForm(); else requestClose() },
    initialFocus: (root) => root.querySelector('[data-cm-kind]') || root.querySelector('[data-cm-title]'),
  })
  useEffect(() => { if (leaving && leaveRef.current) leaveRef.current.focus() }, [leaving])
  useEffect(() => { if (confirming && confirmRef.current) confirmRef.current.focus() }, [confirming])
  useEffect(() => { if (done && doneRef.current) doneRef.current.focus() }, [done])
  useEffect(() => { if (previewing && previewRef.current) previewRef.current.focus() }, [previewing])

  const touch = (key) => setTouched((t) => (t[key] ? t : { ...t, [key]: true }))
  const pickKind = (next) => {
    setKind(next); setConfirming(false); setPreviewing(false); setProblem('')
    // a letter is for one person: keep the first person chosen; everything else starts with everybody unless somebody was chosen
    if (next === 'letter') { setAudience('members'); setMembers((m) => m.slice(0, 1)) }
  }
  const toggleMember = (id) => { setMembers((m) => (m.includes(id) ? m.filter((x) => x !== id) : [...m, id])); touch('audience'); setConfirming(false) }

  // the photo: opened, shrunk and kept as a small JPEG (newsPhoto.js); a person who picks another one replaces it
  async function pickPhoto(e) {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''                                  // so that choosing the same photo again still counts
    if (!file) return
    setPhotoError(''); setPhotoBusy(true); setConfirming(false); setPreviewing(false)
    try { setPhoto(await processPhoto(file)) } catch (err) { setPhotoError((err && err.message) || 'That photo could not be used. Try another one.') } finally { setPhotoBusy(false) }
  }
  const removePhoto = () => { setPhoto(''); setPhotoError(''); setConfirming(false); setPreviewing(false) }

  const form = { kind, title, body, audience, department, members, signName, signTitle, photo }
  const validation = useMemo(() => validateCommunication(form, { me: user.id }), [kind, title, body, audience, department, members, signName, signTitle, photo, user.id])   // eslint-disable-line react-hooks/exhaustive-deps
  const shownError = (key) => (attempted || touched[key] ? validation.errors[key] : undefined)

  // who the paper is for, as the people themselves
  const chosen = useMemo(() => {
    if (audience === 'members') return others.filter((p) => members.includes(p.id))
    if (audience === 'department') return others.filter((p) => p.department === department)
    return others
  }, [audience, members, department, others])
  const count = chosen.length

  // the paper, drawn as it is typed (a little behind the typing, so typing stays smooth)
  const draft = useDeferredValue({ kind, title, body, audience, department, chosen, signName, signTitle })
  // (the draft follows the typing a moment late, so for one drawing after the kind is changed from news to a letter, memo, ... `formal` is true while there is no paper
  // yet: everything that reads the paper is only drawn when `prepared` is there, or the whole screen goes blank)
  const prepared = useMemo(() => {
    if (!isFormal(draft.kind)) return null
    const addressee = draft.chosen.length === 0 && draft.audience === 'members' ? '' : addresseeOf({ kind: draft.kind, audience: draft.audience, department: draft.department, people: draft.chosen })
    return prepareCommunication({
      kind: draft.kind, title: tidy(draft.title), body: normalizeBody(draft.body), addressee,
      refYear: Number(today.slice(0, 4)), refNo: null, letterDate: today, signName: draft.signName, signTitle: draft.signTitle,
    }, { blanks: true })
  }, [draft, today])
  const fits = !prepared || prepared.layout.fits
  const pageCount = prepared ? prepared.layout.pageCount : 0

  const attempt = () => {
    setAttempted(true); setProblem('')
    if (Object.keys(validation.errors).length > 0) {
      setConfirming(false); setPane('form')
      setTimeout(() => {
        const el = bodyRef.current && bodyRef.current.querySelector('[aria-invalid="true"]')
        if (el) { el.scrollIntoView({ block: 'center' }); if (typeof el.focus === 'function') el.focus() }
      }, 0)
      return
    }
    if (!fits) { setProblem(`This is too long: even set at ${SMALLEST} pt it would need ${pageCount} pages, and the most is ${MAX_PAGES}. Shorten the message.`); return }
    if (count === 0) { setProblem('There is nobody to send it to.'); return }
    if (photoBusy) { setProblem('The photo is still being prepared. Wait a moment, then try again.'); return }
    // news is posted in two steps: first it is shown as people will see it (Update 57), and "Post" in that view posts it
    if (kind === 'news') { setPreviewing(true); return }
    setConfirming(true)
  }
  async function send() {
    if (busy) return
    setBusy(true); setProblem('')
    try {
      const result = await onSubmit(validation.clean)
      if (result && result.ok) { setDone(result); setConfirming(false); setPreviewing(false) }
      else { setProblem((result && result.message) || `It could not be ${kind === 'news' ? 'posted' : 'sent'}. Please try again.`); setConfirming(false) }
    } catch {
      setProblem(`It could not be ${kind === 'news' ? 'posted' : 'sent'}. Please check the connection and try again.`); setConfirming(false)
    } finally { setBusy(false) }
  }

  const field = (key, label, inner, { hint, counter, max } = {}) => {
    const error = shownError(key)
    return (
      <div className="sns-wl-field" data-wl-field={key}>
        <div className="sns-wl-labelrow">
          <label htmlFor={`cm-${key}`}>{label}</label>
          {counter != null && <span className="sns-wl-count" data-over={counter > max ? 'true' : 'false'} aria-hidden="true">{counter}/{max}</span>}
        </div>
        {inner(error)}
        {hint && !error && <p className="sns-wl-hint">{hint}</p>}
        {error && <p className="sns-wl-error" data-field-error="true" role="alert">{error}</p>}
      </div>
    )
  }

  const kindName = KIND_LABEL[kind]
  const isNews = kind === 'news'
  const audienceText = audience === 'all' ? 'all staff' : audience === 'department' ? `the ${DEPARTMENT_NAME[department] || ''} department` : count === 1 ? chosen[0].fullName : `${count} chosen people`

  return (
    <div ref={rootRef} className="no-print sns-letter-overlay" role="dialog" aria-modal="true" aria-label="Write a communication">
      <div className={`sns-card sns-fade-in sns-letter-modal${done ? ' sns-letter-modal-done' : ''}`}>
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '0.9rem 1.2rem', gap: '0.75rem' }}>
          <div style={{ minWidth: 0 }}>
            <h3 className="sns-display" style={{ fontWeight: 700 }}>{done ? (isNews ? 'Posted' : 'Sent') : previewing ? 'Preview of the post' : kinds.length === 1 && kinds[0] === 'news' ? 'Post news or an update' : 'Write a communication'}</h3>
            {!done && <p className="sns-text-soft" style={{ fontSize: '0.78rem' }}>{kindName}</p>}
          </div>
          <button type="button" onClick={requestClose} disabled={busy} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>

        {done ? (
          <div className="sns-wl-done" data-cm-done="true" style={{ padding: '1.4rem' }}>
            <p className="flex items-center gap-2" style={{ fontWeight: 700 }}><Check size={18} style={{ color: 'var(--confirmed)' }} aria-hidden="true" /> The {kindName.toLowerCase()} was {isNews ? 'posted' : 'sent'} to {audienceText}.</p>
            <p className="sns-text-soft" style={{ fontSize: '0.86rem', margin: '0.6rem 0' }}>
              {done.communication && done.communication.refNo ? <>Reference <strong className="sns-mono">{formatCommRef(done.communication.kind, done.communication.refYear, done.communication.refNo)}</strong>. </> : null}
              {count === 1 ? 'They are' : 'Everyone it is for is'} told in the app the next time they open it, and it stays in their Communications. It cannot be edited or deleted; you can only withdraw it, with a reason.
            </p>
            <div style={{ marginTop: '1.2rem' }}><button type="button" ref={doneRef} className="sns-btn-primary" onClick={onClose} data-cm-done-button="true">Done</button></div>
          </div>
        ) : previewing ? (
          <div className="sns-cm-previewscreen" data-cm-preview-screen="true">
            <div className="sns-cm-previewscroll">
              <p ref={previewRef} tabIndex={-1} className="sns-cm-previewintro" data-cm-preview-intro="true"><strong>This is how the news will look.</strong> Check the headline, the message and the photo, then press Post. To change anything, press Back to edit.</p>
              <NewsCard title={validation.clean.title} body={validation.clean.body} from={user.fullName} date={today} photo={validation.clean.photo || ''} />
              <p className="sns-cm-previewaudience" data-cm-preview-audience="true">It will be posted to <strong>{audienceText}</strong>{audience !== 'members' || count !== 1 ? ` (${count} ${count === 1 ? 'person' : 'people'})` : ''}, who are told in the app. {validation.clean.photo ? 'It has a photo. ' : 'It has no photo. '}It cannot be edited or deleted after it is posted; it can only be withdrawn, with a reason.</p>
            </div>
            <div className="sns-letter-footer" data-cm-footer="true">
              {problem && <p role="alert" className="sns-wl-error" data-cm-problem="true">{problem}</p>}
              <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                <button type="button" ref={postRef} className="sns-btn-primary" onClick={send} disabled={busy} data-cm-post="true"><Send size={16} aria-hidden="true" /> {busy ? 'Posting…' : 'Post'}</button>
                <button type="button" className="sns-btn-secondary" onClick={backToForm} disabled={busy} data-cm-back-to-edit="true">Back to edit</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="sns-letter-tabs" role="tablist" aria-label="Form or preview">
              <button type="button" role="tab" aria-selected={pane === 'form'} className={`sns-tab ${pane === 'form' ? 'active' : ''}`} onClick={() => setPane('form')}>Fill in</button>
              <button type="button" role="tab" aria-selected={pane === 'preview'} className={`sns-tab ${pane === 'preview' ? 'active' : ''}`} onClick={() => setPane('preview')}>Preview</button>
            </div>
            <div className="sns-letter-grid" data-pane={pane}>
              <div className="sns-letter-formpane" ref={bodyRef}>
                {kinds.length > 1 && (
                  <Step n={1} title="What are you sending?" hint={KIND_HINT[kind]}>
                    <div className="sns-wl-field">
                      <label htmlFor="cm-kind">Kind</label>
                      <select id="cm-kind" className="sns-input" value={kind} onChange={(e) => pickKind(e.target.value)} data-cm-kind="true">
                        {kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </div>
                  </Step>
                )}

                <Step n={kinds.length > 1 ? 2 : 1} title="Who is it for?" hint={kind === 'letter' ? 'An official letter is written to one person.' : 'Everyone is told in the app when it arrives.'}>
                  {kind === 'letter' ? (
                    field('audience', 'Write to', (error) => (
                      <select id="cm-audience" className="sns-input" value={members[0] || ''} aria-invalid={error ? 'true' : undefined} data-cm-person="true"
                        onChange={(e) => { setMembers(e.target.value ? [e.target.value] : []); touch('audience'); setConfirming(false) }}>
                        <option value="">Choose the person…</option>
                        {others.map((p) => <option key={p.id} value={p.id}>{p.fullName}{p.title ? ` · ${p.title}` : ''}</option>)}
                      </select>
                    ))
                  ) : (
                    <fieldset className="sns-wl-field sns-wl-group" data-wl-field="audience" aria-invalid={shownError('audience') ? 'true' : undefined}>
                      <legend>Send it to</legend>
                      <div className="sns-wl-choices">
                        {AUDIENCES.map((a) => (
                          <label key={a} className="sns-wl-choice"><input type="radio" name="cm-audience" value={a} checked={audience === a} data-cm-audience={a}
                            onChange={() => { setAudience(a); touch('audience'); setConfirming(false) }} /> <span>{AUDIENCE_LABEL[a]}</span></label>
                        ))}
                      </div>
                      {audience === 'department' && (
                        <select className="sns-input" style={{ marginTop: '0.6rem', maxWidth: '18rem' }} value={department} aria-label="Department" data-cm-department="true"
                          aria-invalid={shownError('audience') ? 'true' : undefined} onChange={(e) => { setDepartment(e.target.value); touch('audience'); setConfirming(false) }}>
                          <option value="">Choose the department…</option>
                          {DEPARTMENTS.map((d) => <option key={d} value={d}>{DEPARTMENT_NAME[d]}</option>)}
                        </select>
                      )}
                      {audience === 'members' && (
                        <div className="sns-cm-people" data-cm-people="true">
                          {others.map((p) => (
                            <label key={p.id} className="sns-wl-choice"><input type="checkbox" checked={members.includes(p.id)} onChange={() => toggleMember(p.id)} data-cm-member={p.id} /> <span>{p.fullName}</span></label>
                          ))}
                        </div>
                      )}
                      {shownError('audience') && <p className="sns-wl-error" data-field-error="true" role="alert">{shownError('audience')}</p>}
                      {!shownError('audience') && <p className="sns-wl-hint">{count === 0 ? 'Nobody is chosen yet.' : `It goes to ${count} ${count === 1 ? 'person' : 'people'}.`}</p>}
                    </fieldset>
                  )}
                </Step>

                <Step n={kinds.length > 1 ? 3 : 2} title={kind === 'news' ? 'The news' : 'The words'} hint={kind === 'news' ? 'A headline and a short message. It is shown to everyone it is for, without a letterhead.' : 'The subject and the message. The letterhead, the date and the number are added for you.'}>
                  {field('title', kind === 'news' ? 'Headline' : 'Subject', (error) => (
                    <input id="cm-title" type="text" className="sns-input" value={title} aria-invalid={error ? 'true' : undefined} data-cm-title="true" placeholder={kind === 'news' ? 'e.g. New office opening hours' : 'e.g. Staff meeting on Friday'}
                      onChange={(e) => { setTitle(e.target.value.replace(/[\r\n\t]+/g, ' ')); setConfirming(false) }} onBlur={() => touch('title')} />
                  ), { counter: lettersIn(tidy(title)), max: COMM_LIMITS.title })}
                  {field('body', 'Message', (error) => (
                    <textarea id="cm-body" className="sns-input" rows={10} value={body} aria-invalid={error ? 'true' : undefined} data-cm-body="true" placeholder="Write the message here."
                      onChange={(e) => { setBody(e.target.value); setConfirming(false) }} onBlur={() => touch('body')} />
                  ), { counter: lettersIn(normalizeBody(body)), max: COMM_LIMITS.body, hint: `Press Enter for a new line and leave a blank line between paragraphs. Start lines with "- " for bullets or "1. " for numbers. (${bodyLines(normalizeBody(body))}/${COMM_LIMITS.lines} lines)` })}
                </Step>

                {isNews && (
                  <Step n={kinds.length > 1 ? 4 : 3} title="Photo (optional)" hint="Add one picture to go with the news, if you have one. A photo straight from a phone is fine: it is shrunk so that the news opens quickly.">
                    <div className="sns-cm-photo" data-cm-photo-step="true">
                      {photo && <figure className="sns-cm-photo-thumb"><img src={photo} alt="The photo you chose for the news" data-cm-photo-thumb="true" /></figure>}
                      <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                        <button type="button" className="sns-btn-secondary" disabled={photoBusy || busy} onClick={() => photoInput.current && photoInput.current.click()} data-cm-photo-choose="true">
                          <Camera size={15} aria-hidden="true" /> {photoBusy ? 'Preparing the photo…' : photo ? 'Change photo' : 'Add a photo'}
                        </button>
                        {photo && <button type="button" className="sns-btn-secondary" disabled={photoBusy || busy} onClick={removePhoto} data-cm-photo-remove="true"><Trash2 size={14} aria-hidden="true" /> Remove photo</button>}
                        <input ref={photoInput} type="file" accept={PHOTO_ACCEPT} onChange={pickPhoto} style={{ display: 'none' }} aria-label="Choose a photo for the news" data-cm-photo-input="true" />
                      </div>
                      {photoError && <p className="sns-wl-error" role="alert" data-cm-photo-error="true">{photoError}</p>}
                      {!photoError && photo && <p className="sns-wl-hint" data-cm-photo-ready="true">The photo is ready ({Math.max(1, Math.round(photoBytes(photo) / 1000))} KB).</p>}
                      {!photoError && !photo && !photoBusy && <p className="sns-wl-hint" data-cm-photo-none="true">No photo: the news is posted with words only.</p>}
                    </div>
                  </Step>
                )}

                {formal && (
                  <Step n={kinds.length > 1 ? 4 : 3} title="Signed by" hint="Shown under the message. It is the Director unless you change it.">
                    {field('signName', 'Name', (error) => (
                      <input id="cm-signName" type="text" className="sns-input" value={signName} aria-invalid={error ? 'true' : undefined} data-cm-sign-name="true"
                        onChange={(e) => { setSignName(e.target.value.replace(/[\r\n\t]+/g, ' ')); setConfirming(false) }} onBlur={() => touch('signName')} />
                    ), { counter: lettersIn(tidy(signName)), max: COMM_LIMITS.sign_name })}
                    {field('signTitle', 'Position', (error) => (
                      <input id="cm-signTitle" type="text" className="sns-input" value={signTitle} aria-invalid={error ? 'true' : undefined} data-cm-sign-title="true"
                        onChange={(e) => { setSignTitle(e.target.value.replace(/[\r\n\t]+/g, ' ')); setConfirming(false) }} onBlur={() => touch('signTitle')} />
                    ), { counter: lettersIn(tidy(signTitle)), max: COMM_LIMITS.sign_title })}
                  </Step>
                )}
              </div>

              <div className="sns-letter-previewpane">
                <p className="sns-text-soft" style={{ fontSize: '0.76rem', marginBottom: '0.5rem' }}>
                  {formal ? <>The paper as it will be sent. Anything still in {'{curly braces}'} is not filled in yet.</> : 'The news as it will appear in Communications.'}
                </p>
                {formal && prepared
                  ? <LetterPreview layout={prepared.layout} label={`Preview of the ${kindName.toLowerCase()}`} />
                  : <NewsCard title={tidy(title)} body={normalizeBody(body)} from={user.fullName} date={today} photo={photo} preview />}
              </div>
            </div>

            <div className="sns-letter-footer" data-cm-footer="true">
              {formal && prepared && (
                <p className={`sns-letter-meter ${fits ? 'ok' : 'long'}`} data-cm-fit={fits ? 'ok' : 'long'} data-cm-size={prepared ? prepared.layout.size : ''} data-cm-pages={pageCount} role="status">
                  {fits
                    ? <><Check size={14} aria-hidden="true" /> {describeLayout(prepared.layout)}{prepared.layout.shrunk ? ` (set smaller to save a page; it is never set below ${SMALLEST} pt)` : ''}.</>
                    : <><AlertCircle size={14} aria-hidden="true" /> Too long: even at the smallest text ({SMALLEST} pt) it would need {pageCount} pages, and the most is {MAX_PAGES}. Shorten the message.</>}
                </p>
              )}
              {problem && <p role="alert" className="sns-wl-error" data-cm-problem="true">{problem}</p>}
              {leaving ? (
                <div className="sns-letter-confirm" data-cm-leave="true" role="alertdialog" aria-label={`Close without ${isNews ? 'posting' : 'sending'}`} tabIndex={-1} ref={leaveRef}>
                  <p style={{ fontSize: '0.86rem' }}><strong>Close without {isNews ? 'posting' : 'sending'}?</strong> What you have written{isNews && photo ? ' and the photo' : ''} will be lost.</p>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="sns-btn-primary" onClick={backToForm} data-cm-keep="true">Keep writing</button>
                    <button type="button" className="sns-btn-secondary" onClick={onClose} data-cm-discard="true">Close and discard</button>
                  </div>
                </div>
              ) : confirming ? (
                <div className="sns-letter-confirm" data-cm-confirm="true" role="alertdialog" aria-label={`Confirm sending the ${kindName.toLowerCase()}`} tabIndex={-1} ref={confirmRef}>
                  <p style={{ fontSize: '0.86rem' }}>
                    <strong>Send this {kindName.toLowerCase()} to {audienceText}{audience !== 'members' || count !== 1 ? ` (${count} ${count === 1 ? 'person' : 'people'})` : ''}?</strong> They are told in the app. It cannot be edited or deleted after it is sent; it can only be withdrawn, with a reason.
                  </p>
                  <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                    <button type="button" className="sns-btn-primary" onClick={send} disabled={busy} data-cm-confirm-yes="true"><Send size={16} aria-hidden="true" /> {busy ? 'Sending…' : 'Yes, send it'}</button>
                    <button type="button" className="sns-btn-secondary" onClick={backToForm} disabled={busy}>Back to the {formal ? 'paper' : 'news'}</button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
                  <button type="button" ref={submitRef} className="sns-btn-primary" onClick={attempt} disabled={busy} data-cm-submit="true">{isNews ? <Eye size={16} aria-hidden="true" /> : <Send size={16} aria-hidden="true" />} {isNews ? 'Preview post' : 'Send'}</button>
                  <button type="button" className="sns-btn-secondary" onClick={requestClose} disabled={busy} data-cm-cancel="true">Cancel</button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
