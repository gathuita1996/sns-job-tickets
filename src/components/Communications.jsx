import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Eye, Megaphone, Plus, Undo2, X } from 'lucide-react'
import NewsCard from './NewsCard'
import { EmptyState } from './shared'
import { KINDS, KIND_LABEL, KIND_PLURAL, KIND_TAB, COMM_LIMITS, canSend, countKinds, itemsOfKind, kindsFor } from '../lib/communications'
import { longDate } from '../lib/warningLetter'
import { formatEatDateTimeComma } from '../lib/eat'
import { useModal } from '../lib/useModal'

// Communications (Update 56): what a person reads, and what the Director and the admins send. Everything that shows a paper is here; the form and the
// window that shows a letter are loaded only when they are opened (they carry the page layout and the pictures), so the rest of the app does not get heavier.
//   feed   the person's list (feedItems in communications.js)
const LetterViewer = lazy(() => import('./LetterViewer'))
const CommunicationForm = lazy(() => import('./CommunicationForm'))
const Loading = () => <div className="sns-letter-overlay" role="status" aria-live="polite"><div className="sns-card" style={{ padding: '1.2rem 1.6rem' }}>Opening…</div></div>

const when = (iso) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? formatEatDateTimeComma(d) : '' }
const excerpt = (body, max = 150) => { const t = String(body || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max).trim()}…` : t }

// ---- the window for news (a card, no letterhead) -----------------------------------------------------------------------------------------
//   loadPhoto(communication) -> the photo as "data:image/jpeg;base64,..." (Update 57): a photo is read only when its news is opened, so the list stays light
function NewsViewer({ communication, onClose, onOpened, loadPhoto }) {
  const rootRef = useRef(null)
  const closeRef = useRef(null)
  const openedOnce = useRef(false)
  const wantsPhoto = Boolean(communication.hasPhoto && loadPhoto)
  const [photo, setPhoto] = useState({ state: wantsPhoto ? 'loading' : 'none', url: '' })
  const [tries, setTries] = useState(0)
  const loaderRef = useRef(loadPhoto)
  loaderRef.current = loadPhoto                       // the screen draws again often; the photo is asked for once for each opening (and each "Try again")
  useModal(rootRef, { onEscape: onClose, initialFocus: () => closeRef.current })
  useEffect(() => {
    if (!wantsPhoto) return undefined
    let alive = true
    setPhoto({ state: 'loading', url: '' })
    Promise.resolve().then(() => loaderRef.current(communication)).then(
      (url) => { if (alive) setPhoto(url ? { state: 'ready', url } : { state: 'error', url: '' }) },
      () => { if (alive) setPhoto({ state: 'error', url: '' }) })
    return () => { alive = false }
  }, [communication.id, wantsPhoto, tries])   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (onOpened && !openedOnce.current) { openedOnce.current = true; onOpened(communication) }
  }, [communication, onOpened])
  return (
    <div ref={rootRef} className="no-print sns-letter-overlay" role="dialog" aria-modal="true" aria-label={`News: ${communication.title}`} data-news-viewer="true">
      <div className="sns-card sns-fade-in sns-letter-viewer">
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '0.9rem 1.2rem', gap: '0.75rem' }}>
          <h3 className="sns-display" style={{ fontWeight: 700 }}>News and update</h3>
          <button ref={closeRef} onClick={onClose} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="sns-letter-viewer-body">
          {communication.withdrawnAt && (
            <div className="sns-letter-withdrawn" role="status" data-letter-withdrawn="true">
              <span><strong>This was withdrawn</strong> on {when(communication.withdrawnAt)}. Reason: {communication.withdrawReason || 'not given'}.</span>
            </div>
          )}
          <NewsCard title={communication.title} body={communication.body} from={communication.issuedByName} date={communication.letterDate}
            photo={photo.state === 'ready' ? photo.url : ''} photoState={photo.state === 'loading' || photo.state === 'error' ? photo.state : ''} onRetryPhoto={() => setTries((n) => n + 1)} />
        </div>
      </div>
    </div>
  )
}

// ---- opening one item: a warning letter or an official paper (the letter window), or news (the card) --------------------------------------------------
function ItemViewer({ item, onClose, onViewed, onOpenLetter, onLoadPhoto }) {
  const record = item.toMe && item.unread
  if (item.source === 'warning') return <Suspense fallback={<Loading />}><LetterViewer letter={item.item} onClose={onClose} onOpened={record ? onOpenLetter : undefined} /></Suspense>
  if (item.kind === 'news') return <NewsViewer communication={item.item} onClose={onClose} onOpened={record ? () => onViewed(item) : undefined} loadPhoto={onLoadPhoto} />
  return <Suspense fallback={<Loading />}><LetterViewer communication={item.item} onClose={onClose} onOpened={record ? () => onViewed(item) : undefined} /></Suspense>
}

// ---- one paper in a list --------------------------------------------------------------------------------------------------------------------
function CommunicationRow({ item, me, onOpen, onWithdraw }) {
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [problem, setProblem] = useState('')
  const [working, setWorking] = useState(false)
  const record = item.item
  const mine = item.source === 'communication' && record.issuedBy === me.id
  const sender = me.isDirector || mine
  const canWithdraw = item.source === 'communication' && !item.withdrawn && (me.isDirector || (item.kind === 'news' && mine && me.role === 'admin'))
  async function withdraw() {
    const text = reason.replace(/\s+/g, ' ').trim()
    if (text.length < COMM_LIMITS.reason_min) { setProblem(`Say why it is being withdrawn (at least ${COMM_LIMITS.reason_min} letters).`); return }
    if (text.length > COMM_LIMITS.reason) { setProblem(`Please keep the reason to ${COMM_LIMITS.reason} letters or fewer.`); return }
    setWorking(true); setProblem('')
    const r = await onWithdraw(item, text)
    setWorking(false)
    if (r && r.ok === false) setProblem(r.message || 'It could not be withdrawn.'); else { setAsking(false); setReason('') }
  }
  const to = item.source === 'communication' ? String(record.addressee || '').split('\n')[0] : ''
  return (
    <li className="sns-letter-row" data-comm-key={item.key} data-comm-kind={item.kind} data-comm-source={item.source} data-comm-state={item.withdrawn ? 'withdrawn' : item.unread ? 'new' : 'read'}>
      <div className="sns-letter-row-main">
        <div className="flex items-center gap-2" style={{ flexWrap: 'wrap' }}>
          <p style={{ fontWeight: 600, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>{item.title}</p>
          {item.unread && <span className="sns-badge sns-badge-new" data-comm-new="true">New</span>}
          <span className="sns-badge sns-badge-role" data-comm-kind-badge="true">{item.tag || KIND_LABEL[item.kind]}</span>
          {item.kind === 'news' && record.hasPhoto && <span className="sns-badge sns-badge-role" data-comm-photo-badge="true"><Camera size={11} aria-hidden="true" style={{ marginRight: 3 }} />Photo</span>}
          {item.withdrawn && <span className="sns-badge sns-badge-pending" data-comm-withdrawn-badge="true">Withdrawn</span>}
        </div>
        <p className="sns-text-soft" style={{ fontSize: '0.76rem', marginTop: '0.15rem' }}>
          {item.ref ? <><span className="sns-mono">{item.ref}</span> · </> : null}{longDate(item.date)} · From {item.from}{sender && to ? ` · To ${to}` : ''}
        </p>
        {item.kind === 'news' && record.body && <p className="sns-comm-excerpt" data-comm-excerpt="true">{excerpt(record.body)}</p>}
        {sender && item.source === 'communication' && (
          <ul className="sns-letter-facts">
            <li data-comm-readby={`${item.readBy}/${item.sentTo}`}>{item.sentTo === 0 ? 'Not sent to anybody now' : `Read by ${item.readBy} of ${item.sentTo}`}</li>
            {item.withdrawn && <li>Withdrawn on {when(record.withdrawnAt)}. Reason: {record.withdrawReason}</li>}
          </ul>
        )}
        {!sender && item.withdrawn && <p className="sns-text-soft" style={{ fontSize: '0.76rem', marginTop: '0.3rem' }}>Withdrawn on {when(record.withdrawnAt)}. Reason: {record.withdrawReason}</p>}
      </div>
      <div className="sns-letter-row-actions">
        <button type="button" className="sns-btn-secondary" onClick={() => onOpen(item)} data-comm-open="true"><Eye size={15} aria-hidden="true" /> Open</button>
        {canWithdraw && !asking && <button type="button" className="sns-btn-link" onClick={() => setAsking(true)} data-comm-withdraw="true"><Undo2 size={13} aria-hidden="true" /> Withdraw</button>}
      </div>
      {asking && (
        <div className="sns-letter-withdraw-form" data-comm-withdraw-form="true">
          <label htmlFor={`cw-${item.key}`} style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-soft)' }}>Why is this being withdrawn?</label>
          <textarea id={`cw-${item.key}`} className="sns-input" rows={2} maxLength={COMM_LIMITS.reason + 100} value={reason} onChange={(e) => { setReason(e.target.value); setProblem('') }} placeholder="e.g. Sent to the wrong people" />
          <p className="sns-text-soft" style={{ fontSize: '0.74rem' }}>It stays in the list, marked as withdrawn, and the people it was sent to can still see it and your reason.</p>
          {problem && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.78rem' }}>{problem}</p>}
          <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="sns-btn-primary sns-btn-danger" onClick={withdraw} disabled={working} data-comm-withdraw-yes="true">{working ? 'Withdrawing…' : 'Withdraw it'}</button>
            <button type="button" className="sns-btn-secondary" onClick={() => { setAsking(false); setProblem('') }} disabled={working}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  )
}

// ---- the notice a person sees until they have opened what was sent to them -----------------------------------------------------------------------
//   items  the person's list (warning letters are left out: they have their own notice)       actions  as in CommunicationsView       onSeeAll  goes to the list
export function CommunicationBanner({ items, actions, onSeeAll }) {
  const [openKey, setOpenKey] = useState(null)
  const unread = useMemo(() => (items || []).filter((i) => i.source === 'communication' && i.unread), [items])
  const opened = openKey == null ? null : (items || []).find((i) => i.key === openKey) || null
  const newest = unread[0]
  return (
    <>
      {newest && !opened && (
        <section className="sns-letter-banner sns-comm-banner" role="status" aria-label="You have a new communication" data-comm-banner="true">
          <Megaphone size={20} className="sns-letter-banner-icon" aria-hidden="true" />
          <div className="sns-letter-banner-text">
            <p className="sns-letter-banner-title">{unread.length === 1 ? 'You have a new communication' : `You have ${unread.length} new communications`}</p>
            <p>{KIND_LABEL[newest.kind]}: {newest.title}. From {newest.from}.</p>
          </div>
          <div className="sns-letter-banner-actions">
            <button type="button" className="sns-btn-primary sns-letter-banner-btn" onClick={() => setOpenKey(newest.key)} data-comm-banner-open="true">Open it</button>
            {onSeeAll && <button type="button" className="sns-btn-secondary sns-letter-banner-btn" onClick={onSeeAll} data-comm-banner-all="true">See all</button>}
          </div>
        </section>
      )}
      {opened && <ItemViewer item={opened} onClose={() => setOpenKey(null)} onViewed={actions.onViewed} onOpenLetter={actions.onOpenLetter} onLoadPhoto={actions.onLoadPhoto} />}
    </>
  )
}

// ---- a list of papers, with the writing form and the windows --------------------------------------------------------------------------------------
//   items       what to list (already filtered by kind)        title  the heading            me  the signed-in person       people  all staff (for who it is for)
//   loaded, error   whether the papers were read, and what went wrong when they could not be
//   actions     { onIssue(clean) -> { ok, message?, communication? }, onViewed(item), onOpenLetter(letter), onWithdraw(item, reason) -> { ok, message? } }
//   canWrite    show the button that opens the form        writeLabel  its words         startKind  the kind the form starts with       emptyText  what to say when there is nothing
export function CommunicationsView({ items, title, me, people, loaded = true, error = '', actions, canWrite = true, startKind, emptyText, headingLevel = 'h2' }) {
  const [openKey, setOpenKey] = useState(null)
  const [writing, setWriting] = useState(false)
  const opened = openKey == null ? null : items.find((i) => i.key === openKey) || null
  const kinds = kindsFor(me)
  const mayWrite = canWrite && kinds.length > 0
  const Heading = headingLevel
  return (
    <div data-comm-view="true">
      <div className="flex items-center justify-between" style={{ marginBottom: '1rem', flexWrap: 'wrap', gap: '0.6rem' }}>
        {title && <Heading className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>{title}</Heading>}
        {mayWrite && (
          <button type="button" className="sns-btn-primary" onClick={() => setWriting(true)} data-comm-write="true">
            <Plus size={16} aria-hidden="true" /> {kinds.length === 1 ? 'Post news' : 'Write a communication'}
          </button>
        )}
      </div>
      {!loaded ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }}>Loading…</p>
        : error ? <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.85rem' }} data-comm-error="true">{error}</p>
        : items.length === 0 ? <EmptyState message={emptyText || 'Nothing here yet.'} />
        : <ul className="sns-letter-list" data-comm-list="true">{items.map((item) => <CommunicationRow key={item.key} item={item} me={me} onOpen={(i) => setOpenKey(i.key)} onWithdraw={actions.onWithdraw} />)}</ul>}
      {opened && <ItemViewer item={opened} onClose={() => setOpenKey(null)} onViewed={actions.onViewed} onOpenLetter={actions.onOpenLetter} onLoadPhoto={actions.onLoadPhoto} />}
      {writing && (
        <Suspense fallback={<Loading />}>
          <CommunicationForm user={me} people={people} initialKind={startKind} onSubmit={actions.onIssue} onClose={() => setWriting(false)} />
        </Suspense>
      )}
    </div>
  )
}

// ---- Communications as a tab (the admin dashboard): a row of kinds with how many there are and how many are new, then the list ------------------------------------
//   comm  extras.communications (the list, the people, the actions)       startKind  the kind to show first ('all' or a kind)
export function CommunicationsBrowser({ comm, startKind = 'all' }) {
  const [kind, setKind] = useState(startKind)
  const counts = useMemo(() => countKinds(comm.feed), [comm.feed])
  const items = useMemo(() => itemsOfKind(comm.feed, kind), [comm.feed, kind])
  const choices = [['all', 'All'], ...KINDS.map((k) => [k, KIND_TAB[k]])]
  return (
    <div data-comm-browser="true">
      <div className="sns-chip-row" role="group" aria-label="Kind of communication">
        {choices.map(([key, label]) => {
          const n = key === 'all' ? counts.all : counts[key]
          const fresh = key === 'all' ? counts.unread : counts.unreadBy[key]
          return (
            <button key={key} type="button" className={kind === key ? 'sns-btn-primary' : 'sns-btn-secondary'} style={{ fontSize: '0.8rem', padding: '0.5rem 0.9rem' }}
              aria-pressed={kind === key} onClick={() => setKind(key)} data-comm-kind-tab={key}>
              {label} <span className="sns-comm-count">{n}</span>
              {fresh > 0 && <span className="sns-badge sns-badge-new" style={{ marginLeft: '0.4rem' }} data-comm-unread={fresh}>{fresh} new</span>}
            </button>
          )
        })}
      </div>
      <CommunicationsView items={items} title={kind === 'all' ? 'All communications' : KIND_PLURAL[kind]} me={comm.me} people={comm.people} loaded={comm.loaded} error={comm.error} actions={comm.actions}
        startKind={kind === 'all' ? undefined : kind} emptyText={kind === 'all' ? 'No communications yet.' : `No ${KIND_PLURAL[kind].toLowerCase()} yet.`} />
    </div>
  )
}

// ---- the Director's view of one member: what has been sent to them (a part of the member's Communications section) ------------------------------------------
//   member  the person       items  everything sent to them except warning letters (feedItems for that person)       onIssue(clean)  sends a paper (the form starts with a letter to them)
export function StaffCommunications({ member, items, me, people, loaded = true, error = '', actions }) {
  const [openKey, setOpenKey] = useState(null)
  const [writing, setWriting] = useState(false)
  const opened = openKey == null ? null : items.find((i) => i.key === openKey) || null
  const first = String(member.fullName || '').split(' ')[0] || 'them'
  return (
    <div data-staff-communications="true" style={{ marginTop: '1.4rem' }}>
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.8rem' }}>
        <h4 className="sns-display" style={{ fontWeight: 700, fontSize: '0.95rem' }}>Letters, memos and notices</h4>
        {canSend(me, 'letter') && (
          <button type="button" className="sns-btn-secondary" onClick={() => setWriting(true)} disabled={!loaded || Boolean(error)} data-comm-write-to="true"><Plus size={16} aria-hidden="true" /> Write to {first}</button>
        )}
      </div>
      {!loaded ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }}>Loading…</p>
        : error ? <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.85rem' }}>{error}</p>
        : items.length === 0 ? <p className="sns-text-soft" style={{ fontSize: '0.85rem' }} data-no-communications="true">Nothing else has been sent to {member.fullName}: no letters, memos, notices, circulars, directives or documents.</p>
        : <ul className="sns-letter-list">{items.map((item) => <CommunicationRow key={item.key} item={item} me={me} onOpen={(i) => setOpenKey(i.key)} onWithdraw={actions.onWithdraw} />)}</ul>}
      {opened && <ItemViewer item={{ ...opened, toMe: false }} onClose={() => setOpenKey(null)} onViewed={actions.onViewed} onOpenLetter={actions.onOpenLetter} onLoadPhoto={actions.onLoadPhoto} />}
      {writing && <Suspense fallback={<Loading />}><CommunicationForm user={me} people={people} initialKind="letter" initialMember={member} onSubmit={actions.onIssue} onClose={() => setWriting(false)} /></Suspense>}
    </div>
  )
}

