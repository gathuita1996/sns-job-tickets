import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, Download, Printer, X } from 'lucide-react'
import LetterPreview from './LetterPreview'
import { buildLetterFile, prepareLetter } from '../lib/letterFile'
import { LEVEL_NAME, NATURE_LABEL } from '../lib/warningLetter'
import { formatEatDateTimeComma } from '../lib/eat'
import { useModal } from '../lib/useModal'

// A warning letter, as a window: the letter exactly as it was issued (the same page that is in the PDF and in the email), with Download and
// Print. This is the code that carries the page layout and the two pictures, so it is loaded only when a letter is opened.
//   letter     the letter as the app reads it (mapWarningLetter)
//   onOpened   called once when the window opens, for the member's own letter that they had not opened before (the database remembers the first time)
function saveBytes(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url; a.download = fileName; a.rel = 'noopener'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}
// printing the PDF itself: it is loaded in a hidden frame and that frame is printed; where the browser will not (some phones), the file is saved instead
function printBytes(bytes, fileName) {
  let url = ''
  try {
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    frame.onload = () => {
      try { frame.contentWindow.focus(); frame.contentWindow.print() } catch { saveBytes(bytes, fileName) }
      setTimeout(() => { frame.remove(); URL.revokeObjectURL(url) }, 60000)
    }
    frame.src = url
    document.body.appendChild(frame)
  } catch { saveBytes(bytes, fileName) }
}

function PlainText({ model }) {
  return (
    <div className="sns-letter-text">
      <p>{model.ref} · {model.date} · {model.confidential}</p>
      <p>{model.addressee.map((line, i) => <span key={i}>{line}<br /></span>)}</p>
      <p>{model.salutation}</p>
      <h4>{model.subject}</h4>
      {model.sections.map((section) => (
        <section key={section.heading}>
          <h5>{section.heading}</h5>
          {section.blocks.map((block, i) => {
            if (block.type === 'p') return <p key={i}>{block.runs.map((r, j) => (r.bold ? <strong key={j}>{r.text}</strong> : <span key={j}>{r.text}</span>))}</p>
            if (block.type === 'bullets') return <ul key={i}>{block.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
            return (
              <table key={i}>
                <thead><tr>{block.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
                <tbody>{block.rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v}</td></tr>)}</tbody>
              </table>
            )
          })}
        </section>
      ))}
      <p>{model.closing} {model.signName}, {model.signTitle}</p>
    </div>
  )
}

export default function LetterViewer({ letter, onClose, onOpened }) {
  const prepared = useMemo(() => prepareLetter(letter), [letter])
  const rootRef = useRef(null)
  const closeRef = useRef(null)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState('')
  const openedOnce = useRef(false)

  useModal(rootRef, { onEscape: onClose, initialFocus: () => closeRef.current })
  useEffect(() => {
    if (onOpened && !openedOnce.current) { openedOnce.current = true; onOpened(letter) }
  }, [letter, onOpened])

  const act = (kind) => {
    setBusy(kind); setProblem('')
    try {
      const file = buildLetterFile(letter, prepared)
      if (kind === 'print') printBytes(file.bytes, file.fileName); else saveBytes(file.bytes, file.fileName)
    } catch { setProblem('The file could not be made. Please try again.') }
    setTimeout(() => setBusy(''), 600)
  }
  const { model, layout } = prepared
  const heading = `${LEVEL_NAME[letter.level] || 'Warning letter'} – ${NATURE_LABEL[letter.nature] || ''}`.replace(/ – $/, '')

  return (
    <div ref={rootRef} className="no-print sns-letter-overlay" role="dialog" aria-modal="true" aria-label={`Warning letter ${model.ref}`}>
      <div className="sns-card sns-fade-in sns-letter-viewer">
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '0.9rem 1.2rem', gap: '0.75rem' }}>
          <div style={{ minWidth: 0 }}>
            <h3 className="sns-display" style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{heading}</h3>
            <p className="sns-text-soft sns-mono" style={{ fontSize: '0.74rem' }}>{model.ref}</p>
          </div>
          <button ref={closeRef} onClick={onClose} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="sns-letter-viewer-body">
          {letter.withdrawnAt && (
            <div className="sns-letter-withdrawn" role="status" data-letter-withdrawn="true">
              <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span><strong>This letter was withdrawn</strong> on {formatEatDateTimeComma(new Date(letter.withdrawnAt))}. Reason: {letter.withdrawReason || 'not given'}. It no longer counts as a warning.</span>
            </div>
          )}
          <div className="flex gap-2" style={{ flexWrap: 'wrap', marginBottom: '0.9rem' }}>
            <button type="button" className="sns-btn-primary" onClick={() => act('download')} disabled={busy !== ''} data-letter-download="true"><Download size={16} aria-hidden="true" /> Download PDF</button>
            <button type="button" className="sns-btn-secondary" onClick={() => act('print')} disabled={busy !== ''} data-letter-print="true"><Printer size={16} aria-hidden="true" /> Print</button>
          </div>
          {problem && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.82rem', marginBottom: '0.7rem' }}>{problem}</p>}
          <div className="sns-letter-sheet"><LetterPreview layout={layout} label={`Warning letter ${model.ref}`} /></div>
          <details className="sns-letter-textblock">
            <summary>Read the letter as text</summary>
            <PlainText model={model} />
          </details>
        </div>
      </div>
    </div>
  )
}
