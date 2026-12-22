// The company letterhead (Update 56), drawn as a plain list of shapes, words and pictures in PDF page units: an A4 page (595.28 x 841.89), the
// origin at the bottom-left, y going up. It copies "Swahili Net Solution Letterhead Final.docx", measured from that file:
//
//   first page   the logo at the left, a thin vertical rule, the contact details at the right (Location, Email, Contact, Website), a blue rule
//                with a short orange accent under it, and at the bottom a blue rule with an orange accent at the right and the tagline with the globe
//   next pages   a smaller header (the globe, "SWAHILI NET SOLUTION" and "Page 2 of 3"), the same rules, and a footer with the tagline and the
//                contact line
//   every page   the faint logo behind the words, in the middle of the page
//
// Everything is measured here from the TOP of the page (as Word does) and turned into PDF coordinates when a shape is made. letterLayout.js flows
// the words of a letter between the header and the footer of each page; the same shapes are written into the PDF (letterPdf.js) and drawn on
// screen (LetterPreview.jsx), so the preview and the file are the same page.
import { COMPANY } from './codeOfConduct.js'
import { width } from './letterText.js'

export const PAGE = { w: 595.28, h: 841.89 }                     // A4
export const MARGIN = { left: 56.7, right: 56.7 }                // the letterhead's 2 cm side margins
export const CONTENT_W = +(PAGE.w - MARGIN.left - MARGIN.right).toFixed(2)
export const RIGHT = +(PAGE.w - MARGIN.right).toFixed(2)         // where the right edge of the words and the rules is

// where the words of a letter may go: below the header and above the footer of the page
export const FRAME = {
  first: { top: 168, bottom: 758 },
  next: { top: 66, bottom: 748 },
}

export const COLORS = {
  blue: [0, 0.4588, 0.8],                                        // 0075CC
  orange: [0.9216, 0.5216, 0],                                   // EB8500
  ink: [0.1216, 0.1647, 0.2157],                                 // 1F2A37: the words of the letter
  grey: [0.3725, 0.4196, 0.4784],                                // 5F6B7A: small print
  divider: [0.7882, 0.8275, 0.8627],                             // C9D3DC: the thin vertical rule
}

// the pictures: the logo is 782 x 318, the globe 132 x 152 (what letterImages.js holds)
export const LOGO = { x: 56.7, top: 33.55, w: 189, h: 76.84 }
export const WATERMARK = { x: 85.05, top: 334.3, w: 425.25, h: 173.25 }
export const GLOBE = { w: 22.5, h: 25.5 }                        // the one beside the tagline
export const GLOBE_SMALL = { x: 56.7, top: 22.65, w: 17.25, h: 19.5 }

const Y = (top) => +(PAGE.h - top).toFixed(2)
const r2 = (n) => +Number(n).toFixed(2)

function text(items, x, baseline, size, font, str, fill) {
  items.push({ kind: 'text', x: r2(x), y: Y(baseline), text: str, font, size, fill, w: r2(width(font, size, str)) })
}
function rule(items, x1, x2, top, stroke, lineWidth) {
  items.push({ kind: 'line', x1: r2(x1), y1: Y(top), x2: r2(x2), y2: Y(top), stroke, width: lineWidth })
}
function picture(items, id, x, top, w, h) {
  items.push({ kind: 'image', id, x: r2(x), y: Y(top + h), w, h })
}

// the blue rule with the short orange accent under it (the same under the header as above the footer, the accent on the other side)
function rules(items, top, accent) {
  rule(items, MARGIN.left, RIGHT, top, COLORS.blue, 1)
  rule(items, accent.from, accent.to, top + 2.05, COLORS.orange, 3)
}

// the tagline with the globe, centred, its top at `top`
function tagline(items, top) {
  const a = `${COMPANY.tagline.blue} `, b = COMPANY.tagline.orange
  const size = 10.5, gw = width('bold', size, a + b), gap = 8.5      // Helvetica is wider than the template's Calibri, so a little smaller keeps the same look
  const x = PAGE.w / 2 - (GLOBE.w + gap + gw) / 2
  picture(items, 'globe', x, top - 8.1, GLOBE.w, GLOBE.h)
  text(items, x + GLOBE.w + gap, top + 10.1, size, 'bold', a, COLORS.blue)
  text(items, x + GLOBE.w + gap + width('bold', size, a), top + 10.1, size, 'bold', b, COLORS.orange)
}

// The shapes of one page, in the order they are drawn: the faint logo first (so the words are above it), then the header and the footer.
//   number: the page number (1 is the first page)     count: how many pages there are
export function furniture(number, count) {
  const items = []
  picture(items, 'watermark', WATERMARK.x, WATERMARK.top, WATERMARK.w, WATERMARK.h)

  if (number === 1) {
    // ---- the header of the first page: the logo, the thin rule, the contact details ----------------------------------------------------
    picture(items, 'logo', LOGO.x, LOGO.top, LOGO.w, LOGO.h)
    items.push({ kind: 'line', x1: 306.7, y1: Y(28.4), x2: 306.7, y2: Y(131.9), stroke: COLORS.divider, width: 0.75 })
    const rows = [['Location:', COMPANY.location, false], ['Email:', COMPANY.email, true], ['Contact:', COMPANY.phones[0], false], ['', COMPANY.phones[1], false], ['Website:', COMPANY.website, false]]
    const size = 10
    rows.forEach(([label, value, link], i) => {
      const base = 40.2 + i * 17.45
      if (label) text(items, 325.8, base, size, 'bold', label, COLORS.ink)
      text(items, RIGHT - width('regular', size, value), base, size, 'regular', value, link ? COLORS.blue : COLORS.ink)
      if (link) rule(items, RIGHT - width('regular', size, value), RIGHT, base + 1.6, COLORS.blue, 0.5)
    })
    rules(items, 144.35, { from: MARGIN.left, to: 151.65 })
    // ---- the footer of the first page ---------------------------------------------------------------------------------------------------
    rules(items, 774.55, { from: 443.6, to: RIGHT })
    tagline(items, 804.6)
  } else {
    // ---- the header of the next pages: the globe, the name, "Page 2 of 3" ----------------------------------------------------------------------
    picture(items, 'globe', GLOBE_SMALL.x, GLOBE_SMALL.top, GLOBE_SMALL.w, GLOBE_SMALL.h)
    const a = 'SWAHILI NET ', b = 'SOLUTION'
    text(items, 87.8, 38.3, 12, 'bold', a, COLORS.blue)
    text(items, 87.8 + width('bold', 12, a), 38.3, 12, 'bold', b, COLORS.orange)
    const pageText = `Page ${number} of ${count}`
    text(items, RIGHT - width('regular', 9, pageText), 36.4, 9, 'regular', pageText, COLORS.grey)
    rules(items, 48.65, { from: MARGIN.left, to: 151.65 })
    // ---- the footer of the next pages: the tagline and the contact line -------------------------------------------------------------------
    rules(items, 761.85, { from: 443.6, to: RIGHT })
    tagline(items, 791.9)
    const line = COMPANY.footerLine
    text(items, PAGE.w / 2 - width('regular', 8, line) / 2, 820.2, 8, 'regular', line, COLORS.grey)
  }
  return items
}
