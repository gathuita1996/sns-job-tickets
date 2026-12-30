import { useEffect, useMemo, useRef, useState } from 'react'
import { Eraser, Undo2 } from 'lucide-react'
import { PEN_COLOR, SIGNATURE, compactSignature, signatureSegments, smoothPath, svgPath } from '../lib/signature'

// The place where a person draws a signature (Update 59), with a finger, a pen or the mouse.
//
// The drawing is kept as the pen strokes, in a box of its own (SIGNATURE.padW x SIGNATURE.padH = 600 x 200) whatever size the pad has on the screen, so a
// signature drawn on a phone and one drawn on a large screen are the same kind of thing. Every time the pen is lifted, onChange is called with the answer
// of compactSignature (src/lib/signature.js): { ok: true, signature } when it can be a signature, { ok: false, problem } when it cannot (a tick or a
// dot, too many lifts of the pen), or null when nothing is drawn. While the pen is down nothing is reported, so the person is never told off in
// the middle of a stroke.
//   onChange(answer|null)    disabled   the pad is shown but cannot be drawn on (while the form is being sent)    label   what a screen reader says it is
//
// Drawing needs a finger, a pen or a mouse: that is what a drawn signature is. (A person who cannot draw can ask the Director, who can sign for the
// letter on their behalf only on paper, as before: the paper copy is still part of the letter.)

const MIN_STEP = 0.8          // a point closer than this (in the 600 x 200 box) to the one before adds nothing
const PAD_LABEL = 'Signature pad. Draw your signature with your finger, a pen or the mouse.'

export default function SignaturePad({ id, onChange, disabled = false, label = PAD_LABEL }) {
  const svgRef = useRef(null)
  const active = useRef(null)                          // the pointer that is drawing now (a second finger is ignored)
  const callback = useRef(onChange)
  callback.current = onChange
  const [strokes, setStrokes] = useState([])           // [[[x, y], [x, y], ...], ...] in the pad's own box
  const [drawing, setDrawing] = useState(false)

  // From a place on the screen to a place in the pad's box. The pad is drawn "to fit" inside whatever room it has, so the same fit is undone here.
  function toBox(event) {
    const svg = svgRef.current
    const r = svg.getBoundingClientRect()
    const scale = Math.min(r.width / SIGNATURE.padW, r.height / SIGNATURE.padH) || 1
    const offX = (r.width - SIGNATURE.padW * scale) / 2
    const offY = (r.height - SIGNATURE.padH * scale) / 2
    return [(event.clientX - r.left - offX) / scale, (event.clientY - r.top - offY) / scale]
  }

  function down(e) {
    if (disabled || active.current != null) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    try { svgRef.current.setPointerCapture(e.pointerId) } catch { /* a pointer that has already gone: the pad still draws */ }
    active.current = e.pointerId
    const p = toBox(e)
    setStrokes((s) => [...s, [p]])
    setDrawing(true)
  }
  function move(e) {
    if (active.current !== e.pointerId) return
    e.preventDefault()
    // a fast pen sends more positions than there are events: the browser keeps the ones in between ("coalesced"), and they make the line smooth
    const native = e.nativeEvent
    const list = native && typeof native.getCoalescedEvents === 'function' && native.getCoalescedEvents().length > 0 ? native.getCoalescedEvents() : [e]
    const points = list.map(toBox)
    setStrokes((s) => {
      if (s.length === 0) return s
      const last = s[s.length - 1]
      let grown = null                                  // a copy of the stroke, made only when a point is really added
      for (const p of points) {
        const base = grown || last
        const prev = base[base.length - 1]
        if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= MIN_STEP) { if (!grown) grown = last.slice(); grown.push(p) }
      }
      return grown ? [...s.slice(0, -1), grown] : s
    })
  }
  function up(e) {
    if (active.current !== e.pointerId) return
    active.current = null
    try { svgRef.current.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    setDrawing(false)
  }

  // Tell the form what is drawn, each time the pen is lifted (and when the pad is cleared)
  useEffect(() => {
    if (drawing) return
    callback.current(strokes.length === 0 ? null : compactSignature(strokes))
  }, [strokes, drawing])

  const clear = () => { active.current = null; setDrawing(false); setStrokes([]) }
  const undo = () => setStrokes((s) => s.slice(0, -1))

  const shown = useMemo(() => strokes.map((s) => svgPath(smoothPath(s))), [strokes])
  const empty = strokes.length === 0

  return (
    <div className="sns-sigpad-wrap" data-sigpad="true">
      <svg ref={svgRef} id={id} className="sns-sigpad" viewBox={`0 0 ${SIGNATURE.padW} ${SIGNATURE.padH}`} role="img" aria-label={label} data-sigpad-empty={empty ? 'true' : 'false'} data-sigpad-strokes={strokes.length}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()}>
        <line x1="28" y1="150" x2={SIGNATURE.padW - 28} y2="150" className="sns-sigpad-line" />
        <text x="30" y="173" className="sns-sigpad-hint">Sign above the line</text>
        {empty && <text x={SIGNATURE.padW / 2} y="92" textAnchor="middle" className="sns-sigpad-prompt">Draw your signature here</text>}
        {shown.map((d, i) => <path key={i} d={d} fill="none" stroke={PEN_COLOR} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <div className="sns-sigpad-actions">
        <button type="button" className="sns-btn-secondary sns-sigpad-btn" onClick={undo} disabled={disabled || empty} data-sigpad-undo="true"><Undo2 size={14} aria-hidden="true" /> Undo</button>
        <button type="button" className="sns-btn-secondary sns-sigpad-btn" onClick={clear} disabled={disabled || empty} data-sigpad-clear="true"><Eraser size={14} aria-hidden="true" /> Clear</button>
      </div>
    </div>
  )
}

// A signature as a small picture (the saved signatures, and anywhere a signature is listed). `signature` is what the database holds.
export function SignatureThumb({ signature, title = 'Signature' }) {
  const paths = useMemo(() => signatureSegments(signature).map(svgPath), [signature])
  if (!signature || paths.length === 0) return null
  const m = 6
  return (
    <svg className="sns-sigthumb" viewBox={`${-m} ${-m} ${signature.w + 2 * m} ${signature.h + 2 * m}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={title} data-sigthumb="true">
      {paths.map((d, i) => <path key={i} d={d} fill="none" stroke={PEN_COLOR} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
    </svg>
  )
}
