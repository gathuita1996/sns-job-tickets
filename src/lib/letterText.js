// Measuring and wrapping text for the letters (warning letters and every other communication): how wide a piece of text is in the standard
// Helvetica fonts, and where a paragraph breaks into lines. Kept apart from the page layout (letterLayout.js) and the letterhead (letterhead.js),
// which both need it.
import { winAnsiBytes } from './receiptLayout.js'
import { HELVETICA, HELVETICA_BOLD } from './pdfMetrics.js'

// ---- text ----------------------------------------------------------------------------------------------------------------------
// Italic and regular have the same widths in Helvetica; only bold differs.
export function width(font, size, text) {
  const widths = font === 'bold' ? HELVETICA_BOLD : HELVETICA
  let w = 0
  for (const b of winAnsiBytes(text)) w += widths[b - 32] || 0
  return (w / 1000) * size
}

// Breaks runs of text ({ text, bold, italic }) into lines no wider than maxWidth. A word wider than a whole line is broken by letters.
// Result: [[{ text, font }]] - each line is a list of pieces, each piece in one font.
export function wrapRuns(runs, size, maxWidth, firstIndent = 0) {
  const tokens = []
  for (const r of runs) {
    const font = r.bold ? 'bold' : r.italic ? 'italic' : 'regular'
    for (const part of String(r.text).split(/( )/)) if (part !== '') tokens.push({ text: part, font, space: part === ' ' })
  }
  const lines = []
  let cur = [], curW = 0
  const avail = () => maxWidth - (lines.length === 0 ? firstIndent : 0)
  const flush = () => {
    while (cur.length && cur[cur.length - 1].space) cur.pop()
    if (cur.length) lines.push(cur)
    cur = []; curW = 0
  }
  for (const tok of tokens) {
    const w = width(tok.font, size, tok.text)
    if (tok.space) { if (cur.length) { cur.push({ ...tok, w }); curW += w } continue }
    if (cur.length && curW + w > avail() + 0.001) flush()
    if (w > avail() + 0.001) {                                     // a very long word: break it by letters
      let piece = ''
      for (const ch of Array.from(tok.text)) {
        if (piece && curW + width(tok.font, size, piece + ch) > avail() + 0.001) { cur.push({ text: piece, font: tok.font, w: width(tok.font, size, piece) }); curW += width(tok.font, size, piece); flush(); piece = '' }
        piece += ch
      }
      if (piece) { cur.push({ text: piece, font: tok.font, w: width(tok.font, size, piece) }); curW += width(tok.font, size, piece) }
      continue
    }
    cur.push({ ...tok, w }); curW += w
  }
  flush()
  if (lines.length === 0) lines.push([])
  // join neighbouring pieces in the same font
  return lines.map((line) => {
    const out = []
    for (const t of line) {
      const last = out[out.length - 1]
      if (last && last.font === t.font) { last.text += t.text; last.w += t.w } else out.push({ text: t.text, font: t.font, w: t.w })
    }
    return out
  })
}
