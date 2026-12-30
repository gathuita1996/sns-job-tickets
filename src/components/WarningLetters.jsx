import { lazy, Suspense, useMemo, useState } from 'react'
import { AlertTriangle, Check, Eye, FileWarning, Mail, MailWarning, PenLine, Plus, Send, Undo2 } from 'lucide-react'
import { LEVEL_NAME, NATURE_LABEL, STATUS, longDate, lettersOf, nextLevel, signingStatus, warningLevel } from '../lib/warningLetter'
import { formatEatDateTimeComma } from '../lib/eat'
import { emailNotSentText } from '../lib/letterApi'

// Warning letters (Update 55). Everything that shows a letter or a member's standing is here; the form and the window that shows a letter are
// loaded only when they are opened (they carry the page layout and the pictures), so the rest of the app does not get heavier.
const LetterViewer = lazy(() => import('./LetterViewer'))
const WarningLetterForm = lazy(() => import('./WarningLetterForm'))
const Loading = () => <div className="sns-letter-overlay" role="status" aria-live="polite"><div className="sns-card" style={{ padding: '1.2rem 1.6rem' }}>Opening…</div></div>

const when = (iso) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? formatEatDateTimeComma(d) : '' }
export const inForce = (letter, today) => !letter.withdrawnAt && (!letter.validUntil || !today || letter.validUntil >= today)
const levelTitle = (letter) => `${LEVEL_NAME[letter.level] || 'Warning letter'}${NATURE_LABEL[letter.nature] ? ` – ${NATURE_LABEL[letter.nature]}` : ''}`

// ---- the status: green, yellow, yellow, red ---------------------------------------------------------------------------------------
// level: 0 none in force (green), 1 and 2 (yellow), 3 (red, dismissal)
export function StandingChip({ level = 0, className = '' }) {
  const status = STATUS[level] || STATUS[0]
  return (
    <span className={`sns-standing sns-standing-${status.tone} ${className}`.trim()} data-standing={status.key} data-standing-level={status.level}
      title={level === 0 ? 'Normal: no warning letter is in force.' : `${status.label}: still in force.`}>
      {status.label}
    </span>
  )
}

// ---- the notice a member sees until they have opened their letter ---------------------------------------------------------------------
//   letters  every letter of the signed-in person; onOpened(letter) records that they opened it
export function WarningLetterBanner({ letters, onOpened }) {
  const [viewingId, setViewingId] = useState(null)
  const mine = useMemo(() => (letters || []).filter((l) => !l.withdrawnAt), [letters])
  const unopened = useMemo(() => mine.filter((l) => !l.viewedAt).sort((a, b) => (b.issuedAt || '').localeCompare(a.issuedAt || '') || b.id - a.id), [mine])
  const viewing = viewingId == null ? null : (letters || []).find((l) => l.id === viewingId) || null
  const newest = unopened[0]
  return (
    <>
      {newest && !viewing && (
        <section className="sns-letter-banner" role="status" aria-label="You have a warning letter" data-letter-banner="true">
          <FileWarning size={20} className="sns-letter-banner-icon" aria-hidden="true" />
          <div className="sns-letter-banner-text">
            <p className="sns-letter-banner-title">{unopened.length === 1 ? 'You have a warning letter from the Director' : `You have ${unopened.length} warning letters from the Director`}</p>
            <p>{levelTitle(newest)}, dated {longDate(newest.letterDate)}. Please open it, read it and sign it to confirm that you received it. It stays in your profile under Warning letters.</p>
          </div>
          <button type="button" className="sns-btn-primary sns-letter-banner-btn" onClick={() => setViewingId(newest.id)} data-letter-open="true">Open the letter</button>
        </section>
      )}
      {viewing && <Suspense fallback={<Loading />}><LetterViewer letter={viewing} onClose={() => setViewingId(null)} onOpened={onOpened} /></Suspense>}
    </>
  )
}

// ---- one letter in a list --------------------------------------------------------------------------------------------------------
function LetterRow({ letter, today, forDirector, onView, onResend, onWithdraw, resending }) {
  const sign = signingStatus(letter)
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)
  const active = inForce(letter, today)
  const state = letter.withdrawnAt ? 'withdrawn' : active ? 'in force' : 'expired'
  async function withdraw() {
    const text = reason.replace(/\s+/g, ' ').trim()
    if (text.length < 5) { setProblem('Say why the letter is being withdrawn (at least 5 letters).'); return }
    if (text.length > 300) { setProblem('Please keep the reason to 300 letters or fewer.'); return }
    setWorking(true); setProblem('')
    const r = await onWithdraw(letter, text)
    setWorking(false)
    if (r && r.ok === false) setProblem(r.message || 'The letter could not be withdrawn.'); else { setAsking(false); setReason('') }
  }
  return (
    <li className="sns-letter-row" data-letter-id={letter.id} data-letter-state={state}>
      <div className="sns-letter-row-main">
        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          <p style={{ fontWeight: 600, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>{levelTitle(letter)}</p>
          {!forDirector && !letter.viewedAt && !letter.withdrawnAt && <span className="sns-badge sns-badge-new" data-letter-new="true">New</span>}
          {state === 'in force' && <span className="sns-badge sns-badge-inforce" data-letter-inforce="true">In force until {longDate(letter.validUntil)}</span>}
          {state === 'expired' && <span className="sns-badge sns-badge-pending">Ended {longDate(letter.validUntil)}</span>}
          {state === 'withdrawn' && <span className="sns-badge sns-badge-role" data-letter-withdrawn-badge="true">Withdrawn</span>}
          {!forDirector && sign.needsMember && <span className="sns-badge sns-badge-profile" data-letter-sign="waiting"><PenLine size={12} aria-hidden="true" /> Waiting for your signature</span>}
          {!forDirector && sign.acknowledged && <span className="sns-badge sns-badge-signed" data-letter-sign="signed"><Check size={12} aria-hidden="true" /> Signed {longDate(sign.acknowledgedOn)}</span>}
        </div>
        <p className="sns-text-soft" style={{ fontSize: '0.76rem', marginTop: '0.15rem' }}>
          <span className="sns-mono">SNS/HR/WL/{letter.refYear}/{String(letter.refNo).padStart(3, '0')}</span> · Dated {longDate(letter.letterDate)}
        </p>
        {forDirector && (
          <ul className="sns-letter-facts">
            <li data-letter-opened={letter.viewedAt ? 'yes' : 'no'}>{letter.viewedAt ? <>Opened by {letter.memberName.split(' ')[0] || 'the member'} on {when(letter.viewedAt)}</> : <>Not opened by the member yet</>}</li>
            <li data-letter-email={letter.emailedAt ? 'sent' : letter.emailError ? 'failed' : 'none'} className={letter.emailError && !letter.emailedAt ? 'sns-letter-fact-bad' : ''}>
              {letter.emailedAt
                ? <><Mail size={12} aria-hidden="true" /> Emailed{letter.emailTo ? ` to ${letter.emailTo}` : ''} on {when(letter.emailedAt)}</>
                : letter.emailError
                  ? <><MailWarning size={12} aria-hidden="true" /> {emailNotSentText(letter.emailError)}</>
                  : <><MailWarning size={12} aria-hidden="true" /> The email has not been sent</>}
            </li>
            <li data-letter-director-sign={sign.directorSigned ? 'yes' : 'no'} className={sign.needsDirector ? 'sns-letter-fact-bad' : ''}>
              <PenLine size={12} aria-hidden="true" />
              {sign.directorSigned ? <>Signed by the Director{letter.directorSignedAt ? ` on ${when(letter.directorSignedAt)}` : ''}</> : <>Not signed by the Director yet</>}
            </li>
            <li data-letter-acknowledged={sign.acknowledged ? 'yes' : 'no'}>
              <PenLine size={12} aria-hidden="true" />
              {sign.acknowledged
                ? <>Acknowledged by {letter.memberName.split(' ')[0] || 'the member'} on {longDate(sign.acknowledgedOn)} (received on {longDate(sign.receivedOn)})</>
                : <>Not acknowledged by {letter.memberName.split(' ')[0] || 'the member'} yet</>}
            </li>
            {letter.withdrawnAt && <li>Withdrawn on {when(letter.withdrawnAt)}. Reason: {letter.withdrawReason}</li>}
          </ul>
        )}
      </div>
      <div className="sns-letter-row-actions">
        {!forDirector && sign.needsMember && <button type="button" className="sns-btn-primary" onClick={() => onView(letter, 'sign')} data-letter-sign-open="true"><PenLine size={15} aria-hidden="true" /> Sign it</button>}
        {forDirector && sign.needsDirector && <button type="button" className="sns-btn-primary" onClick={() => onView(letter, 'sign')} data-letter-director-sign-open="true"><PenLine size={15} aria-hidden="true" /> Sign the letter</button>}
        <button type="button" className="sns-btn-secondary" onClick={() => onView(letter)} data-letter-view="true"><Eye size={15} aria-hidden="true" /> {forDirector ? 'View' : 'Open letter'}</button>
        {forDirector && !letter.withdrawnAt && !letter.emailedAt && (
          <button type="button" className="sns-btn-secondary" onClick={() => onResend(letter)} disabled={resending} data-letter-resend="true"><Send size={15} aria-hidden="true" /> {resending ? 'Sending…' : letter.emailError || letter.emailAttempts ? 'Send the email again' : 'Send the email'}</button>
        )}
        {forDirector && !letter.withdrawnAt && !asking && (
          <button type="button" className="sns-btn-link" onClick={() => setAsking(true)} data-letter-withdraw="true"><Undo2 size={13} aria-hidden="true" /> Withdraw</button>
        )}
      </div>
      {asking && (
        <div className="sns-letter-withdraw-form" data-letter-withdraw-form="true">
          <label htmlFor={`withdraw-${letter.id}`} style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-soft)' }}>Why is this letter being withdrawn?</label>
          <textarea id={`withdraw-${letter.id}`} className="sns-input" rows={2} maxLength={400} value={reason} onChange={(e) => { setReason(e.target.value); setProblem('') }} placeholder="e.g. Issued to the wrong person" />
          <p className="sns-text-soft" style={{ fontSize: '0.74rem' }}>The letter stays in the profile, marked as withdrawn, and no longer counts as a warning. The member can still see it and your reason.</p>
          {problem && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.78rem' }}>{problem}</p>}
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="sns-btn-primary sns-btn-danger" onClick={withdraw} disabled={working}>{working ? 'Withdrawing…' : 'Withdraw the letter'}</button>
            <button type="button" className="sns-btn-secondary" onClick={() => { setAsking(false); setProblem('') }} disabled={working}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  )
}

// ---- the member's own letters (the "Warning letters" tab of their profile) ----------------------------------------------------------------
//   letters  the member's letters (the database lets them read only their own)
export function MemberLetters({ letters, member, today, loaded = true, error = '', onOpened }) {
  const [viewingId, setViewingId] = useState(null)
  const [startAt, setStartAt] = useState(undefined)               // 'sign': the letter opens at its signing box
  const mine = useMemo(() => lettersOf(letters, member.id), [letters, member.id])
  const level = warningLevel(mine, member.id, today)
  const viewing = viewingId == null ? null : mine.find((l) => l.id === viewingId) || null
  return (
    <div data-member-letters="true">
      <div className="flex items-center gap-3" style={{ flexWrap: 'wrap', marginBottom: '0.9rem' }}>
        <h4 className="sns-display" style={{ fontWeight: 700 }}>Your standing</h4>
        <StandingChip level={level} />
      </div>
      <p className="sns-text-soft" style={{ fontSize: '0.84rem', marginBottom: '1rem' }}>
        Warning letters are issued by the Director and stay in your profile. You can read, download and print them, but you cannot change or delete them.
      </p>
      {!loaded ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }}>Loading…</p>
        : error ? <p role="alert" className="sns-text-soft" style={{ fontSize: '0.85rem' }}>{error}</p>
        : mine.length === 0 ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }} data-no-letters="true">You have no warning letters.</p>
        : <ul className="sns-letter-list">{mine.map((l) => <LetterRow key={l.id} letter={l} today={today} forDirector={false} onView={(_l, intent) => { setStartAt(intent); setViewingId(l.id) }} />)}</ul>}
      {viewing && <Suspense fallback={<Loading />}><LetterViewer letter={viewing} startAt={startAt} onClose={() => { setViewingId(null); setStartAt(undefined) }} onOpened={viewing.viewedAt ? undefined : onOpened} /></Suspense>}
    </div>
  )
}

// ---- the Director's view of one member (a section of the member's page) --------------------------------------------------------------------
//   member    the person; letters  every letter (the Director can read them all)
//   onIssue(member, payload) -> { ok, message?, letter?, email? }      onWithdraw(letter, reason) -> { ok, message? }      onResend(letter) -> { ok, message? }
export function StaffLetters({ member, letters, today, loaded = true, error = '', canIssue = true, onIssue, onWithdraw, onResend }) {
  const [viewingId, setViewingId] = useState(null)
  const [startAt, setStartAt] = useState(undefined)
  const [forming, setForming] = useState(false)
  const [resendingId, setResendingId] = useState(null)
  const mine = useMemo(() => lettersOf(letters, member.id), [letters, member.id])
  const level = warningLevel(mine, member.id, today)
  const next = nextLevel(letters, member.id, today)
  const viewing = viewingId == null ? null : mine.find((l) => l.id === viewingId) || null
  async function resend(letter) { setResendingId(letter.id); try { await onResend(letter) } finally { setResendingId(null) } }
  return (
    <div data-staff-letters="true">
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.8rem' }}>
        <div className="flex items-center gap-3" style={{ flexWrap: 'wrap' }}>
          <span className="sns-text-soft" style={{ fontSize: '0.84rem' }}>Standing</span>
          <StandingChip level={level} />
        </div>
        {canIssue && (
          <button type="button" className="sns-btn-primary" onClick={() => setForming(true)} disabled={next == null || !loaded || Boolean(error)} data-letter-issue="true"
            title={next == null ? 'A final (third) warning is already in force, so no further letter can be issued.' : ''}>
            <Plus size={16} aria-hidden="true" /> Issue a warning letter
          </button>
        )}
      </div>
      {next == null && <p className="sns-text-soft" style={{ fontSize: '0.8rem', marginBottom: '0.8rem' }}><AlertTriangle size={13} aria-hidden="true" style={{ display: 'inline', verticalAlign: '-2px' }} /> A final (third) warning is in force. No further letter can be issued until it ends or is withdrawn.</p>}
      {!loaded ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }}>Loading…</p>
        : error ? <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</p>
        : mine.length === 0 ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }} data-no-letters="true">No warning letters have been issued to {member.fullName}.</p>
        : <ul className="sns-letter-list">{mine.map((l) => <LetterRow key={l.id} letter={l} today={today} forDirector onView={(_l, intent) => { setStartAt(intent); setViewingId(l.id) }} onResend={resend} resending={resendingId === l.id} onWithdraw={onWithdraw} />)}</ul>}
      {viewing && <Suspense fallback={<Loading />}><LetterViewer letter={viewing} startAt={startAt} onClose={() => { setViewingId(null); setStartAt(undefined) }} /></Suspense>}
      {forming && <Suspense fallback={<Loading />}><WarningLetterForm member={member} letters={letters} today={today} onSubmit={(payload) => onIssue(member, payload)} onClose={() => setForming(false)} /></Suspense>}
    </div>
  )
}
