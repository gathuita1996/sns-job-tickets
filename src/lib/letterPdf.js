// Writes a letter (a warning letter or any other communication) as a real PDF file: A4 pages, as many as the letter needs, selectable text, the
// standard Helvetica fonts (so it opens the same on a phone, in WhatsApp, in a browser or in Word), and the letterhead's pictures (the logo, the globe
// and the faint logo behind the text). No library: the file is small and simple enough to write directly, which keeps the app light and the result
// exactly what the layout (letterLayout.js) says.
// It is the same kind of writer as the receipt's (receiptPdf.js), for A4 pages, with the italic face too.
import { LETTER_GLOBE_PNG, LETTER_LOGO_PNG, LETTER_WATERMARK_PNG } from './letterImages.js'
import { PAGE } from './letterhead.js'
import { readPng } from './receiptPdf.js'
import { winAnsiBytes } from './receiptLayout.js'

const latin1 = (s) => { const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff; return out }
const num = (v) => { const r = Math.round(Number(v) * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r) }
const rgb = (c) => c.map(num).join(' ')

function concat(chunks) {
  let n = 0
  for (const c of chunks) n += c.length
  const out = new Uint8Array(n)
  let p = 0
  for (const c of chunks) { out.set(c, p); p += c.length }
  return out
}

// bytes of a text, written as a PDF string: (...) with the awkward characters escaped
function pdfText(text) {
  let s = ''
  for (const b of winAnsiBytes(text)) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += '\\' + String.fromCharCode(b)
    else if (b < 32 || b > 126) s += '\\' + b.toString(8).padStart(3, '0')
    else s += String.fromCharCode(b)
  }
  return `(${s})`
}

// document-information strings can hold any letter: plain when ASCII, otherwise UTF-16
function infoString(text) {
  const s = String(text == null ? '' : text)
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/([\\()])/g, '\\$1')})`
  let hex = 'FEFF'
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
  return `<${hex}>`
}

// D:20261121175000+03'00'  (Kenya time)
function pdfDate(date) {
  const t = new Date(new Date(date).getTime() + 3 * 3600 * 1000)
  const p = (n, l = 2) => String(n).padStart(l, '0')
  return `D:${p(t.getUTCFullYear(), 4)}${p(t.getUTCMonth() + 1)}${p(t.getUTCDate())}${p(t.getUTCHours())}${p(t.getUTCMinutes())}${p(t.getUTCSeconds())}+03'00'`
}

const FONT = { regular: 'F1', bold: 'F2', italic: 'F3' }
const PICTURE = { logo: 'Im1', watermark: 'Im2', globe: 'Im3' }

// A signature (Update 59): the pen's curves, drawn with a round pen. Each curve that bends towards a point (a quadratic curve) is written as the cubic curve
// the PDF knows, which passes through the same points. q ... Q keeps the round pen from reaching the rules and lines drawn after it.
function inkStream(it) {
  let s = `q\n${rgb(it.stroke)} RG\n${num(it.width)} w\n1 J 1 j\n`
  for (const path of it.paths) {
    if (path.dot) { const [x, y] = path.dot; s += `${num(x)} ${num(y)} m ${num(x + 0.01)} ${num(y)} l S\n`; continue }
    let cx = 0, cy = 0
    for (const [c, ...n] of path.cmds) {
      if (c === 'M') { s += `${num(n[0])} ${num(n[1])} m\n`; [cx, cy] = n }
      else if (c === 'L') { s += `${num(n[0])} ${num(n[1])} l\n`; [cx, cy] = n }
      else if (c === 'Q') {
        const [qx, qy, x, y] = n
        s += `${num(cx + (2 / 3) * (qx - cx))} ${num(cy + (2 / 3) * (qy - cy))} ${num(x + (2 / 3) * (qx - x))} ${num(y + (2 / 3) * (qy - y))} ${num(x)} ${num(y)} c\n`
        cx = x; cy = y
      }
    }
    s += 'S\n'
  }
  return `${s}Q\n`
}

function contentStream(items) {
  let s = ''
  for (const it of items) {
    if (it.kind === 'rect') s += `${rgb(it.fill)} rg\n${num(it.x)} ${num(it.y)} ${num(it.w)} ${num(it.h)} re f\n`
    else if (it.kind === 'line') s += `${rgb(it.stroke)} RG\n${num(it.width)} w\n${num(it.x1)} ${num(it.y1)} m ${num(it.x2)} ${num(it.y2)} l S\n`
    else if (it.kind === 'image') s += `q ${num(it.w)} 0 0 ${num(it.h)} ${num(it.x)} ${num(it.y)} cm /${PICTURE[it.id] || 'Im2'} Do Q\n`
    else if (it.kind === 'ink') s += inkStream(it)
    else if (it.kind === 'text') s += `${rgb(it.fill)} rg\nBT /${FONT[it.font] || 'F1'} ${num(it.size)} Tf ${num(it.x)} ${num(it.y)} Td ${pdfText(it.text)} Tj ET\n`
  }
  return s
}

// pages: the pages from layoutDocument / fitDocument ([{ items }]).  Returns the PDF file as bytes.
export function buildLetterPdf(pages, { title = 'Letter', author = 'Swahili Net Solution', subject = '', createdAt = new Date() } = {}) {
  const logo = readPng(LETTER_LOGO_PNG), mark = readPng(LETTER_WATERMARK_PNG), globe = readPng(LETTER_GLOBE_PNG)

  const dict = (s) => latin1(s)
  const stream = (head, data) => concat([latin1(`<< ${head} /Length ${data.length} >>\nstream\n`), data, latin1('\nendstream')])
  const image = (img) => stream(`/Type /XObject /Subtype /Image /Width ${img.w} /Height ${img.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /DecodeParms << /Predictor 15 /Colors 3 /BitsPerComponent 8 /Columns ${img.w} >>`, img.data)

  // object numbers: 1 catalog, 2 pages, 3-5 fonts, 6-8 pictures, 9 document information, 10 the fonts and pictures a page may use,
  // then a page and its content for each page of the letter (11 and 12, 13 and 14, ...)
  const pageObject = (k) => 11 + 2 * k
  const objects = [
    dict('<< /Type /Catalog /Pages 2 0 R >>'),
    dict(`<< /Type /Pages /Kids [${pages.map((_, k) => `${pageObject(k)} 0 R`).join(' ')}] /Count ${pages.length} >>`),
    dict('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    dict('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'),
    dict('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>'),
    image(logo),
    image(mark),
    image(globe),
    dict(`<< /Title ${infoString(title)} /Author ${infoString(author)} /Subject ${infoString(subject)} /Creator ${infoString('SNS Job Cards')} /Producer ${infoString('SNS Job Cards')} /CreationDate (${pdfDate(createdAt)}) /ModDate (${pdfDate(createdAt)}) >>`),
    dict('<< /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Im1 6 0 R /Im2 7 0 R /Im3 8 0 R >> >>'),
  ]
  pages.forEach((page, k) => {
    objects.push(dict(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Resources 10 0 R /Contents ${pageObject(k) + 1} 0 R >>`))
    objects.push(stream('', latin1(contentStream(page.items))))
  })

  const chunks = [latin1('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')]
  let offset = chunks[0].length
  const offsets = []
  objects.forEach((body, i) => {
    offsets.push(offset)
    const head = latin1(`${i + 1} 0 obj\n`), tail = latin1('\nendobj\n')
    chunks.push(head, body, tail)
    offset += head.length + body.length + tail.length
  })
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 9 0 R >>\nstartxref\n${offset}\n%%EOF\n`
  chunks.push(latin1(xref))
  return concat(chunks)
}
