// What a warning letter looks like on the page, as a plain list of things to draw (text, lines, rectangles, pictures) in PDF page units:
// an A4 page (595.28 x 841.89), origin at the bottom-left, y going up.
//
// The layout copies the company's warning letter template: the logo and the address line on top with the blue rule under them, the faint logo
// behind the text, the numbered sections with the blue "RE:" heading and the dark blue section headings, the Details table, the sign-off, the
// employee's acknowledgement of receipt, and the grey footer. The template runs over several pages because it holds every option; a letter
// holds one of each, and the whole letter has to be ONE page, so the type is made as large as it can be while everything still fits
// (fitLetter), and the Director is told on the form if it would have to be set smaller than is comfortable to read.
//
// The very same list is drawn two ways -- written into the PDF (letterPdf.js) and drawn on screen as the preview (LetterPreview.jsx) -- so
// what the Director checks on screen is exactly what the member gets.
import { winAnsiBytes } from './receiptLayout.js'
import { HELVETICA, HELVETICA_BOLD } from './pdfMetrics.js'

export const PAGE = { w: 595.28, h: 841.89 }                     // A4
export const MARGIN = { left: 46, right: 46, top: 30, bottom: 48 }
export const TEXT_WIDTH = PAGE.w - MARGIN.left - MARGIN.right
export const BIGGEST = 10                                        // the largest body text, in points
export const COMFORT = 8                                         // below this the Director is asked to shorten the letter (the form will not issue it)
export const SMALLEST = 6                                        // a safety net: any letter the database accepts still comes out on ONE page, at least this small

const BLACK = [0, 0, 0]
const BLUE = [0x0b / 255, 0x6f / 255, 0xc9 / 255]                // 0B6FC9: the "RE:" line and the rules
const NAVY = [0x1f / 255, 0x3a / 255, 0x5f / 255]                // 1F3A5F: the section headings
const ADDRESS = [0x55 / 255, 0x55 / 255, 0x55 / 255]             // 555555
const FAINT = [0x77 / 255, 0x77 / 255, 0x77 / 255]               // 777777: the footer
const TABLE_HEAD = [0xea / 255, 0xf2 / 255, 0xfb / 255]          // EAF2FB
const BORDER = [0xbb / 255, 0xbb / 255, 0xbb / 255]              // BBBBBB

// the logo is drawn as high as this; the pictures are 440 x 181 and 560 x 231
export const LOGO = { w: 440, h: 181 }
export const WATERMARK = { w: 322.5, h: 132.75 }                // as in the template: 113.8 x 46.8 mm, in the middle of the page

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

// ---- the page ----------------------------------------------------------------------------------------------------------------
// model: composeLetter(...) from warningLetter.js.  Lays the letter out with body text `size` points high.
// Returns { items, bottom, limit, fits, size }: bottom is where the last thing ends (measured from the top of the page), limit is the lowest it may go.
export function layoutLetter(model, size) {
  const S = size
  const items = []
  const L = MARGIN.left
  const W = TEXT_WIDTH
  const limit = PAGE.h - MARGIN.bottom
  const pitch = 1.18 * S                                            // the distance from one line to the next
  const gap = 0.42 * S                                              // between paragraphs
  let y = MARGIN.top                                               // measured from the TOP of the page

  const baselineIn = (top, lineH, fontSize) => top + (lineH - 1.117 * fontSize) / 2 + 0.905 * fontSize
  const Y = (top) => +(PAGE.h - top).toFixed(2)                    // top-down -> PDF y
  const text = (x, top, lineH, fontSize, font, str, fill = BLACK) => { if (str !== '') items.push({ kind: 'text', x: +x.toFixed(2), y: Y(baselineIn(top, lineH, fontSize)), text: str, font, size: +fontSize.toFixed(2), fill, w: +width(font, fontSize, str).toFixed(2) }) }
  const rule = (x1, x2, top, stroke, lineWidth) => items.push({ kind: 'line', x1: +x1.toFixed(2), y1: Y(top), x2: +x2.toFixed(2), y2: Y(top), stroke, width: lineWidth })

  // lines of runs, left-aligned; returns the height used
  function paragraph(runs, { x = L, w = W, fontSize = S, lineH = pitch, fill = BLACK, firstIndent = 0, at = y } = {}) {
    const lines = wrapRuns(runs, fontSize, w, firstIndent)
    lines.forEach((line, i) => {
      let px = x + (i === 0 ? firstIndent : 0)
      for (const piece of line) { text(px, at + i * lineH, lineH, fontSize, piece.font, piece.text, fill); px += piece.w }
    })
    return lines.length * lineH
  }
  const para = (runs, opts = {}) => { y += paragraph(runs, opts) + (opts.after == null ? gap : opts.after) }
  const one = (str, font = 'regular', opts = {}) => para([{ text: str, bold: font === 'bold', italic: font === 'italic' }], opts)

  // the faint logo behind everything
  items.push({ kind: 'image', id: 'watermark', x: +((PAGE.w - WATERMARK.w) / 2).toFixed(2), y: +((PAGE.h - WATERMARK.h) / 2).toFixed(2), w: WATERMARK.w, h: WATERMARK.h })

  // ---- the letterhead: logo, address line, blue rule --------------------------------------------------------------------------
  const logoH = 30
  const logoW = +(logoH * LOGO.w / LOGO.h).toFixed(2)
  items.push({ kind: 'image', id: 'logo', x: L, y: Y(y + logoH), w: logoW, h: logoH })
  y += logoH + 1.5
  const addrSize = Math.min(8.5, Math.max(6.8, S * 9 / 11 + 0.2))
  text(L, y, addrSize * 1.25, addrSize, 'regular', model.address, ADDRESS)
  y += addrSize * 1.25 + 3
  rule(L, L + W, y, BLUE, 1)
  y += 0.75 * S

  // ---- reference and date, confidential and how it is delivered, who it is for --------------------------------------------------
  // (two to a line: the template has each on a line of its own; the words are the same)
  const both = (leftRuns, rightRuns, after) => {
    paragraph(leftRuns, { w: W })
    const rw = rightRuns.reduce((n, r) => n + width(r.bold ? 'bold' : 'regular', S, r.text), 0)
    let px = L + W - rw
    for (const r of rightRuns) { text(px, y, pitch, S, r.bold ? 'bold' : 'regular', r.text); px += width(r.bold ? 'bold' : 'regular', S, r.text) }
    y += pitch + after
  }
  both([{ text: 'Ref: ', bold: true }, { text: model.ref }], [{ text: 'Date: ', bold: true }, { text: model.date }], 0.25 * S)
  both([{ text: model.confidential, bold: true }], [{ text: model.delivered, bold: true }], 0.55 * S)
  model.addressee.forEach((line, i) => one(line, 'regular', { after: i === model.addressee.length - 1 ? 0.6 * S : 0 }))
  one(model.salutation, 'regular', { after: 0.4 * S })

  // ---- the subject line -------------------------------------------------------------------------------------------------------
  const h1 = S * 13 / 11
  para([{ text: model.subject, bold: true }], { fontSize: h1, lineH: 1.2 * h1, fill: BLUE, after: 0.3 * S })

  // ---- the sections -----------------------------------------------------------------------------------------------------------
  const h2 = S * 11.5 / 11
  for (const section of model.sections) {
    y += 0.4 * S
    para([{ text: section.heading, bold: true }], { fontSize: h2, lineH: 1.18 * h2, fill: NAVY, after: 0.18 * S })
    for (const block of section.blocks) {
      if (block.type === 'p') para(block.runs)
      else if (block.type === 'bullets') {
        block.items.forEach((item) => {
          text(L + 0.9 * S, y, pitch, S, 'regular', '\u2022')
          para([{ text: item }], { x: L + 1.9 * S, w: W - 1.9 * S, after: 0.25 * S })
        })
        y += 0.25 * S
      } else if (block.type === 'table') {
        const c1 = Math.round(W * 0.32 * 100) / 100, c2 = W - c1
        const padV = 0.13 * S, padH = 0.5 * S
        const rows = [block.head, ...block.rows]
        const heights = rows.map((cells, r) => Math.max(...cells.map((cell, i) => wrapRuns([{ text: cell, bold: r === 0 }], S, (i === 0 ? c1 : c2) - 2 * padH).length)) * pitch + 2 * padV)
        const top = y
        let rowTop = top
        rows.forEach((cells, r) => {
          if (r === 0) items.push({ kind: 'rect', x: L, y: Y(rowTop + heights[r]), w: W, h: heights[r], fill: TABLE_HEAD })
          cells.forEach((cell, i) => paragraph([{ text: cell, bold: r === 0 }], { x: L + (i === 0 ? 0 : c1) + padH, w: (i === 0 ? c1 : c2) - 2 * padH, at: rowTop + padV }))
          rowTop += heights[r]
        })
        // the grid, in the template's light grey
        let lineTop = top
        rule(L, L + W, lineTop, BORDER, 0.5)
        heights.forEach((h) => { lineTop += h; rule(L, L + W, lineTop, BORDER, 0.5) })
        ;[L, L + c1, L + W].forEach((vx) => items.push({ kind: 'line', x1: +vx.toFixed(2), y1: Y(top), x2: +vx.toFixed(2), y2: Y(lineTop), stroke: BORDER, width: 0.5 }))
        y = lineTop + gap
      }
    }
  }

  // ---- the sign-off (left) and the employee's acknowledgement of receipt (right) ---------------------------------------------------
  // (the template has the acknowledgement under the signature; side by side saves five lines, and the words are the same)
  y += 0.35 * S
  const leftW = 0.36 * W
  const panelX = L + leftW + 0.04 * W, panelW = W - leftW - 0.04 * W
  const pad = 0.55 * S
  const rowTop = y
  let ly = rowTop
  ly += paragraph([{ text: model.closing }], { x: L, w: leftW, at: ly })
  ly += 2.4 * S
  rule(L, L + Math.min(leftW, 140), ly, BLACK, 0.6)
  ly += 0.12 * S
  ly += paragraph([{ text: model.signName, bold: true }], { x: L, w: leftW, at: ly })
  ly += paragraph([{ text: model.signTitle }], { x: L, w: leftW, at: ly })
  ly += paragraph([{ text: model.cc }], { x: L, w: leftW, at: ly })

  let ry = rowTop + pad
  const inX = panelX + pad, inW = panelW - 2 * pad
  ry += paragraph([{ text: model.ack.heading, bold: true }], { x: inX, w: inW, at: ry }) + 0.2 * S
  model.ack.paragraphs.forEach((runs, i) => { ry += paragraph(runs, { x: inX, w: inW, at: ry }) + (i === model.ack.paragraphs.length - 1 ? 0 : 0.2 * S) })
  ry += pad
  ;[[panelX, rowTop, panelX + panelW, rowTop], [panelX, ry, panelX + panelW, ry]].forEach(([x1, y1, x2, y2]) => rule(x1, x2, y1, BLUE, 0.75))
  ;[panelX, panelX + panelW].forEach((vx) => items.push({ kind: 'line', x1: +vx.toFixed(2), y1: Y(rowTop), x2: +vx.toFixed(2), y2: Y(ry), stroke: BLUE, width: 0.75 }))
  y = Math.max(ly, ry)

  const bottom = y

  // ---- the footer -------------------------------------------------------------------------------------------------------------
  const centre = (str, top, fontSize, font, fill) => text(PAGE.w / 2 - width(font, fontSize, str) / 2, top, fontSize * 1.2, fontSize, font, str, fill)
  centre(model.issued, PAGE.h - 40, 6.5, 'italic', FAINT)
  centre(model.footer, PAGE.h - 31, 7.5, 'regular', FAINT)

  return { items, bottom: +bottom.toFixed(2), limit, fits: bottom <= limit, size: S }
}

// The letter with the largest type that lets it fit on the page.
export function fitLetter(model, { max = BIGGEST, min = SMALLEST, step = 0.25 } = {}) {
  let last = null
  for (let s = max; s >= min - 1e-9; s -= step) {
    last = layoutLetter(model, +s.toFixed(2))
    if (last.fits) return { ...last, comfortable: last.size >= COMFORT }
  }
  return { ...last, comfortable: false }
}
