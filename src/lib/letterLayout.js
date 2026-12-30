// What a letter looks like on the page, as plain lists of things to draw (text, lines, rectangles, pictures) in PDF page units, one list for each
// A4 page (595.28 x 841.89, the origin at the bottom-left, y going up). It lays out every official paper the app makes: the warning letters and all
// the other communications (official letters, memos, notices, circulars, directives, other documents).
//
// Update 56: the company's new letterhead (letterhead.js) and NO PAGE LIMIT. The words flow from page to page between the header and the footer of
// each page. The type is as large as it can be, never above 12 points; it is made smaller (never below 10 points) only when that saves a page, so a
// letter that is a few lines too long for one page is set a little smaller instead of leaving three lines on a second page. A paper that would still
// need more than MAX_PAGES pages at 10 points is refused by the form (the screen says so).
// Update 57: a warning letter has its own, smaller limit, WARNING_LETTER_MAX_PAGES (two pages); every other paper keeps MAX_PAGES.
//
// The page breaks follow the usual rules of a good letter: a heading is never left alone at the bottom of a page, a paragraph is never split to leave
// one line on either page, a table is broken between its rows and begins again with its heading row on the next page, and the signature never stands
// alone on a page (the lines before it come with it).
//
// The very same lists are drawn two ways -- written into the PDF (letterPdf.js) and drawn on screen as the preview (LetterPreview.jsx) -- so what the
// Director checks on screen is exactly what the member gets.
import { width, wrapRuns } from './letterText.js'
import { COLORS, CONTENT_W, FRAME, MARGIN, PAGE, RIGHT, furniture } from './letterhead.js'
import { PEN_RGB, inkItem } from './signature.js'

export { PAGE, MARGIN, width, wrapRuns }
export const TEXT_WIDTH = CONTENT_W
export const BIGGEST = 12                                        // the largest text, in points
export const SMALLEST = 10                                       // the smallest: a paper that would need smaller type to fit MAX_PAGES is refused
export const MAX_PAGES = 6                                       // the most pages any other paper (Communications) may take: a sanity limit, far more than the boxes allow
export const WARNING_LETTER_MAX_PAGES = 2                        // Update 57: a warning letter takes two pages at the most

const INK = COLORS.ink
const BLUE = COLORS.blue
const NAVY = [0x1f / 255, 0x3a / 255, 0x5f / 255]                // 1F3A5F: the section headings
const FAINT = COLORS.grey
const PEN = PEN_RGB                                                // the ink of a signature: a dark pen blue, so a signature is never mistaken for typed text (the same on the pad and in the PDF)
const TABLE_HEAD = [0xea / 255, 0xf2 / 255, 0xfb / 255]          // EAF2FB
const BORDER = [0xbb / 255, 0xbb / 255, 0xbb / 255]              // BBBBBB

const r2 = (n) => +Number(n).toFixed(2)
const Y = (top) => +(PAGE.h - top).toFixed(2)                    // top-down -> PDF y
const baselineIn = (top, lineH, fontSize) => top + (lineH - 1.117 * fontSize) / 2 + 0.905 * fontSize

function pushText(items, x, top, lineH, fontSize, font, str, fill = INK) {
  if (str === '') return
  items.push({ kind: 'text', x: r2(x), y: Y(baselineIn(top, lineH, fontSize)), text: str, font, size: r2(fontSize), fill, w: r2(width(font, fontSize, str)) })
}
const pushRule = (items, x1, x2, top, stroke, lineWidth) => items.push({ kind: 'line', x1: r2(x1), y1: Y(top), x2: r2(x2), y2: Y(top), stroke, width: lineWidth })
const pushVertical = (items, x, top, bottom, stroke, lineWidth) => items.push({ kind: 'line', x1: r2(x), y1: Y(top), x2: r2(x), y2: Y(bottom), stroke, width: lineWidth })

// Lays words out as lines in a box: where they break, how high they are, and how to draw line i at a given top.
function setup(runs, { x, w, size, lineH, fill = INK, firstIndent = 0, align = 'left' }) {
  const lines = wrapRuns(runs, size, w, firstIndent)
  const drawLine = (i, top, items) => {
    const line = lines[i]
    let px = x + (i === 0 ? firstIndent : 0)
    if (align === 'center') px = x + (w - line.reduce((n, p) => n + p.w, 0)) / 2
    for (const piece of line) { pushText(items, px, top, lineH, size, piece.font, piece.text, fill); px += piece.w }
  }
  return { lines, h: lines.length * lineH, drawLine }
}

// ---- the pieces of a page ----------------------------------------------------------------------------------------------------------
// An atom is a piece that is never split: a line of a paragraph, a row of a table, the sign-off. It has a height, the space that wants to be above
// and below it (the larger of the two is used between neighbours), whether it must stay on the page with the next atom, and how to draw it.
//   model: what composeLetter (warningLetter.js) or composeCommunication (communications.js) gives
function buildAtoms(model, S) {
  const L = MARGIN.left, W = CONTENT_W
  const pitch = 1.2 * S
  const gap = 0.5 * S
  const atoms = []

  // a paragraph: one atom for each line, held together so that no page gets a single line of it
  function paragraph(runs, { x = L, w = W, size = S, lineH = pitch, fill = INK, firstIndent = 0, before = 0, after = gap, keepNext = false, align = 'left', mark = null } = {}) {
    const box = setup(runs, { x, w, size, lineH, fill, firstIndent, align })
    const n = box.lines.length
    box.lines.forEach((_, i) => {
      atoms.push({
        h: lineH,
        before: i === 0 ? before : 0,
        after: i === n - 1 ? after : 0,
        keepNext: i === n - 1 ? keepNext : (n <= 3 ? true : (i === 0 || i === n - 2)),
        draw: (top, items) => {
          if (i === 0 && mark) pushText(items, mark.x, top, lineH, size, 'regular', mark.text, fill)
          box.drawLine(i, top, items)
        },
      })
    })
  }
  const one = (str, font = 'regular', opts = {}) => paragraph([{ text: str, bold: font === 'bold', italic: font === 'italic' }], opts)

  // two pieces of text on one line: one at the left, one at the right
  function pair(leftRuns, rightRuns, after) {
    const rw = rightRuns.reduce((n, r) => n + width(r.bold ? 'bold' : 'regular', S, r.text), 0)
    atoms.push({
      h: pitch, before: 0, after, keepNext: false,
      draw: (top, items) => {
        let px = L
        for (const r of leftRuns) { const f = r.bold ? 'bold' : 'regular'; pushText(items, px, top, pitch, S, f, r.text); px += width(f, S, r.text) }
        px = RIGHT - rw
        for (const r of rightRuns) { const f = r.bold ? 'bold' : 'regular'; pushText(items, px, top, pitch, S, f, r.text); px += width(f, S, r.text) }
      },
    })
  }

  // ---- the top of the letter: reference and date, who it is for, how it is addressed, what it is about -----------------------------------------
  if (model.title) paragraph([{ text: model.title, bold: true }], { fill: BLUE, align: 'center', after: 0.8 * S, keepNext: true })
  if (model.ref || model.date) pair([{ text: 'Our Ref: ', bold: true }, { text: model.ref || '' }], [{ text: 'Date: ', bold: true }, { text: model.date || '' }], 0.3 * S)
  if (model.confidential || model.delivered) pair([{ text: model.confidential || '', bold: true }], [{ text: model.delivered || '', bold: true }], 0.6 * S)
  const addressee = model.addressee || []
  addressee.forEach((line, i) => one(line, 'regular', { after: i === addressee.length - 1 ? 0.7 * S : 0, keepNext: true }))
  if (model.salutation) one(model.salutation, 'regular', { after: 0.5 * S, keepNext: true })
  if (model.subject) paragraph([{ text: model.subject, bold: true }], { fill: BLUE, after: 0.35 * S, keepNext: true })

  // ---- the sections -------------------------------------------------------------------------------------------------------------------------
  for (const section of model.sections || []) {
    if (section.heading) paragraph([{ text: section.heading, bold: true }], { fill: NAVY, before: 0.6 * S, after: 0.25 * S, keepNext: true })
    for (const block of section.blocks) {
      if (block.type === 'p') paragraph(block.runs, { align: block.align || 'left', keepNext: Boolean(block.keepNext) })
      else if (block.type === 'lines') {
        // lines typed one under the other: each is set as it was typed (and wraps by itself), with a gap after the last one only
        block.lines.forEach((line, i) => paragraph([{ text: line }], { after: i === block.lines.length - 1 ? gap : 0 }))
      } else if (block.type === 'bullets' || block.type === 'numbered') {
        block.items.forEach((item, i) => {
          const mark = block.type === 'bullets' ? '\u2022' : `${i + 1}.`
          paragraph([{ text: item }], { x: L + 1.9 * S, w: W - 1.9 * S, after: 0.25 * S, mark: { x: L + (block.type === 'bullets' ? 0.9 : 0.5) * S, text: mark } })
        })
        atoms[atoms.length - 1].after = gap
      } else if (block.type === 'kv') {
        const c1 = r2(W * 0.2), padV = 0.1 * S
        block.rows.forEach(([key, value], r) => {
          const last = r === block.rows.length - 1
          const kbox = setup([{ text: key, bold: true }], { x: L, w: c1 - 0.5 * S, size: S, lineH: pitch })
          const vbox = setup([{ text: value }], { x: L + c1, w: W - c1, size: S, lineH: pitch })
          const lines = Math.max(kbox.lines.length, vbox.lines.length)
          atoms.push({
            h: lines * pitch + padV, before: 0, after: last ? (block.rule ? 0.9 * S : gap) : 0, keepNext: !last && block.rows.length <= 5,
            draw: (top, items) => {
              kbox.lines.forEach((_, i) => kbox.drawLine(i, top + i * pitch, items))
              vbox.lines.forEach((_, i) => vbox.drawLine(i, top + i * pitch, items))
              if (last && block.rule) pushRule(items, L, L + W, top + lines * pitch + padV + 0.15 * S, BORDER, 0.5)       // a thin line under the heading block of a memo
            },
          })
        })
      } else if (block.type === 'table') {
        const c1 = r2(W * 0.32), c2 = W - c1
        const padV = 0.13 * S, padH = 0.5 * S
        const rows = [block.head, ...block.rows]
        let head = null
        rows.forEach((cells, r) => {
          const boxes = cells.map((cell, i) => setup([{ text: cell, bold: r === 0 }], { x: L + (i === 0 ? 0 : c1) + padH, w: (i === 0 ? c1 : c2) - 2 * padH, size: S, lineH: pitch }))
          const h = Math.max(...boxes.map((b) => b.lines.length)) * pitch + 2 * padV
          const atom = {
            h, before: 0, after: r === rows.length - 1 ? gap : 0, keepNext: r === 0 || (r === 1 && rows.length > 2),
            isHead: r === 0, head: null,
            draw: (top, items) => {
              if (r === 0) items.push({ kind: 'rect', x: L, y: Y(top + h), w: W, h, fill: TABLE_HEAD })
              boxes.forEach((b) => b.lines.forEach((_, i) => b.drawLine(i, top + padV + i * pitch, items)))
              if (r === 0) pushRule(items, L, L + W, top, BORDER, 0.5)
              pushRule(items, L, L + W, top + h, BORDER, 0.5)
              ;[L, L + c1, L + W].forEach((vx) => pushVertical(items, vx, top, top + h, BORDER, 0.5))
            },
          }
          if (r === 0) head = atom
          atom.head = head
          atoms.push(atom)
        })
      }
    }
  }

  // ---- the sign-off, and the employee's acknowledgement of receipt beside it when the paper has one --------------------------------------------------
  // Update 59: a warning letter carries the Director's signature, drawn in the room above his name (or the place for it, until he has signed), and the
  // employee's part has the day the letter was received, a box for the employee's signature (empty until they sign) and the day they acknowledged it.
  if (model.signName) {
    const hasAck = Boolean(model.ack)
    const signs = 'directorSignature' in model                             // the paper has the Director's signature (or the place for it)
    const leftW = (hasAck ? 0.36 : 0.62) * W
    const pad = 0.55 * S
    const closing = model.closing ? setup([{ text: model.closing }], { x: L, w: leftW, size: S, lineH: pitch }) : null
    const name = setup([{ text: model.signName, bold: true }], { x: L, w: leftW, size: S, lineH: pitch })
    const title = model.signTitle ? setup([{ text: model.signTitle }], { x: L, w: leftW, size: S, lineH: pitch }) : null
    const cc = model.cc ? setup([{ text: model.cc }], { x: L, w: leftW, size: S, lineH: pitch }) : null
    const space = model.closing ? (signs ? 3 : 2.4) * S : 0.3 * S          // room to sign
    const leftH = (closing ? closing.h : 0) + space + (model.closing ? 0.12 * S : 0) + name.h + (title ? title.h : 0) + (cc ? cc.h : 0)

    const panelX = L + leftW + 0.04 * W, panelW = W - leftW - 0.04 * W
    const inX = panelX + pad, inW = panelW - 2 * pad
    const ack = model.ack
    const ackHead = hasAck ? setup([{ text: ack.heading, bold: true }], { x: inX, w: inW, size: S, lineH: pitch }) : null
    const intro = hasAck ? setup(ack.intro, { x: inX, w: inW, size: S, lineH: pitch }) : null
    const signLabelW = hasAck ? width('regular', S, ack.signLabel) + 0.6 * S : 0
    const signH = 2.6 * S                                                 // the height of the box for the employee's signature
    const dateLine = hasAck ? setup([{ text: `${ack.dateLabel}\u00a0` }, { text: ack.date }], { x: inX, w: inW, size: S, lineH: pitch }) : null
    const decline = hasAck ? setup(ack.decline, { x: inX, w: inW, size: S, lineH: pitch }) : null
    const g = 0.3 * S
    const rightH = hasAck ? pad + ackHead.h + 0.2 * S + intro.h + g + signH + g + dateLine.h + g + decline.h + pad : 0
    const h = Math.max(leftH, rightH)

    // a thin box (four fine lines) for a signature to go in, and a faint word in it while it is empty
    const outline = (items, x, top, w, bh) => {
      pushRule(items, x, x + w, top, BORDER, 0.5); pushRule(items, x, x + w, top + bh, BORDER, 0.5)
      pushVertical(items, x, top, top + bh, BORDER, 0.5); pushVertical(items, x + w, top, top + bh, BORDER, 0.5)
    }
    const hint = (items, x, top, bh, str) => pushText(items, x + 0.5 * S, top + (bh - pitch) / 2, pitch, S, 'italic', str, FAINT)

    atoms.push({
      h, before: model.closing ? 0.5 * S : 1.1 * S, after: 0.5 * S, keepNext: Boolean(model.issued),
      draw: (top, items) => {
        let ly = top
        if (closing) { closing.lines.forEach((_, i) => closing.drawLine(i, ly + i * pitch, items)); ly += closing.h }
        if (model.closing && signs) {
          const boxTop = ly + 0.1 * S, boxH = space - 0.2 * S, boxW = Math.min(leftW, 140)
          const ink = model.directorSignature ? inkItem(model.directorSignature, { x: L + 0.2 * S, y: Y(boxTop + boxH), w: boxW - 0.4 * S, h: boxH }, { stroke: PEN }) : null
          if (ink) items.push(ink)
          else { outline(items, L, boxTop, boxW, boxH); hint(items, L, boxTop, boxH, "Director's signature") }
        }
        ly += space
        if (model.closing) { pushRule(items, L, L + Math.min(leftW, 140), ly, INK, 0.6); ly += 0.12 * S }
        name.lines.forEach((_, i) => name.drawLine(i, ly + i * pitch, items)); ly += name.h
        if (title) { title.lines.forEach((_, i) => title.drawLine(i, ly + i * pitch, items)); ly += title.h }
        if (cc) cc.lines.forEach((_, i) => cc.drawLine(i, ly + i * pitch, items))
        if (hasAck) {
          let ry = top + pad
          ackHead.lines.forEach((_, i) => ackHead.drawLine(i, ry + i * pitch, items)); ry += ackHead.h + 0.2 * S
          intro.lines.forEach((_, i) => intro.drawLine(i, ry + i * pitch, items)); ry += intro.h + g
          // "Signature:" with the box for it to the right; the label stands on the bottom edge of the box
          const boxX = inX + signLabelW, boxW = inW - signLabelW
          pushText(items, inX, ry + signH - pitch, pitch, S, 'regular', ack.signLabel)
          outline(items, boxX, ry, boxW, signH)
          const ink = ack.signature ? inkItem(ack.signature, { x: boxX + 0.3 * S, y: Y(ry + signH - 0.2 * S), w: boxW - 0.6 * S, h: signH - 0.4 * S }, { stroke: PEN }) : null
          if (ink) items.push(ink); else hint(items, boxX, ry, signH, 'Sign here')
          ry += signH + g
          dateLine.lines.forEach((_, i) => dateLine.drawLine(i, ry + i * pitch, items)); ry += dateLine.h + g
          decline.lines.forEach((_, i) => decline.drawLine(i, ry + i * pitch, items)); ry += decline.h
          ry += pad
          pushRule(items, panelX, panelX + panelW, top, BLUE, 0.75)
          pushRule(items, panelX, panelX + panelW, ry, BLUE, 0.75)
          ;[panelX, panelX + panelW].forEach((vx) => pushVertical(items, vx, top, ry, BLUE, 0.75))
        }
      },
    })
    // the keep-with-previous rule: the last lines before the sign-off go to the next page with it, so a signature never stands alone
    if (atoms.length >= 2) atoms[atoms.length - 2].keepNext = true
  }
  if (model.issued) paragraph([{ text: model.issued, italic: true }], { fill: FAINT, before: 0.2 * S, after: 0 })
  return atoms
}

// ---- breaking the atoms into pages --------------------------------------------------------------------------------------------------------
// Atoms joined by keepNext form a group that stays on one page. A group that does not fit on what is left of the page starts the next one; when a table
// goes on to a new page its heading row is drawn again. A group taller than a whole page (never in a real letter) is broken anywhere.
function paginate(atoms) {
  const pages = []
  let placed = [], y = 0, prev = null, number = 0
  const frame = () => (number === 1 ? FRAME.first : FRAME.next)
  const startPage = () => { number = pages.length + 1; placed = []; pages.push(placed); y = frame().top; prev = null }
  const spaceAbove = (a, before) => (before ? Math.max(before.after, a.before) : 0)
  const put = (a) => { const top = y + spaceAbove(a, prev); placed.push({ atom: a, top }); y = top + a.h; prev = a }
  const endOf = (group, fromY, fromPrev) => { let yy = fromY, pv = fromPrev; for (const a of group) { yy += spaceAbove(a, pv) + a.h; pv = a } return yy }
  const repeatHead = (a) => { if (a.head && a !== a.head) put(a.head) }

  startPage()
  let i = 0
  while (i < atoms.length) {
    let j = i
    while (j < atoms.length - 1 && atoms[j].keepNext) j++
    const group = atoms.slice(i, j + 1)
    i = j + 1
    if (endOf(group, y, prev) <= frame().bottom + 1e-6) { group.forEach(put); continue }
    if (placed.length > 0) { startPage(); repeatHead(group[0]) }
    if (endOf(group, y, prev) <= frame().bottom + 1e-6) { group.forEach(put); continue }
    for (const a of group) {
      if (endOf([a], y, prev) > frame().bottom + 1e-6 && placed.length > 0) { startPage(); repeatHead(a) }
      put(a)
    }
  }
  return pages
}

// ---- the result --------------------------------------------------------------------------------------------------------------------------
// The paper laid out with the text `size` points high:
//   { pages: [{ number, items }], pageCount, size, fits }       fits: false when it needs more than maxPages pages (MAX_PAGES unless another limit is given)
export function layoutDocument(model, size, maxPages = MAX_PAGES) {
  const pages = paginate(buildAtoms(model, size))
  const count = pages.length
  return {
    pages: pages.map((placed, i) => {
      const items = furniture(i + 1, count)
      for (const { atom, top } of placed) atom.draw(top, items)
      return { number: i + 1, items }
    }),
    pageCount: count,
    size,
    fits: count <= maxPages,
  }
}

// The paper with the largest type that does not cost a page: it is set at 12 points, and made smaller (down to 10 points, in steps of a quarter) only
// when that saves a page. { pages, pageCount, size, fits, fewest, shrunk }
//   fewest  the fewest pages the paper can take (at the smallest type)        shrunk  the type is smaller than the largest
export function fitDocument(model, { max = BIGGEST, min = SMALLEST, step = 0.25, maxPages = MAX_PAGES } = {}) {
  const smallest = layoutDocument(model, min)
  const fewest = smallest.pageCount
  for (let s = max; s > min + 1e-9; s -= step) {
    const lay = layoutDocument(model, +s.toFixed(2))
    if (lay.pageCount <= fewest) return { ...lay, fits: fewest <= maxPages, fewest, shrunk: lay.size < max, maxPages }
  }
  return { ...smallest, fits: fewest <= maxPages, fewest, shrunk: min < max, maxPages }
}

// the words under the preview and on the form: "2 pages, text 11.5 pt"
export const describeLayout = (layout) => `${layout.pageCount} ${layout.pageCount === 1 ? 'page' : 'pages'}, text ${layout.size} pt`
