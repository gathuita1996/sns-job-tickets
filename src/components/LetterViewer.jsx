import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Check, Download, Printer, X } from 'lucide-react'
import LetterPreview from './LetterPreview'
import { AcknowledgeCard, DirectorSignCard, SigningNotes } from './LetterSigning'
import { useLetterSigning } from './SignaturesContext'
import { buildCommunicationFile, buildLetterFile, prepareCommunication, prepareLetter } from '../lib/letterFile'
import { KIND_LABEL } from '../lib/communications'
import { printBytes, saveBytes } from '../lib/pdfActions'
import { LEVEL_NAME, NATURE_LABEL, signingStatus } from '../lib/warningLetter'
import { signingNotes } from '../lib/letterSigningText'
import { formatEatDateTimeComma } from '../lib/eat'
import { useModal } from '../lib/useModal'

// A letter, as a window: the paper exactly as it was issued (the same pages that are in the PDF and in the email), with Download and Print. It shows a
// warning letter (Update 55) or any paper sent through Communications (Update 56: official letters, memos, notices, circulars, directives and other
// official documents). This is the code that carries the page layout and the pictures, so it is loaded only when a letter is opened.
//   letter         a warning letter as the app reads it (mapWarningLetter)
//   communication  a paper as the app reads it (mapCommunication)          (one of the two)
//   onOpened       called once when the window opens, for the person's own paper that they had not opened before (the database remembers the first time)
//   startAt        'sign': a warning letter opens at its signing box (the "Sign it" buttons of the lists)
// Update 59: under a warning letter the person who can sign it sees the box to do that: the member, to acknowledge that they received it (a signature and
// the day), and the Director, for a letter that was issued without his signature. What is signed appears on the letter, in the PDF and in the email copy.
function PlainBlock({ block }) {
  if (block.type === 'p') return <p>{block.runs.map((r, j) => (r.bold ? <strong key={j}>{r.text}</strong> : <span key={j}>{r.text}</span>))}</p>
  if (block.type === 'lines') return <p>{block.lines.map((line, j) => <span key={j}>{line}<br /></span>)}</p>
  if (block.type === 'bullets') return <ul>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
  if (block.type === 'numbered') return <ol>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ol>
  if (block.type === 'kv') return <table><tbody>{block.rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody></table>
  return (
    <table>
      <thead><tr>{block.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{block.rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody>
    </table>
  )
}

const plain = (runs) => (runs || []).map((r) => r.text).join('').replace(/\u00a0/g, ' ')

function PlainText({ model }) {
  return (
    <div className="sns-letter-text">
      {model.title && <h4>{model.title}</h4>}
      <p>{[model.ref, model.date, model.confidential].filter(Boolean).join(' · ')}</p>
      {model.addressee && model.addressee.length > 0 && <p>{model.addressee.map((line, i) => <span key={i}>{line}<br /></span>)}</p>}
      {model.salutation && <p>{model.salutation}</p>}
      {model.subject && <h4>{model.subject}</h4>}
      {model.sections.map((section, s) => (
        <section key={s}>
          {section.heading && <h5>{section.heading}</h5>}
          {section.blocks.map((block, i) => <PlainBlock key={i} block={block} />)}
        </section>
      ))}
      <p>{[model.closing, model.signName, model.signTitle].filter(Boolean).join(' ')}</p>
      {'directorSignature' in model && <p>{model.directorSignature ? 'Signed electronically by the Director.' : 'Not signed by the Director yet.'}</p>}
      {model.ack && (
        <section>
          <h5>{model.ack.heading}</h5>
          <p>{plain(model.ack.intro)}</p>
          <p>{model.ack.acknowledged ? `Signed by the employee. ${model.ack.dateLabel} ${model.ack.date.replace(/\u00a0/g, ' ')}.` : 'Not signed by the employee yet.'}</p>
        </section>
      )}
    </div>
  )
}

export default function LetterViewer({ letter, communication, onClose, onOpened, startAt }) {
  const paper = communication || letter
  const signing = useLetterSigning()
  const prepared = useMemo(() => (communication ? prepareCommunication(communication) : prepareLetter(letter)), [letter, communication])
  const rootRef = useRef(null)
  const closeRef = useRef(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const openedOnce = useRef(false)
  const cardRef = useRef(null)
  const doneRef = useRef(null)
  const [signedNotice, setSignedNotice] = useState(null)

  useModal(rootRef, { onEscape: onClose, initialFocus: () => closeRef.current })
  useEffect(() => {
    if (onOpened && !openedOnce.current) { openedOnce.current = true; onOpened(paper) }
  }, [paper, onOpened])

  // Update 59: who can sign this letter now (a warning letter only; a communication is not signed)
  const isMember = Boolean(letter && !communication && signing.meId && letter.memberId === signing.meId)
  const isDirector = Boolean(letter && !communication && signing.isDirector)
  const status = letter && !communication ? signingStatus(letter) : null
  const canAcknowledge = isMember && status.needsMember && typeof signing.acknowledge === 'function'
  const canDirectorSign = !canAcknowledge && isDirector && status.needsDirector && typeof signing.sign === 'function'
  const notes = letter && !communication ? signingNotes(letter, { isMember, isDirector }) : []
  const goToCard = () => {
    const el = cardRef.current
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    el.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (startAt !== 'sign') return undefined
    const t = setTimeout(goToCard, 80)
    return () => clearTimeout(t)
  }, [startAt])                                      // eslint-disable-line react-hooks/exhaustive-deps
  const onSigned = (who, kept) => setSignedNotice({ who, kept })
  useEffect(() => { if (signedNotice && doneRef.current) doneRef.current.focus() }, [signedNotice])

  const act = (kind) => {
    setBusy(kind); setProblem('')
    try {
      const file = communication ? buildCommunicationFile(communication, prepared) : buildLetterFile(letter, prepared)
      if (kind === 'print') printBytes(file.bytes, file.fileName); else saveBytes(file.bytes, file.fileName)
    } catch { setProblem('The file could not be made. Please try again.') }
    setTimeout(() => setBusy(''), 600)
  }
  const { model, layout } = prepared
  const heading = communication ? communication.title : `${LEVEL_NAME[letter.level] || 'Warning letter'} – ${NATURE_LABEL[letter.nature] || ''}`.replace(/ – $/, '')
  const kindName = communication ? KIND_LABEL[communication.kind] : 'Warning letter'

  return (
    <div ref={rootRef} className="no-print sns-letter-overlay" role="dialog" aria-modal="true" aria-label={`${kindName} ${model.ref}`}>
      <div className="sns-card sns-fade-in sns-letter-viewer">
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '0.9rem 1.2rem', gap: '0.75rem' }}>
          <div style={{ minWidth: 0 }}>
            <h3 className="sns-display" style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{heading}</h3>
            <p className="sns-text-soft sns-mono" style={{ fontSize: '0.74rem' }}>{communication ? `${kindName} · ` : ''}{model.ref}</p>
          </div>
          <button ref={closeRef} onClick={onClose} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="sns-letter-viewer-body">
          {paper.withdrawnAt && (
            <div className="sns-letter-withdrawn" role="status" data-letter-withdrawn="true">
              <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span><strong>{communication ? 'This paper was withdrawn' : 'This letter was withdrawn'}</strong> on {formatEatDateTimeComma(new Date(paper.withdrawnAt))}. Reason: {paper.withdrawReason || 'not given'}.{communication ? '' : ' It no longer counts as a warning.'}</span>
            </div>
          )}
          {signedNotice && (
            <p ref={doneRef} tabIndex={-1} role="status" className="sns-sign-done" data-sign-done={signedNotice.who}>
              <Check size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {signedNotice.who === 'member' ? 'Thank you. Your signature and the date are now on the letter.' : 'Your signature is now on the letter.'}
                {signedNotice.kept && signedNotice.kept.kept ? ' Your signature was kept: you can choose it on your next letters.' : ''}
                {signedNotice.kept && signedNotice.kept.message ? ` It could not be kept for later: ${signedNotice.kept.message}` : ''}
              </span>
            </p>
          )}
          {!signedNotice && <SigningNotes notes={notes} onGo={canAcknowledge || canDirectorSign ? goToCard : undefined} />}
          <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            <button type="button" className="sns-btn-primary" onClick={() => act('download')} disabled={busy !== ''} data-letter-download="true"><Download size={16} aria-hidden="true" /> Download PDF</button>
            <button type="button" className="sns-btn-secondary" onClick={() => act('print')} disabled={busy !== ''} data-letter-print="true"><Printer size={16} aria-hidden="true" /> Print</button>
          </div>
          {problem && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.82rem', marginBottom: '0.7rem' }}>{problem}</p>}
          <div className="sns-letter-sheet"><LetterPreview layout={layout} label={`${kindName} ${model.ref}`} /></div>
          {canAcknowledge && <AcknowledgeCard letter={letter} cardRef={cardRef} onDone={onSigned} />}
          {canDirectorSign && <DirectorSignCard letter={letter} cardRef={cardRef} onDone={onSigned} />}
          <details className="sns-letter-textblock">
            <summary>Read it as text</summary>
            <PlainText model={model} />
          </details>
        </div>
      </div>
    </div>
  )
}
