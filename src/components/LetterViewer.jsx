import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Download, Printer, X } from 'lucide-react'
import LetterPreview from './LetterPreview'
import { buildCommunicationFile, buildLetterFile, prepareCommunication, prepareLetter } from '../lib/letterFile'
import { KIND_LABEL } from '../lib/communications'
import { printBytes, saveBytes } from '../lib/pdfActions'
import { LEVEL_NAME, NATURE_LABEL } from '../lib/warningLetter'
import { formatEatDateTimeComma } from '../lib/eat'
import { useModal } from '../lib/useModal'

// A letter, as a window: the paper exactly as it was issued (the same pages that are in the PDF and in the email), with Download and Print. It shows a
// warning letter (Update 55) or any paper sent through Communications (Update 56: official letters, memos, notices, circulars, directives and other
// official documents). This is the code that carries the page layout and the pictures, so it is loaded only when a letter is opened.
//   letter         a warning letter as the app reads it (mapWarningLetter)
//   communication  a paper as the app reads it (mapCommunication)          (one of the two)
//   onOpened       called once when the window opens, for the person's own paper that they had not opened before (the database remembers the first time)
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
    </div>
  )
}

export default function LetterViewer({ letter, communication, onClose, onOpened }) {
  const paper = communication || letter
  const prepared = useMemo(() => (communication ? prepareCommunication(communication) : prepareLetter(letter)), [letter, communication])
  const rootRef = useRef(null)
  const closeRef = useRef(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const openedOnce = useRef(false)

  useModal(rootRef, { onEscape: onClose, initialFocus: () => closeRef.current })
  useEffect(() => {
    if (onOpened && !openedOnce.current) { openedOnce.current = true; onOpened(paper) }
  }, [paper, onOpened])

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
          <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            <button type="button" className="sns-btn-primary" onClick={() => act('download')} disabled={busy !== ''} data-letter-download="true"><Download size={16} aria-hidden="true" /> Download PDF</button>
            <button type="button" className="sns-btn-secondary" onClick={() => act('print')} disabled={busy !== ''} data-letter-print="true"><Printer size={16} aria-hidden="true" /> Print</button>
          </div>
          {problem && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.82rem', marginBottom: '0.7rem' }}>{problem}</p>}
          <div className="sns-letter-sheet"><LetterPreview layout={layout} label={`${kindName} ${model.ref}`} /></div>
          <details className="sns-letter-textblock">
            <summary>Read it as text</summary>
            <PlainText model={model} />
          </details>
        </div>
      </div>
    </div>
  )
}
