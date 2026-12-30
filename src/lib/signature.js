// Update 59: drawn signatures.
//
// A signature is kept as the pen strokes the person drew, not as a picture:
//
//     { v: 1, w: 412, h: 118, strokes: [ [x1, y1, x2, y2, ...], [ ... ] ] }
//
// w and h are the size of the box round the ink; every x is from 0 to w and every y from 0 to h, all whole numbers. One stroke is one touch of the
// pen: it goes from the moment the pen touches down to the moment it lifts, and a stroke of a single point is a dot. Strokes are small (a few hundred
// numbers), are drawn sharp at any size, and need no picture file, so the PDF that is written in the browser and the PDF that is written on the server
// (for the email) are the very same thing. The database has the same rules (signature_ok in supabase/update-59-migration.sql); the tests check the
// two against each other.
//
//   compactSignature(strokes)   the strokes of the pad (decimals, in the pad's own 600 x 200 box) -> the signature above, or the reason it cannot be one
//   validSignature(sig)         is this a signature the database accepts
//   signatureSegments(sig)      the smooth curves to draw, in the signature's own box (one list, used by the pad, the thumbnails, the letter on the screen and the PDF)
//   inkItem(sig, box, ...)      the signature placed in a box on the page, as the item the letter's pages are made of
//   svgPath(path)               a path as the text of an SVG "d" attribute

export const SIGNATURE = Object.freeze({
  version: 1,
  padW: 600, padH: 200,              // the pad's own box: whatever size the pad has on the screen, the pen's positions are kept in this box
  maxW: 1200, maxH: 600,             // the largest box a stored signature may have
  maxStrokes: 40,
  maxNumbersPerStroke: 800,          // two numbers for a point: 400 points in one stroke
  maxNumbers: 2400,                  // 1200 points in all
  minInk: 20,                        // the ink must reach this far across or down (out of 600), or it is a dot or a tick and not a signature
  savedMax: 5,                       // how many signatures one person can keep for later letters
  labelMax: 40,                      // the longest name given to a saved signature
  penPt: 1.1,                        // how thick the pen is on a letter (points)
  maxScale: 0.5,                     // a signature is never made bigger than this many points for each unit of the pad
})

// the colour of the pen (blue-black ink): on the pad, in the small pictures, on the letter on the screen and in the PDF (as the three numbers a PDF wants)
export const PEN_RGB = Object.freeze([0.06, 0.11, 0.42])
export const PEN_COLOR = `rgb(${PEN_RGB.map((n) => Math.round(n * 255)).join(', ')})`

const isWhole = (n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 9999

// ---- the rules (the same as the database's signature_ok) ----------------------------------------------------------------------------------------
export function validSignature(sig) {
  if (!sig || typeof sig !== 'object' || Array.isArray(sig)) return false
  for (const key of Object.keys(sig)) if (!['v', 'w', 'h', 'strokes'].includes(key)) return false
  if (sig.v !== SIGNATURE.version) return false
  if (!isWhole(sig.w) || !isWhole(sig.h)) return false
  if (sig.w < 1 || sig.w > SIGNATURE.maxW || sig.h < 1 || sig.h > SIGNATURE.maxH) return false
  if (!Array.isArray(sig.strokes) || sig.strokes.length < 1 || sig.strokes.length > SIGNATURE.maxStrokes) return false
  let total = 0
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const stroke of sig.strokes) {
    if (!Array.isArray(stroke) || stroke.length < 2 || stroke.length > SIGNATURE.maxNumbersPerStroke || stroke.length % 2 !== 0) return false
    total += stroke.length
    if (total > SIGNATURE.maxNumbers) return false
    for (let i = 0; i < stroke.length; i++) {
      const v = stroke[i]
      if (!isWhole(v)) return false
      if (i % 2 === 0) { if (v > sig.w) return false; minX = Math.min(minX, v); maxX = Math.max(maxX, v) }
      else { if (v > sig.h) return false; minY = Math.min(minY, v); maxY = Math.max(maxY, v) }
    }
  }
  return Math.max(maxX - minX, maxY - minY) >= SIGNATURE.minInk
}

// ---- from the pen to a signature ----------------------------------------------------------------------------------------------------------------
// Ramer-Douglas-Peucker: keeps the points that matter for the shape and drops the ones that lie (nearly) on a straight line between their neighbours.
// (Written with a list of work to do instead of calling itself: a long stroke must not run out of room.)
export function simplifyStroke(points, epsilon) {
  const n = points.length
  if (n <= 2) return points.slice()
  const keep = new Array(n).fill(false)
  keep[0] = keep[n - 1] = true
  const work = [[0, n - 1]]
  while (work.length) {
    const [a, b] = work.pop()
    if (b <= a + 1) continue
    const [ax, ay] = points[a], [bx, by] = points[b]
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    let far = -1, farDist = epsilon
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i]
      let dist
      if (len2 === 0) dist = Math.hypot(px - ax, py - ay)
      else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2))
        dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
      }
      if (dist > farDist) { farDist = dist; far = i }
    }
    if (far !== -1) { keep[far] = true; work.push([a, far], [far, b]) }
  }
  return points.filter((_, i) => keep[i])
}

const TOO_SMALL = 'That is too small to be a signature. Please draw it bigger.'

// strokes: a list of strokes, each a list of [x, y] in the pad's own box (decimals are fine).
// -> { ok: true, signature } or { ok: false, problem } (the problem is a sentence for the person drawing)
export function compactSignature(strokes) {
  const drawn = (strokes || []).map((s) => (s || []).filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))).filter((s) => s.length > 0)
  if (drawn.length === 0) return { ok: false, problem: 'Draw your signature in the box first.' }
  const clampX = (x) => Math.max(0, Math.min(SIGNATURE.padW, x)), clampY = (y) => Math.max(0, Math.min(SIGNATURE.padH, y))
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const s of drawn) for (const [x, y] of s) { minX = Math.min(minX, clampX(x)); maxX = Math.max(maxX, clampX(x)); minY = Math.min(minY, clampY(y)); maxY = Math.max(maxY, clampY(y)) }
  if (Math.max(maxX - minX, maxY - minY) < SIGNATURE.minInk) return { ok: false, problem: TOO_SMALL }
  if (drawn.length > SIGNATURE.maxStrokes) return { ok: false, problem: 'That has too many separate lines. Clear it and draw your signature again with fewer lifts of the pen.' }
  const w = Math.max(1, Math.round(maxX - minX)), h = Math.max(1, Math.round(maxY - minY))
  const moved = drawn.map((s) => s.map(([x, y]) => [clampX(x) - minX, clampY(y) - minY]))
  // the more detailed the drawing, the more it is simplified, until it is within the limits
  for (let epsilon = 0.8, tries = 0; tries < 10; tries++, epsilon *= 1.6) {
    const out = moved.map((s) => {
      const kept = simplifyStroke(s, epsilon).map(([x, y]) => [Math.max(0, Math.min(w, Math.round(x))), Math.max(0, Math.min(h, Math.round(y)))])
      const flat = []
      let last = null
      for (const [x, y] of kept) { if (last && last[0] === x && last[1] === y) continue; flat.push(x, y); last = [x, y] }
      return flat
    })
    const total = out.reduce((n, s) => n + s.length, 0)
    if (total <= SIGNATURE.maxNumbers && out.every((s) => s.length <= SIGNATURE.maxNumbersPerStroke)) {
      const signature = { v: SIGNATURE.version, w, h, strokes: out }
      if (!validSignature(signature)) return { ok: false, problem: TOO_SMALL }
      return { ok: true, signature }
    }
  }
  return { ok: false, problem: 'That is too detailed. Please clear it and draw your signature again, a little more simply.' }
}

// the name given to a saved signature: one line, no more than labelMax letters (the database tidies it the same way)
export const tidyLabel = (text) => String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, SIGNATURE.labelMax).trim()

// ---- from a signature to curves ------------------------------------------------------------------------------------------------------------------
// One touch of the pen -> a dot, or a path of commands: ['M', x, y] to begin, then ['Q', cx, cy, x, y] (a curve that bends towards the point (cx, cy))
// through the middle of each pair of points, and ['L', x, y] to finish at the last point. Drawing through the middles of the points (instead of
// joining the points with straight lines) is what makes handwriting look smooth.
export function smoothPath(points) {
  if (points.length === 0) return null
  if (points.length === 1) return { dot: [points[0][0], points[0][1]] }
  const cmds = [['M', points[0][0], points[0][1]]]
  if (points.length === 2) { cmds.push(['L', points[1][0], points[1][1]]); return { cmds } }
  for (let i = 1; i < points.length - 1; i++) {
    const [cx, cy] = points[i], [nx, ny] = points[i + 1]
    cmds.push(['Q', cx, cy, (cx + nx) / 2, (cy + ny) / 2])
  }
  const last = points[points.length - 1]
  cmds.push(['L', last[0], last[1]])
  return { cmds }
}

const pointsOf = (flat) => { const out = []; for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i], flat[i + 1]]); return out }

// the strokes of a signature as paths, in the signature's own box
export function signatureSegments(sig) {
  if (!sig || !Array.isArray(sig.strokes)) return []
  return sig.strokes.map((flat) => smoothPath(pointsOf(flat))).filter(Boolean)
}

// the text of the "d" attribute of an SVG path; a dot is a path of no length, which the round pen draws as a dot
const r2 = (n) => +Number(n).toFixed(2)
export function svgPath(path) {
  if (path.dot) return `M${r2(path.dot[0])} ${r2(path.dot[1])}l0.01 0`
  return path.cmds.map(([c, ...n]) => c + n.map(r2).join(' ')).join('')
}

// ---- a signature on the page --------------------------------------------------------------------------------------------------------------------
// box: { x, y, w, h } in page units (the origin at the bottom left, y going up), the room the signature may use. The signature is made as large as
// fits (never more than maxScale points for each unit) and put in the middle of the box. -> the item a page is made of, or null when there is no signature.
export function inkItem(sig, box, { stroke, width = SIGNATURE.penPt } = {}) {
  if (!validSignature(sig)) return null
  const s = Math.min(box.w / sig.w, box.h / sig.h, SIGNATURE.maxScale)
  const left = box.x + (box.w - sig.w * s) / 2
  const top = box.y + box.h - (box.h - sig.h * s) / 2
  const to = (x, y) => [r2(left + x * s), r2(top - y * s)]
  const paths = signatureSegments(sig).map((p) => {
    if (p.dot) return { dot: to(p.dot[0], p.dot[1]) }
    return { cmds: p.cmds.map(([c, ...n]) => { const out = [c]; for (let i = 0; i < n.length; i += 2) out.push(...to(n[i], n[i + 1])); return out }) }
  })
  return { kind: 'ink', paths, width, stroke }
}
