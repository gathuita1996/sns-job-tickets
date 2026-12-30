// Update 59: signing the warning letter. Plain logic, plain files and the screens drawn to text (no browser, no database, no network):
//   1. a signature is a handful of pen strokes: how a drawing becomes one, and the rules a stored one must meet (the same rules as the database's
//      signature_ok: the numbers are read out of the SQL and compared)
//   2. what is done with the signature a person chose (kept for later or not), and the saved signatures' own calls to the database
//   3. where a letter stands for signing, in words (Director's view, member's view)
//   4. the letter on the page: the Director's signature above his name, the member's box (the day received filled in, the signature, "Date acknowledged"),
//      the placeholders while nothing is signed, still two pages at the normal size, the PDF and the preview drawing the same strokes
//   5. the screens drawn on the server: the pad, the saved signatures, the boxes under a letter, the rows of the lists
//   6. the SQL and how the app is wired (who may sign, what is sent, what is not changed)
// The same rules are also run against a real PostgreSQL by the maintainer's database tests (JS and SQL must agree on every case), and the screens are
// driven in a real browser by the maintainer's UI tests; those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import {
  SIGNATURE, compactSignature, inkItem, PEN_COLOR, PEN_RGB, signatureSegments, simplifyStroke, smoothPath, svgPath, tidyLabel, validSignature,
} from '../src/lib/signature.js'
import { NO_CHOICE, hasSignature, keepChoice, wantsKeeping } from '../src/lib/signatureChoice.js'
import { SAVED_SIGNATURES_NEED_UPDATE, deleteSavedSignature, fetchSavedSignatures, roomForSignatures, saveSignature, signatureErrorMessage } from '../src/lib/signaturesApi.js'
import { mapSavedSignature, mapWarningLetter, warningLetterToDbFields } from '../src/lib/mappers.js'
import { LETTER_NEEDS_UPDATE, LIMITS, NATURES, SIGNING_NEEDS_UPDATE, awaitingSignature, composeLetter, letterErrorMessage, signingStatus, validateLetter } from '../src/lib/warningLetter.js'
import { signingNotes } from '../src/lib/letterSigningText.js'
import { WARNING_LETTER_MAX_PAGES, layoutDocument } from '../src/lib/letterLayout.js'
import { FRAME, MARGIN, PAGE, furniture } from '../src/lib/letterhead.js'
import { buildCommunicationFile, buildLetterFile, prepareCommunication, prepareLetter } from '../src/lib/letterFile.js'
import { composeCommunication } from '../src/lib/communications.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
const NBSP = '\u00a0'

// ---- some signatures ----------------------------------------------------------------------------------------------------------------------------
// a loop and a flourish drawn in the pad's own box (600 x 200), as a pointer would give them: [[x, y], ...] for each stroke
const loops = (turns = 3, cx = 300, cy = 90, r = 60) => Array.from({ length: turns * 40 }, (_, i) => { const a = (i / 40) * 2 * Math.PI; return [cx + r * 1.6 * Math.cos(a) + i * 1.5, cy + r * Math.sin(a)] })
const flourish = Array.from({ length: 50 }, (_, i) => [60 + i * 10, 150 - 30 * Math.sin(i / 5)])
const SCRIBBLE = [loops(), flourish]
const sig = (strokes = SCRIBBLE) => { const r = compactSignature(strokes); assert.ok(r.ok, JSON.stringify(r)); return r.signature }
const SIG = sig()
const SIG2 = sig([loops(2, 250, 100, 50)])
const MINIMAL = { v: 1, w: 20, h: 1, strokes: [[0, 0, 20, 1]] }

// ---- a letter ------------------------------------------------------------------------------------------------------------------------------------
const TODAY = '2026-12-21'
const CONTENT = {
  delivery: 'hand_email', job_title: 'Network Technician', first_name: 'Timothy', issue: 'POOR ATTENDANCE / LATENESS',
  d_dates: '3, 4 and 7 December 2026', d_place: 'Ukunda office', d_witnesses: 'Attendance register', d_raised: '8 December 2026', d_explanation: 'You said the matatu was late.', d_previous: 'None',
  r_date: '2026-12-09', r_where: 'the Ukunda office at 10:00 am', r_finding: 'inadequate', r_days: 7,
  e1: 'Arrive by 8:00 am every working day', e2: 'Call your supervisor before 7:30 am if you will be late', e3: 'Send the daily job report',
  review_date: '2027-01-20', review_by: 'Grace Wanjiru', support: ['coaching', 'checkins'], sign_name: 'Florian Musau', sign_title: 'Managing Director, Swahili Net Solution',
  a_basis: 'verbal', a_verbal_date: '2026-12-10', b_first_date: '2026-10-01', c_earlier_dates: '1 October 2026 and 5 November 2026',
  att_dates: '3 December (arrived 9:40 am) and 7 December 2026 (absent)', att_not: ['notify', 'reason'],
  perf_dates: '12 and 13 December 2026', perf_what: 'you did not complete the router installation in Diani', perf_impact: 'a customer was without internet for two days',
  mis_date: '2026-12-05', mis_act: 'collected KSh 3,500 from a customer and kept it for three days', mis_policy: 'the Company cash-handling policy', mis_reason: 'it concerns the security of company money',
  ins_date: '2026-12-05', ins_how: 'failed', ins_supervisor: 'Grace Wanjiru', ins_instruction: 'to attend the Friday team meeting',
}
const letterOf = (level = 1, nature = 'attendance', over = {}) => {
  const base = { level, nature, months: level === 1 ? 6 : 12, letterDate: TODAY, refYear: 2026, refNo: 7, memberName: 'Timothy Mwakazi', memberDepartment: 'technical', memberNumber: 'SNS-0003', content: CONTENT }
  const v = validateLetter(base, TODAY)
  assert.ok(v.ok, JSON.stringify(v.errors))
  return { ...base, content: v.content, id: 5, memberId: 'u-tim', ...over }
}
const text = (runs) => runs.map((r) => r.text).join('')
const itemsOf = (layout) => layout.pages.flatMap((p) => p.items)
const textsOf = (layout) => itemsOf(layout).filter((i) => i.kind === 'text')
const inksOf = (layout) => itemsOf(layout).filter((i) => i.kind === 'ink')
const pdfOf = (letter) => Buffer.from(buildLetterFile(letter).bytes).toString('latin1')
const INK_OPS = /0\.06 0\.11 0\.42 RG/g
const countInk = (pdf) => (pdf.match(INK_OPS) || []).length

// the screens, drawn on the server (used from section 4 on): the components are bundled once, here, and drawn to text
let screens = null
async function loadScreens() {
  if (screens) return screens
  const esbuild = await import('esbuild')
  const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '')
  const entry = `
    import React from 'react'
    import { renderToStaticMarkup } from 'react-dom/server'
    import SignaturePad, { SignatureThumb } from '${root}/src/components/SignaturePad.jsx'
    import SignatureField from '${root}/src/components/SignatureField.jsx'
    import { SavedSignaturesContext } from '${root}/src/components/SignaturesContext.jsx'
    import { SigningNotes } from '${root}/src/components/LetterSigning.jsx'
    import LetterPreview from '${root}/src/components/LetterPreview.jsx'
    const h = React.createElement
    export const pad = (props) => renderToStaticMarkup(h(SignaturePad, props))
    export const thumb = (props) => renderToStaticMarkup(h(SignatureThumb, props))
    export const notes = (props) => renderToStaticMarkup(h(SigningNotes, props))
    export const preview = (props) => renderToStaticMarkup(h(LetterPreview, props))
    export const field = (saved, props = {}, ctx = {}) => renderToStaticMarkup(h(SavedSignaturesContext.Provider, { value: { saved, loaded: true, ok: true, message: '', reload: async () => ({ ok: true }), save: async () => ({ ok: true }), remove: async () => ({ ok: true }), ...ctx } }, h(SignatureField, props)))
  `
  const built = await esbuild.build({
    stdin: { contents: entry, resolveDir: root, loader: 'jsx' }, bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic', loader: { '.jsx': 'jsx' },
    external: ['react', 'react-dom', 'react-dom/server', 'react/jsx-runtime', 'lucide-react'], absWorkingDir: root, logLevel: 'silent',
  })
  // the bundle is written inside node_modules (the usual place for what a tool makes), so that react is found where the project keeps it
  const dir = join(root, 'node_modules', '.cache', 'sns-screens')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `screens-${process.pid}.mjs`)
  writeFileSync(file, built.outputFiles[0].text)
  try { screens = await import(pathToFileURL(file).href) } finally { rmSync(file, { force: true }) }
  return screens
}

// ======================================================================================================================
// 1. a signature
// ======================================================================================================================
await ok('a drawing becomes a signature: whole numbers, cropped to the ink, inside the limits, and valid', () => {
  const s = sig()
  assert.equal(s.v, 1)
  assert.ok(Number.isInteger(s.w) && Number.isInteger(s.h) && s.w >= 1 && s.h >= 1 && s.w <= SIGNATURE.maxW && s.h <= SIGNATURE.maxH)
  assert.equal(s.strokes.length, 2, 'one stroke for each touch of the pen')
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1, total = 0
  for (const st of s.strokes) {
    assert.ok(st.length >= 2 && st.length % 2 === 0)
    total += st.length
    for (let i = 0; i < st.length; i++) {
      assert.ok(Number.isInteger(st[i]) && st[i] >= 0, `whole number: ${st[i]}`)
      if (i % 2 === 0) { assert.ok(st[i] <= s.w); minX = Math.min(minX, st[i]); maxX = Math.max(maxX, st[i]) } else { assert.ok(st[i] <= s.h); minY = Math.min(minY, st[i]); maxY = Math.max(maxY, st[i]) }
    }
  }
  assert.equal(minX, 0, 'cropped to the ink on the left'); assert.equal(minY, 0, 'and at the top')
  assert.equal(maxX, s.w, 'and the box is exactly as wide as the ink'); assert.equal(maxY, s.h, 'and as high')
  assert.ok(total <= SIGNATURE.maxNumbers)
  assert.ok(validSignature(s))
  assert.deepEqual(Object.keys(s).sort(), ['h', 'strokes', 'v', 'w'])
})

await ok('where it is drawn on the pad does not matter: the same drawing, moved, is the same signature', () => {
  const moved = SCRIBBLE.map((st) => st.map(([x, y]) => [x + 0, y + 0]))
  assert.deepEqual(sig(moved), SIG)
  const shifted = [loops(3, 300, 90, 60).map(([x, y]) => [x - 40, y + 20]), flourish.map(([x, y]) => [x - 40, y + 20])].map((st) => st.map(([x, y]) => [x, Math.min(y, 199)]))
  const a = compactSignature(shifted)
  assert.ok(a.ok)
  assert.ok(Math.abs(a.signature.w - SIG.w) <= 1)
})

await ok('what cannot be a signature is said in words, and nothing is made of it', () => {
  const none = compactSignature([])
  assert.deepEqual(none, { ok: false, problem: 'Draw your signature in the box first.' })
  assert.deepEqual(compactSignature(null), none)
  assert.equal(compactSignature([[]]).ok, false)
  const dot = compactSignature([[[300, 100]]])
  assert.equal(dot.ok, false); assert.match(dot.problem, /too small/)
  const tick = compactSignature([[[300, 100], [310, 108], [318, 101]]])
  assert.equal(tick.ok, false); assert.match(tick.problem, /too small/)
  const many = compactSignature(Array.from({ length: SIGNATURE.maxStrokes + 1 }, (_, i) => [[10 + i * 12, 20], [10 + i * 12, 150]]))
  assert.equal(many.ok, false); assert.match(many.problem, /too many/)
  for (const bad of [[[NaN, 1], [2, 3]], [['a', 'b']], [[[Infinity, 5], [3, 3]]]]) assert.equal(compactSignature(bad).ok, false)
})

await ok('a pen that runs off the pad is held at its edge: the signature is still one the rules accept, never wider than the pad', () => {
  const far = compactSignature([[[-500, 100], [100, 100], [5000, 150]], [[300, -900], [310, 4000]]])
  assert.ok(far.ok, JSON.stringify(far).slice(0, 160))
  assert.ok(far.signature.w <= SIGNATURE.padW && far.signature.h <= SIGNATURE.padH, `${far.signature.w} x ${far.signature.h}`)
  assert.ok(validSignature(far.signature))
})

await ok('a very detailed drawing is simplified until it fits; the answer is always a valid signature or a sentence, never something in between', () => {
  const rng = (() => { let x = 12345; return () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff } })()
  const wild = Array.from({ length: 30 }, () => Array.from({ length: 900 }, () => [rng() * 600, rng() * 200]))
  const r = compactSignature(wild)
  if (r.ok) { assert.ok(validSignature(r.signature)); assert.ok(r.signature.strokes.reduce((t, s) => t + s.length, 0) <= SIGNATURE.maxNumbers) } else assert.ok(typeof r.problem === 'string' && r.problem.length > 10)
  // an ordinary long, slow signature of 3000 points is fine
  const slow = [Array.from({ length: 3000 }, (_, i) => [10 + i * 0.19, 100 + 40 * Math.sin(i / 60)])]
  const s = compactSignature(slow)
  assert.ok(s.ok && validSignature(s.signature), JSON.stringify(s).slice(0, 120))
})

await ok('the rules a stored signature must meet: each limit is accepted at the limit and refused one past it', () => {
  assert.ok(validSignature(MINIMAL), 'the smallest that counts: 20 across')
  assert.equal(validSignature({ ...MINIMAL, w: 19, strokes: [[0, 0, 19, 1]] }), false, 'ink 19 across is a dot')
  const widest = { v: 1, w: 1200, h: 600, strokes: [[0, 0, 1200, 600]] }
  assert.ok(validSignature(widest))
  assert.equal(validSignature({ ...widest, w: 1201, strokes: [[0, 0, 1201, 600]] }), false)
  assert.equal(validSignature({ ...widest, h: 601, strokes: [[0, 0, 1200, 601]] }), false)
  const strokes = (count) => Array.from({ length: count }, () => [0, 0, 30, 30])
  assert.ok(validSignature({ v: 1, w: 30, h: 30, strokes: strokes(40) }))
  assert.equal(validSignature({ v: 1, w: 30, h: 30, strokes: strokes(41) }), false)
  assert.equal(validSignature({ v: 1, w: 30, h: 30, strokes: [] }), false)
  const longStroke = (pairs) => Array.from({ length: pairs * 2 }, (_, i) => (i % 2 === 0 ? i % 30 : 30 - (i % 30)))
  assert.ok(validSignature({ v: 1, w: 30, h: 30, strokes: [longStroke(400)] }), '800 numbers in one stroke')
  assert.equal(validSignature({ v: 1, w: 30, h: 30, strokes: [longStroke(401)] }), false)
  assert.ok(validSignature({ v: 1, w: 30, h: 30, strokes: [longStroke(400), longStroke(400), longStroke(400)] }), '2400 numbers in all')
  assert.equal(validSignature({ v: 1, w: 30, h: 30, strokes: [longStroke(400), longStroke(400), longStroke(400), [0, 0, 30, 30]] }), false, 'one point more')
  assert.equal(validSignature({ v: 1, w: 0, h: 30, strokes: [[0, 0, 0, 30]] }), false, 'a box with no width')
  assert.equal(validSignature({ v: 1, w: 30, h: 0, strokes: [[0, 0, 30, 0]] }), false, 'a box with no height')
  for (const bad of [null, undefined, 'x', 7, [], { ...MINIMAL, v: 2 }, { ...MINIMAL, extra: 1 }, { ...MINIMAL, w: 20.5 }, { ...MINIMAL, w: '20' }, { ...MINIMAL, w: -1 },
    { ...MINIMAL, strokes: [[0, 0, 20]] }, { ...MINIMAL, strokes: [[0, 0, 20, 1.5]] }, { ...MINIMAL, strokes: [[0, 0, 21, 1]] }, { ...MINIMAL, strokes: [[0, 0, 20, 2]] },
    { ...MINIMAL, strokes: [[0, 0, '20', 1]] }, { ...MINIMAL, strokes: [[-1, 0, 20, 1]] }, { ...MINIMAL, strokes: [{}] }, { v: 1, w: 20, h: 1 }]) {
    assert.equal(validSignature(bad), false, JSON.stringify(bad))
  }
})

await ok('the SQL has the same rules as the app: the numbers are read out of signature_ok and the saved-signature trigger and compared', () => {
  const sql = noComments(read('supabase/update-59-migration.sql'))
  const num = (re, what) => { const m = sql.match(re); assert.ok(m, `not found in the SQL: ${what}`); return m.slice(1).map(Number) }
  assert.deepEqual(num(/w < 1 or w > (\d+) or h < 1 or h > (\d+)/, 'w and h'), [SIGNATURE.maxW, SIGNATURE.maxH])
  assert.deepEqual(num(/strokes < 1 or strokes > (\d+)/, 'strokes'), [SIGNATURE.maxStrokes])
  assert.deepEqual(num(/n < 2 or n > (\d+) or n % 2 <> 0/, 'numbers in a stroke'), [SIGNATURE.maxNumbersPerStroke])
  assert.deepEqual(num(/total > (\d+) then return false/, 'numbers in all'), [SIGNATURE.maxNumbers])
  assert.deepEqual(num(/greatest\(maxx - minx, maxy - miny\) >= (\d+)/, 'the ink'), [SIGNATURE.minInk])
  assert.ok(/!~ '\^\[0-9\]\{1,4\}\$'/.test(sql), 'whole numbers of up to four digits, as the app\'s 9999')
  assert.deepEqual(num(/char_length\(label\) <= (\d+)/, 'the label'), [SIGNATURE.labelMax])
  assert.deepEqual(num(/regexp_replace\(coalesce\(new\.label, ''\), '\[\[:space:\]\]\+', ' ', 'g'\)\), (\d+)\)/, 'the tidied label'), [SIGNATURE.labelMax])
  assert.deepEqual(num(/if n >= (\d+) then/, 'the most a person can keep'), [SIGNATURE.savedMax])
  assert.ok(sql.includes(`You can keep up to ${SIGNATURE.savedMax} saved signatures.`))
})

await ok('the same drawing is drawn the same everywhere: the curves, the SVG text, the page item', () => {
  assert.deepEqual(smoothPath([]), null)
  assert.deepEqual(smoothPath([[3, 4]]), { dot: [3, 4] })
  assert.deepEqual(smoothPath([[0, 0], [10, 10]]), { cmds: [['M', 0, 0], ['L', 10, 10]] })
  assert.deepEqual(smoothPath([[0, 0], [10, 0], [20, 10]]), { cmds: [['M', 0, 0], ['Q', 10, 0, 15, 5], ['L', 20, 10]] }, 'through the middle of each pair, ending on the last point')
  assert.equal(svgPath({ dot: [3, 4] }), 'M3 4l0.01 0')
  assert.equal(svgPath({ cmds: [['M', 0, 0], ['Q', 10, 0, 15, 5], ['L', 20, 10]] }), 'M0 0Q10 0 15 5L20 10')
  const segs = signatureSegments(SIG)
  assert.equal(segs.length, SIG.strokes.length)
  assert.deepEqual(signatureSegments(null), [])
  const item = inkItem(SIG, { x: 100, y: 200, w: 140, h: 40 }, { stroke: PEN_RGB })
  assert.equal(item.kind, 'ink'); assert.deepEqual(item.stroke, PEN_RGB); assert.equal(item.paths.length, SIG.strokes.length)
  assert.equal(inkItem({ v: 1 }, { x: 0, y: 0, w: 10, h: 10 }), null, 'nothing is drawn for something that is not a signature')
  assert.equal(PEN_COLOR, 'rgb(15, 28, 107)')
})

await ok('on the page a signature keeps its shape, stays inside the room it is given, and is never blown up', () => {
  const box = { x: 100, y: 200, w: 140, h: 40 }
  const item = inkItem(SIG, box, {})
  const pts = item.paths.flatMap((p) => (p.dot ? [p.dot] : p.cmds.flatMap(([, ...c]) => { const out = []; for (let i = 0; i < c.length; i += 2) out.push([c[i], c[i + 1]]); return out })))
  for (const [x, y] of pts) { assert.ok(x >= box.x - 0.01 && x <= box.x + box.w + 0.01, `x ${x}`); assert.ok(y >= box.y - 0.01 && y <= box.y + box.h + 0.01, `y ${y}`) }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const shownRatio = (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys))
  assert.ok(Math.abs(shownRatio - SIG.w / SIG.h) < 0.06, `the shape is kept (${shownRatio} against ${SIG.w / SIG.h})`)
  const tiny = inkItem(MINIMAL, { x: 0, y: 0, w: 500, h: 500 }, {})
  const tx = tiny.paths.flatMap((p) => p.cmds.flatMap(([, ...c]) => c.filter((_, i) => i % 2 === 0)))
  assert.ok(Math.max(...tx) - Math.min(...tx) <= MINIMAL.w * SIGNATURE.maxScale + 0.01, 'a small signature is not made huge')
  assert.equal(SIGNATURE.maxScale, 0.5)
  // in the middle of the room it is given, across and down
  const mid = (a) => (Math.max(...a) + Math.min(...a)) / 2
  assert.ok(Math.abs(mid(xs) - (box.x + box.w / 2)) < 0.06, 'centred across')
  assert.ok(Math.abs(mid(ys) - (box.y + box.h / 2)) < 0.06, 'centred up and down')
  assert.equal(item.width, SIGNATURE.penPt); assert.equal(SIGNATURE.penPt, 1.1)
  // with room to spare: a tall box (the width decides the size) and a wide box (the height decides it)
  for (const room of [{ x: 100, y: 200, w: 140, h: 120 }, { x: 100, y: 200, w: 500, h: 40 }]) {
    const it = inkItem(SIG, room, {})
    const p = it.paths.flatMap((q) => (q.dot ? [q.dot] : q.cmds.flatMap(([, ...c]) => { const o = []; for (let i = 0; i < c.length; i += 2) o.push([c[i], c[i + 1]]); return o })))
    assert.ok(Math.abs(mid(p.map((a) => a[0])) - (room.x + room.w / 2)) < 0.06, `centred across in ${room.w} x ${room.h}`)
    assert.ok(Math.abs(mid(p.map((a) => a[1])) - (room.y + room.h / 2)) < 0.06, `centred up and down in ${room.w} x ${room.h}`)
  }
})

await ok('a label is one line of at most 40 letters', () => {
  assert.equal(tidyLabel('  My   usual \n signature '), 'My usual signature')
  assert.equal(tidyLabel(null), ''); assert.equal(tidyLabel(undefined), '')
  assert.equal(tidyLabel('x'.repeat(60)).length, 40)
  assert.equal(tidyLabel('a'.repeat(39) + ' b'), 'a'.repeat(39), 'cut at 40 letters, and the space that is left at the end is dropped')
  assert.equal(SIGNATURE.labelMax, 40)
})

await ok('simplifying a stroke keeps its ends and drops what lies on a straight line', () => {
  const line = Array.from({ length: 100 }, (_, i) => [i, i * 2])
  assert.deepEqual(simplifyStroke(line, 0.5), [[0, 0], [99, 198]])
  const corner = [[0, 0], [50, 0], [100, 0], [100, 50], [100, 100]]
  assert.deepEqual(simplifyStroke(corner, 0.5), [[0, 0], [100, 0], [100, 100]], 'but a corner stays')
  assert.deepEqual(simplifyStroke([[1, 1]], 1), [[1, 1]])
})

// ======================================================================================================================
// 2. what is done with a chosen signature, and the saved signatures' calls
// ======================================================================================================================
await ok('a choice counts only with a signature the database would accept; only a drawn one that the person ticked is kept', () => {
  assert.equal(hasSignature(NO_CHOICE), false); assert.equal(hasSignature(null), false); assert.equal(hasSignature({ signature: { v: 1 } }), false)
  assert.equal(hasSignature({ signature: SIG, source: 'saved' }), true)
  assert.equal(wantsKeeping({ signature: SIG, source: 'drawn', save: true }), true)
  assert.equal(wantsKeeping({ signature: SIG, source: 'drawn', save: false }), false, 'not ticked')
  assert.equal(wantsKeeping({ signature: SIG, source: 'saved', save: true }), false, 'a saved one is not saved twice')
  assert.equal(wantsKeeping({ signature: { v: 1 }, source: 'drawn', save: true }), false)
  assert.equal(Object.isFrozen(NO_CHOICE), true)
})

await ok('keeping the signature after signing: it is saved with its name; every way it can fail is a sentence and never an error; nothing is saved when nothing was asked', async () => {
  const calls = []
  const saver = (answer) => async (arg) => { calls.push(arg); if (answer instanceof Error) throw answer; return answer }
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'drawn', save: true, label: 'Short one' }, saver({ ok: true })), { kept: true })
  assert.deepEqual(calls, [{ label: 'Short one', signature: SIG }])
  calls.length = 0
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'saved', save: false, label: '' }, saver({ ok: true })), { kept: false })
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'drawn', save: false }, saver({ ok: true })), { kept: false })
  assert.deepEqual(await keepChoice(NO_CHOICE, saver({ ok: true })), { kept: false })
  assert.equal(calls.length, 0, 'nothing saved')
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'drawn', save: true }, saver({ ok: false, message: 'You can keep up to 5 saved signatures. Delete one first, then save this one.' })), { kept: false, message: 'You can keep up to 5 saved signatures. Delete one first, then save this one.' })
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'drawn', save: true }, saver({ ok: false })), { kept: false, message: 'The signature could not be saved for later.' })
  assert.deepEqual(await keepChoice({ signature: SIG, source: 'drawn', save: true }, saver(new Error('boom'))), { kept: false, message: 'The signature could not be saved for later.' })
})

// a pretend database client for saved_signatures
function fakeClient({ rows = [], insertError = null, selectError = null, deleteError = null, throws = false } = {}) {
  const log = []
  const table = {
    select(cols) { log.push(['select', cols]); const q = { order(column, how) { log.push(['order', column, how && how.ascending]); return q }, then(res, rej) { return (throws ? Promise.reject(new Error('net')) : Promise.resolve({ data: selectError ? null : rows, error: selectError })).then(res, rej) } }; return q },
    insert(row) { log.push(['insert', row]); return { select() { return { single: async () => (insertError ? { data: null, error: insertError } : { data: { id: 99, created_at: '2026-12-30T10:00:00Z', ...row }, error: null }) } } } },
    delete() { return { eq: async (col, val) => { log.push(['delete', col, val]); return { error: deleteError } } } },
  }
  return { from(name) { assert.equal(name, 'saved_signatures'); return table }, log }
}

await ok('the saved signatures are read newest first, saved tidied and checked, deleted by id, and every failure is a sentence', async () => {
  const rows = [{ id: 2, label: 'New', signature: SIG2, created_at: '2026-12-29T08:00:00Z' }, { id: 1, label: '', signature: SIG, created_at: '2026-12-01T08:00:00Z' }, { id: 3, label: 'broken', signature: null, created_at: null }]
  const got = await fetchSavedSignatures(fakeClient({ rows }))
  assert.equal(got.ok, true)
  assert.deepEqual(got.rows.map((r) => r.id), [2, 1], 'a row without a signature is left out')
  assert.deepEqual(got.rows[0], { id: 2, label: 'New', signature: SIG2, createdAt: '2026-12-29T08:00:00Z' })
  const asked = fakeClient({ rows })
  await fetchSavedSignatures(asked)
  assert.deepEqual(asked.log.filter((x) => x[0] === 'order'), [['order', 'created_at', false], ['order', 'id', false]], 'the database is asked for the newest first (by the day, then by the number)')
  assert.equal((await fetchSavedSignatures(fakeClient({ selectError: { code: 'PGRST205', message: 'x' } }))).message, SAVED_SIGNATURES_NEED_UPDATE)
  assert.equal((await fetchSavedSignatures(fakeClient({ throws: true }))).ok, false)
  assert.equal((await fetchSavedSignatures(null)).ok, false)

  const client = fakeClient()
  const saved = await saveSignature(client, { label: '  My   usual  ', signature: SIG })
  assert.equal(saved.ok, true); assert.equal(saved.row.label, 'My usual'); assert.deepEqual(saved.row.signature, SIG)
  assert.deepEqual(client.log[0], ['insert', { label: 'My usual', signature: SIG }], 'only the name and the strokes are sent: the owner is the database\'s to write')
  const refused = await saveSignature(client, { label: '', signature: { v: 1 } })
  assert.equal(refused.ok, false); assert.equal(client.log.length, 1, 'a signature the rules refuse is not even sent')
  const full = await saveSignature(fakeClient({ insertError: { message: 'You can keep up to 5 saved signatures. Delete one first, then save this one.' } }), { label: '', signature: SIG })
  assert.deepEqual(full, { ok: false, message: 'You can keep up to 5 saved signatures. Delete one first, then save this one.' })
  assert.equal((await saveSignature(fakeClient({ insertError: { message: 'something odd in the database' } }), { signature: SIG })).message, 'The signature could not be saved. Please try again.')
  assert.equal((await saveSignature(fakeClient({ insertError: { code: '42501', message: 'new row violates row-level security policy' } }), { signature: SIG })).message, 'Please sign in again, then try again.')

  const del = fakeClient()
  assert.deepEqual(await deleteSavedSignature(del, 7), { ok: true })
  assert.deepEqual(del.log[0], ['delete', 'id', 7])
  assert.equal((await deleteSavedSignature(fakeClient({ deleteError: { message: 'x' } }), 7)).ok, false)
  assert.equal(roomForSignatures([]), 5); assert.equal(roomForSignatures([1, 2, 3]), 2); assert.equal(roomForSignatures([1, 2, 3, 4, 5]), 0); assert.equal(roomForSignatures([1, 2, 3, 4, 5, 6]), 0); assert.equal(roomForSignatures(null), 5)
  assert.equal(signatureErrorMessage(null), '')
})

await ok('rows from the database become what the screens use: the saved signatures, and a letter with its two signatures and two days', () => {
  assert.deepEqual(mapSavedSignature({ id: 4, label: 'A', signature: SIG, created_at: '2026-12-30T07:00:00Z' }), { id: 4, label: 'A', signature: SIG, createdAt: '2026-12-30T07:00:00Z' })
  assert.deepEqual(mapSavedSignature({ id: 4, signature: [1, 2] }), { id: 4, label: '', signature: null, createdAt: null })
  const row = { id: 5, member_id: 'u-tim', level: 1, months: 6, director_signature: SIG, director_signed_at: '2026-12-21T09:00:00Z', director_signed_by: 'u-boss', received_on: '2026-12-22', member_signature: SIG2, acknowledged_on: '2026-12-24', acknowledged_at: '2026-12-24T09:00:00Z' }
  const l = mapWarningLetter(row)
  assert.deepEqual([l.directorSignature, l.directorSignedAt, l.directorSignedBy, l.receivedOn, l.memberSignature, l.acknowledgedOn, l.acknowledgedAt], [SIG, '2026-12-21T09:00:00Z', 'u-boss', '2026-12-22', SIG2, '2026-12-24', '2026-12-24T09:00:00Z'])
  const bare = mapWarningLetter({ id: 1, level: '3', months: '6' })
  assert.deepEqual([bare.directorSignature, bare.directorSignedAt, bare.directorSignedBy, bare.receivedOn, bare.memberSignature, bare.acknowledgedOn, bare.acknowledgedAt], [null, null, null, null, null, null, null], 'a letter from before update 59')
  assert.equal(mapWarningLetter({ id: 1, level: 1, months: 6, director_signature: 'x', member_signature: [] }).directorSignature, null, 'something that is not an object is not a signature')
  assert.deepEqual(warningLetterToDbFields('u1', { level: 1, nature: 'attendance', months: 6, content: {}, signature: SIG }), { member_id: 'u1', level: 1, nature: 'attendance', months: 6, content: {}, director_signature: SIG })
  assert.equal(warningLetterToDbFields('u1', { level: 1, nature: 'attendance', months: 6, content: {} }).director_signature, null, 'the database then refuses it: a letter cannot be issued unsigned')
})

await ok('the words shown for each thing the database can say about signing', () => {
  for (const m of ['Sign the letter before you issue it.', 'The signature could not be read. Please draw it again.', 'A signature on a warning letter cannot be changed or removed.', 'This letter has been withdrawn. It no longer needs your signature.',
    'This letter is not addressed to you, or it does not exist.', 'You have already acknowledged this letter.', 'Choose the date you acknowledge the letter.', 'The date cannot be before the day you received the letter (21 December 2026).', 'The date cannot be later than today.']) {
    assert.equal(letterErrorMessage({ message: m }), m, m)
  }
  assert.match(letterErrorMessage({ message: 'something else' }, 'fallback text'), /fallback text/)
})

await ok('every sentence the database can say about signing reaches the person as it is written, and a database that has not had update 59 yet is named', () => {
  const sql = noComments(read('supabase/update-59-migration.sql'))
  const said = [...new Set([...sql.matchAll(/raise exception '((?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'").replace('%', '21 December 2026')))]
  assert.ok(said.length >= 20, `found ${said.length} sentences`)
  const notForLetters = new Set(['You can keep up to 5 saved signatures. Delete one first, then save this one.', 'Only the server records the email of a warning letter.'])
  for (const sentence of said) {
    if (notForLetters.has(sentence)) continue
    assert.equal(letterErrorMessage({ message: sentence }, 'FALLBACK'), sentence, `not shown as written: ${sentence}`)
  }
  assert.equal(signatureErrorMessage({ message: 'You can keep up to 5 saved signatures. Delete one first, then save this one.' }), 'You can keep up to 5 saved signatures. Delete one first, then save this one.')
  // the code put up before the SQL was run: PostgREST says it cannot find a column or a function, and the person is told which update is missing
  assert.equal(letterErrorMessage({ code: 'PGRST204', message: "Could not find the 'director_signature' column of 'warning_letters' in the schema cache" }), SIGNING_NEEDS_UPDATE)
  assert.equal(letterErrorMessage({ code: 'PGRST202', message: 'Could not find the function public.acknowledge_warning_letter(p_date, p_id, p_signature) in the schema cache' }), SIGNING_NEEDS_UPDATE)
  assert.equal(letterErrorMessage({ code: 'PGRST202', message: 'Could not find the function public.sign_warning_letter(p_id, p_signature) in the schema cache' }), SIGNING_NEEDS_UPDATE)
  assert.equal(letterErrorMessage({ code: '42703', message: 'column warning_letters.member_signature does not exist' }), SIGNING_NEEDS_UPDATE)
  assert.match(SIGNING_NEEDS_UPDATE, /update 59/); assert.match(SIGNING_NEEDS_UPDATE, /update-59-migration\.sql/)
  // and the older answer is still given for a database that has no letters table at all
  assert.equal(letterErrorMessage({ code: 'PGRST205', message: "Could not find the table 'public.warning_letters' in the schema cache" }), LETTER_NEEDS_UPDATE)
  assert.match(LETTER_NEEDS_UPDATE, /update 55/)
})

// ======================================================================================================================
// 3. where a letter stands for signing
// ======================================================================================================================
await ok('where a letter stands: signed by the Director or not, acknowledged or not, the day it counts as received, and what is still to do', () => {
  const plain = { letterDate: '2026-12-21' }
  assert.deepEqual(signingStatus(plain), { directorSigned: false, acknowledged: false, receivedOn: '2026-12-21', acknowledgedOn: '', needsDirector: true, needsMember: true })
  const emailed = { ...plain, receivedOn: '2026-12-22', directorSignature: SIG }
  assert.deepEqual(signingStatus(emailed), { directorSigned: true, acknowledged: false, receivedOn: '2026-12-22', acknowledgedOn: '', needsDirector: false, needsMember: true })
  const done = { ...emailed, memberSignature: SIG2, acknowledgedOn: '2026-12-24' }
  assert.deepEqual(signingStatus(done), { directorSigned: true, acknowledged: true, receivedOn: '2026-12-22', acknowledgedOn: '2026-12-24', needsDirector: false, needsMember: false })
  assert.equal(signingStatus({ ...plain, memberSignature: SIG2 }).acknowledged, false, 'a signature without a day is not an acknowledgement')
  const gone = { ...plain, withdrawnAt: '2026-12-25T10:00:00Z' }
  assert.deepEqual([signingStatus(gone).needsDirector, signingStatus(gone).needsMember], [false, false], 'a withdrawn letter is not signed any more')
  assert.deepEqual(signingStatus(null).receivedOn, '')
  const letters = [{ id: 1, memberId: 'a', issuedAt: '2026-12-01', letterDate: '2026-12-01', memberSignature: SIG, acknowledgedOn: '2026-12-02' }, { id: 2, memberId: 'a', issuedAt: '2026-12-10', letterDate: '2026-12-10' },
    { id: 3, memberId: 'a', issuedAt: '2026-12-11', letterDate: '2026-12-11', withdrawnAt: 'x' }, { id: 4, memberId: 'b', issuedAt: '2026-12-12', letterDate: '2026-12-12' }]
  assert.deepEqual(awaitingSignature(letters, 'a').map((l) => l.id), [2])
})

await ok('the line above an open letter says what is left, to each person: the member is asked to sign, the Director sees both signatures', () => {
  const base = { memberName: 'Timothy Mwakazi', letterDate: '2026-12-21' }
  assert.deepEqual(signingNotes(null, { isMember: true }), [])
  assert.deepEqual(signingNotes(base, {}), [])
  const waiting = signingNotes(base, { isMember: true })
  assert.deepEqual(waiting.map((x) => [x.key, x.tone, x.go]), [['member-waiting', 'wait', true]])
  assert.equal(waiting[0].text, 'Your signature is needed on this letter. Read it, then sign below it.')
  const signed = { ...base, receivedOn: '2026-12-22', memberSignature: SIG, acknowledgedOn: '2026-12-24', directorSignature: SIG, directorSignedAt: '2026-12-21T22:30:00Z' }
  assert.equal(signingNotes(signed, { isMember: true })[0].text, 'You signed this letter on 24 December 2026. You received it on 22 December 2026.')
  const d = signingNotes(signed, { isDirector: true })
  assert.deepEqual(d.map((x) => x.key), ['director-done', 'member-ack'])
  assert.equal(d[0].text, 'Signed by the Director on 22 December 2026.', 'the day in Kenya: 22:30 UTC is already the next morning there')
  assert.equal(d[1].text, 'Timothy acknowledged the letter on 24 December 2026 (received on 22 December 2026).')
  const old = signingNotes(base, { isDirector: true })
  assert.deepEqual(old.map((x) => [x.key, x.go]), [['director-waiting', true], ['member-waiting-for', false]])
  assert.equal(old[0].text, 'This letter does not have your signature yet. Sign it below the letter.')
  assert.equal(old[1].text, 'Timothy has not signed the acknowledgement yet.')
  assert.deepEqual(signingNotes({ ...base, withdrawnAt: 'x', directorSignature: SIG }, { isDirector: true }).map((x) => x.key), ['director-done'], 'nothing is waited for on a withdrawn letter')
  assert.deepEqual(signingNotes({ ...base, withdrawnAt: 'x' }, { isMember: true }), [])
})

// ======================================================================================================================
// 4. the letter on the page
// ======================================================================================================================
const unsigned = letterOf(1, 'attendance')
const byDirector = { ...unsigned, directorSignature: SIG }
const both = { ...byDirector, receivedOn: '2026-12-22', memberSignature: SIG2, acknowledgedOn: '2026-12-24' }

await ok('the words around the signatures: the day received filled in, "Date acknowledged", and the witness line as before', () => {
  const m = composeLetter(unsigned)
  assert.equal(m.ack.heading, 'Employee acknowledgement of receipt')
  assert.equal(text(m.ack.intro).replaceAll(NBSP, ' '), 'I, Timothy Mwakazi, acknowledge that I have received this letter on 21 December 2026.', 'an unemailed letter counts as received on the day it was issued')
  assert.equal(text(composeLetter({ ...unsigned, receivedOn: '2026-12-22' }).ack.intro).replaceAll(NBSP, ' '), 'I, Timothy Mwakazi, acknowledge that I have received this letter on 22 December 2026.', 'and an emailed one on the day the email went')
  assert.equal(m.ack.signLabel, 'Signature:'); assert.equal(m.ack.dateLabel, 'Date acknowledged:')
  assert.equal(m.ack.acknowledged, false); assert.equal(m.ack.signature, null); assert.equal(m.directorSignature, null)
  assert.match(m.ack.date, /^_+$/, 'a line to write the day on until it is signed')
  assert.equal(text(m.ack.decline).replaceAll(NBSP, ' ').replace(/_+/g, '___'), 'If the employee declines to sign: Delivered in the presence of ___ on ___. Witness signature: ___')
  const s = composeLetter(both)
  assert.equal(s.ack.acknowledged, true); assert.deepEqual(s.ack.signature, SIG2); assert.deepEqual(s.directorSignature, SIG)
  assert.equal(s.ack.date.replaceAll(NBSP, ' '), '24 December 2026', 'the day acknowledged may differ from the day received')
  assert.ok(!/_/.test(s.ack.date))
  assert.match(text(composeLetter({ ...unsigned, refNo: null }, { blanks: true }).ack.intro).replaceAll(NBSP, ' '), /received this letter on \{date received\}\./, 'in the Director\'s form, before anything has been emailed, the day received is still to come')
})

const pageOf = (layout, word) => layout.pages.find((pg) => pg.items.some((i) => i.kind === 'text' && i.text === word))
const lay = (letter, size = 12) => layoutDocument(composeLetter(letter), size)

await ok('while nothing is signed there is a place for each signature: a box for the Director, and "Sign here" and a line for the date in the employee\'s part', () => {
  const layout = lay(unsigned)
  assert.equal(inksOf(layout).length, 0, 'nothing is drawn')
  const words = textsOf(layout).map((t) => t.text)
  assert.ok(words.includes('Director\'s signature'), 'the Director\'s place')
  assert.ok(words.includes('Sign here'), 'the member\'s place')
  assert.ok(words.includes('Signature:'))
  assert.ok(words.some((w) => /^Date acknowledged: _+$/.test(w.replaceAll(NBSP, ' '))), 'the line for the day acknowledged')
  const hint = textsOf(layout).find((t) => t.text === 'Sign here')
  assert.equal(hint.font, 'italic', 'a hint, not part of the letter: italic'); assert.notDeepEqual(hint.fill, [0, 0, 0])
  assert.equal(layout.pageCount, 2)
  assert.ok(layout.pages.at(-1).items.filter((i) => i.kind === 'line').length >= 6, 'the boxes and the rules are drawn')
})

await ok('once signed the signatures are on the letter and the hints are gone: the Director\'s above his name, the member\'s in the box beside the day acknowledged', () => {
  const layout = lay(both)
  const inks = inksOf(layout)
  assert.equal(inks.length, 2)
  const words = textsOf(layout).map((t) => t.text)
  assert.ok(!words.includes('Director\'s signature') && !words.includes('Sign here'), 'the placeholders give way to the signatures')
  const name = textsOf(layout).find((t) => t.text === 'Florian Musau')
  const page = layout.pages.find((pg) => pg.items.includes(name))
  const directorInk = page.items.find((i) => i.kind === 'ink')
  const ys = directorInk.paths.flatMap((p) => (p.dot ? [p.dot[1]] : p.cmds.flatMap(([, ...c]) => c.filter((_, i) => i % 2 === 1))))
  assert.ok(Math.min(...ys) > name.y, 'the Director\'s signature is above his name (page units go up)')
  assert.ok(words.some((w) => w.replaceAll(NBSP, ' ').includes('24 December 2026')), 'the day acknowledged is on the letter')
  assert.ok(words.some((w) => w.replaceAll(NBSP, ' ').includes('received this letter on 22 December 2026')), 'and the day received')
  for (const ink of inks) {
    assert.deepEqual(ink.stroke, PEN_RGB); assert.ok(ink.width > 0 && ink.width < 3)
    for (const p of ink.paths) for (const v of (p.dot ? p.dot : p.cmds.flatMap(([, ...c]) => c))) assert.ok(Number.isFinite(v))
  }
})

await ok('the box for the employee\'s signature is big enough for a real signature to be read: at least 20 points tall and 50 across', () => {
  const ink = inksOf(lay(both))[1]
  const ys = ink.paths.flatMap((q) => (q.dot ? [q.dot[1]] : q.cmds.flatMap(([, ...c]) => c.filter((_, i) => i % 2 === 1))))
  const xs = ink.paths.flatMap((q) => (q.dot ? [q.dot[0]] : q.cmds.flatMap(([, ...c]) => c.filter((_, i) => i % 2 === 0))))
  assert.ok(Math.max(...ys) - Math.min(...ys) >= 20, `${(Math.max(...ys) - Math.min(...ys)).toFixed(1)} points tall`)
  assert.ok(Math.max(...xs) - Math.min(...xs) >= 50, `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)} points across`)
  const dir = inksOf(lay(both))[0]
  const dys = dir.paths.flatMap((q) => (q.dot ? [q.dot[1]] : q.cmds.flatMap(([, ...c]) => c.filter((_, i) => i % 2 === 1))))
  assert.ok(Math.max(...dys) - Math.min(...dys) >= 25, `the Director's: ${(Math.max(...dys) - Math.min(...dys)).toFixed(1)} points tall`)
})

await ok('everything on the pages, the signatures and their boxes included, stays inside the margins and above the footer, on every page', () => {
  for (const letter of [unsigned, byDirector, both]) {
    const layout = lay(letter)
    for (const pg of layout.pages) {
      const head = new Set(furniture(pg.number, layout.pageCount).map((i) => JSON.stringify(i)))
      const lowest = (pg.number === 1 ? FRAME.first : FRAME.next).bottom
      let checked = 0
      for (const it of pg.items.filter((i) => !head.has(JSON.stringify(i)))) {
        let pts = []
        if (it.kind === 'ink') pts = it.paths.flatMap((p) => (p.dot ? [p.dot] : p.cmds.flatMap(([, ...c]) => { const o = []; for (let i = 0; i < c.length; i += 2) o.push([c[i], c[i + 1]]); return o })))
        else if (it.kind === 'line') pts = [[it.x1, it.y1], [it.x2, it.y2]]
        else if (it.kind === 'rect') pts = [[it.x, it.y], [it.x + it.w, it.y + it.h]]
        else if (it.kind === 'text') pts = [[it.x, it.y - 0.25 * it.size]]
        for (const [x, y] of pts) {
          assert.ok(x >= MARGIN.left - 0.5 && x <= PAGE.w - MARGIN.right + 0.5, `page ${pg.number}: x ${x} (${it.kind})`)
          assert.ok(PAGE.h - y <= lowest + 0.5, `page ${pg.number}: ${it.kind} reaches ${(PAGE.h - y).toFixed(1)} from the top, the footer begins at ${lowest}`)
          checked++
        }
      }
      assert.ok(checked > 10)
    }
  }
})

await ok('a normal letter is still two pages at the normal size of 12 points, signed or not, whichever the warning and the concern', () => {
  for (const level of [1, 2, 3]) for (const nature of NATURES) {
    for (const letter of [letterOf(level, nature), letterOf(level, nature, { directorSignature: SIG }), letterOf(level, nature, { directorSignature: SIG, receivedOn: '2026-12-22', memberSignature: SIG2, acknowledgedOn: '2026-12-24' })]) {
      const p = prepareLetter(letter)
      assert.equal(p.layout.pageCount, 2, `${level} ${nature}`)
      assert.equal(p.layout.size, 12, `${level} ${nature} at 12 points`)
      assert.equal(p.layout.fits, true)
    }
  }
})

await ok('a letter with every box filled to its limit (ordinary words) still fits the two pages allowed, signed and unsigned', () => {
  for (const level of [1, 2, 3]) for (const nature of NATURES) {
    const content = {}
    for (const [k, max] of Object.entries(LIMITS)) content[k] = ('Network '.repeat(Math.ceil(max / 8))).slice(0, max).trim()
    const base = { level, nature, months: level === 1 ? 6 : 12, letterDate: TODAY, refYear: 2026, refNo: 7, memberName: 'Timothy Mwakazi', memberDepartment: 'technical', memberNumber: 'SNS-0003', content: { ...CONTENT, ...content } }
    const v = validateLetter(base, TODAY)
    if (!v.ok) continue
    for (const extra of [{}, { directorSignature: SIG, memberSignature: SIG2, acknowledgedOn: '2026-12-24', receivedOn: '2026-12-22' }]) {
      const p = prepareLetter({ ...base, content: v.content, ...extra })
      assert.ok(p.layout.fits && p.layout.pageCount <= WARNING_LETTER_MAX_PAGES, `${level} ${nature}: ${p.layout.pageCount} pages at ${p.layout.size} pt`)
    }
  }
})

await ok('the PDF holds the strokes as curves in the pen colour: none while unsigned, one for the Director, two when both have signed; the file is as long as it needs to be', () => {
  assert.equal(countInk(pdfOf(unsigned)), 0)
  assert.equal(countInk(pdfOf(byDirector)), 1)
  assert.equal(countInk(pdfOf(both)), 2)
  const pdf = pdfOf(both)
  assert.ok(pdf.startsWith('%PDF-'))
  assert.ok(/ c\n/.test(pdf), 'curves')
  assert.equal((pdf.match(/\n1 J 1 j\n/g) || []).length, 2, 'a round pen: round ends and round joins, for each of the two signatures')
  assert.equal((pdf.match(/\n1\.1 w\n1 J 1 j\n/g) || []).length, 2, 'and the pen is 1.1 points thick')
  assert.ok(pdf.includes('Date acknowledged:') && pdf.includes('Employee acknowledgement of receipt'))
  assert.ok(buildLetterFile(both).bytes.length < buildLetterFile(unsigned).bytes.length + 20000, 'a signature adds a few kilobytes, not a picture')
  assert.equal((pdf.match(/\/Subtype\s*\/Image/g) || []).length, 3, 'a signature is not a picture: still only the letterhead\'s three')
})

// the ink of a PDF as lists of drawing steps: [[ 'm', x, y ], [ 'c', x1, y1, x2, y2, x, y ], [ 'l', x, y ]] for each stroke, in the order they are written
const pdfStrokes = (pdf) => {
  const out = []
  for (const block of pdf.split('q\n0.06 0.11 0.42 RG\n').slice(1)) {
    let cur = []
    for (const line of block.slice(0, block.indexOf('\nQ\n')).split('\n')) {
      const t = line.trim().split(/\s+/)
      if (t.length >= 3 && ['m', 'l', 'c'].includes(t[t.length - 1]) && t.slice(0, -1).every((v) => /^-?[\d.]+$/.test(v))) cur.push([t.at(-1), ...t.slice(0, -1).map(Number)])
      else if (line.trim().endsWith(' m ' + (t.length > 6 ? '' : '')) || / m .* l S$/.test(line.trim())) { const q = line.trim().split(/\s+/); cur.push(['m', +q[0], +q[1]], ['l', +q[3], +q[4]]); out.push(cur); cur = [] }
      else if (line.trim() === 'S') { out.push(cur); cur = [] }
    }
  }
  return out
}

await ok('a curve is the same curve in the PDF as on the screen: through the same middle point (a curve of one bend becomes a cubic that passes where the bend passes)', () => {
  const layout = lay(both)
  const strokes = pdfStrokes(pdfOf(both))
  const wanted = inksOf(layout).flatMap((ink) => ink.paths)
  assert.equal(strokes.length, wanted.length, 'every stroke is in the file')
  let curves = 0
  wanted.forEach((path, k) => {
    const ops = strokes[k]
    let cx = 0, cy = 0, j = 0
    for (const [c, ...n] of path.cmds) {
      if (c === 'M') { assert.deepEqual([ops[j][1], ops[j][2]].map((v) => +v.toFixed(2)), n.map((v) => +v.toFixed(2))); cx = n[0]; cy = n[1]; j++; continue }
      if (c === 'L') { assert.equal(ops[j][0], 'l'); assert.ok(Math.abs(ops[j][1] - n[0]) < 0.02 && Math.abs(ops[j][2] - n[1]) < 0.02); cx = n[0]; cy = n[1]; j++; continue }
      const [qx, qy, x, y] = n
      const [, x1, y1, x2, y2, ex, ey] = ops[j]
      assert.equal(ops[j][0], 'c'); assert.ok(Math.abs(ex - x) < 0.02 && Math.abs(ey - y) < 0.02, 'the curve ends where the screen\'s does')
      // half way along: the screen's curve (one bend) and the file's (two bends)
      const quad = [(cx + 2 * qx + x) / 4, (cy + 2 * qy + y) / 4]
      const cubic = [(cx + 3 * x1 + 3 * x2 + x) / 8, (cy + 3 * y1 + 3 * y2 + y) / 8]
      assert.ok(Math.abs(quad[0] - cubic[0]) < 0.03 && Math.abs(quad[1] - cubic[1]) < 0.03, `the middle of the curve: ${quad} against ${cubic}`)
      cx = x; cy = y; j++; curves++
    }
  })
  assert.ok(curves > 100, `${curves} curves checked`)
})

await ok('a dot in a signature (the dot of an i) is a dot on the screen and in the file', async () => {
  const dotted = sig([loops(), [[300, 30]]])
  assert.ok(dotted.strokes.some((st) => st.length === 2), 'the dot is a stroke of one point')
  const letter = { ...both, directorSignature: dotted }
  const layout = lay(letter)
  const dots = inksOf(layout)[0].paths.filter((p) => p.dot)
  assert.equal(dots.length, 1)
  const [dx, dy] = dots[0].dot
  assert.ok(pdfOf(letter).includes(`${+dx.toFixed(2)} ${+dy.toFixed(2)} m ${+(dx + 0.01).toFixed(2)} ${+dy.toFixed(2)} l S`), 'a dot in the file: a stroke of no length, drawn with the round pen')
  const { preview } = await loadScreens()
  const html = preview({ layout: prepareLetter(letter).layout, label: 'Warning letter' })
  assert.ok(html.includes(`M${+dx.toFixed(2)} ${+(PAGE.h - dy).toFixed(2)}l0.01 0`), 'and on the screen')
})

await ok('the screen turns the page\'s way up (from the bottom) into its own (from the top) for the signature as for everything else', async () => {
  const { preview } = await loadScreens()
  const layout = prepareLetter(both).layout
  const html = preview({ layout, label: 'Warning letter' })
  const drawn = [...html.matchAll(/<path d="([^"]*)"[^>]*data-letter-ink="true"/g)].map((m) => m[1])
  inksOf(layout).forEach((ink, k) => {
    const first = ink.paths[0].cmds[0]
    assert.ok(drawn[k].startsWith(`M${+first[1].toFixed(2)} ${+(PAGE.h - first[2]).toFixed(2)}`), `the first point: ${drawn[k].slice(0, 30)} against ${first}`)
  })
})

await ok('the PDF and the screen draw the same signature: the same curves in the same places', () => {
  const layout = lay(both)
  const pdf = pdfOf(both)
  for (const ink of inksOf(layout)) {
    for (const p of ink.paths) {
      if (p.dot) continue
      const [, x0, y0] = p.cmds[0]
      assert.ok(pdf.includes(`${+x0.toFixed(2)} ${+y0.toFixed(2)} m`), `the stroke begins at ${x0} ${y0} in the PDF`)
    }
  }
})

await ok('the placeholder hints are in the preview and the file only as hints: the Director\'s form shows the placeholder, then the signature the moment it is chosen', () => {
  const blank = prepareLetter({ ...unsigned, refNo: null }, { blanks: true })
  assert.ok(textsOf(blank.layout).some((t) => t.text === 'Director\'s signature'))
  const signedPreview = prepareLetter({ ...unsigned, refNo: null, directorSignature: SIG }, { blanks: true })
  assert.equal(inksOf(signedPreview.layout).length, 1)
  assert.ok(!textsOf(signedPreview.layout).some((t) => t.text === 'Director\'s signature'))
})

await ok('a paper sent through Communications has no signature box and no ink, and prints and files as before', () => {
  const memo = { id: 1, kind: 'memo', title: 'Staff meeting on Friday', body: 'All staff are asked to attend a short meeting on Friday at 9:00 am.\n\nPlease bring your job cards.', audience: 'all', department: '', addressee: 'All staff',
    refYear: 2026, refNo: 1, letterDate: '2026-12-22', signName: 'Florian Musau', signTitle: 'Managing Director, Swahili Net Solution', issuedBy: 'florian', issuedByName: 'Florian Musau',
    issuedAt: '2026-12-22T10:00:00Z', recipientCount: 6, withdrawnAt: null, withdrawnBy: null, withdrawReason: '' }
  for (const kind of ['memo', 'notice', 'letter', 'circular', 'directive', 'document']) {
    const model = composeCommunication({ ...memo, kind, ...(kind === 'letter' ? { audience: 'members', addressee: 'Amina Said' } : {}) })
    assert.ok(!('directorSignature' in model), `${kind}: the paper has no place for a drawn signature`)
    const layout = prepareCommunication({ ...memo, kind }).layout
    assert.equal(inksOf(layout).length, 0, `${kind}: no ink`)
    const words = textsOf(layout).map((t) => t.text)
    assert.ok(!words.includes('Director\'s signature') && !words.includes('Sign here') && !words.some((w) => /Date acknowledged/.test(w)), `${kind}: none of the signature places`)
    assert.ok(words.includes('Florian Musau'), `${kind}: still signed off with the Director's name`)
    assert.equal(countInk(Buffer.from(buildCommunicationFile({ ...memo, kind }).bytes).toString('latin1')), 0, `${kind}: no ink in the file`)
  }
})

// ======================================================================================================================
// 5. the screens, drawn on the server
// ======================================================================================================================

await ok('the pad: a box with the guide line, touch left to the pad, an empty one says where to draw, and Undo and Clear are there but wait for a stroke', async () => {
  const { pad } = await loadScreens()
  const html = pad({})
  assert.match(html, /viewBox="0 0 600 200"/)
  assert.match(html, /data-sigpad-empty="true"/); assert.match(html, /Draw your signature here/); assert.match(html, /Sign above the line/)
  assert.match(html, /role="img"/); assert.match(html, /aria-label="Signature pad\. Draw your signature with your finger, a pen or the mouse\."/)
  assert.match(html, /data-sigpad-undo="true"[^>]*disabled|disabled[^>]*data-sigpad-undo="true"/); assert.match(html, /data-sigpad-clear="true"[^>]*disabled|disabled[^>]*data-sigpad-clear="true"/)
  const css = read('src/styles/index.css')
  assert.match(css, /\.sns-sigpad \{[^}]*touch-action: none/, 'a finger drawing does not scroll the page')
})

await ok('a signature as a small picture: the strokes as paths in the pen colour, labelled for a screen reader; nothing for something that is not a signature', async () => {
  const { thumb } = await loadScreens()
  const html = thumb({ signature: SIG, title: 'Saved signature: My usual' })
  assert.equal((html.match(/<path /g) || []).length, SIG.strokes.length)
  assert.match(html, /aria-label="Saved signature: My usual"/); assert.ok(html.includes(PEN_COLOR))
  assert.equal(thumb({ signature: { v: 1 } }), ''); assert.equal(thumb({ signature: null }), '')
})

await ok('the signature box with nothing saved is only the pad, with the tick to keep it; with signatures saved it offers them first, the newest chosen', async () => {
  const { field } = await loadScreens()
  const empty = field([], { id: 'f1', who: 'Your signature' })
  assert.match(empty, /data-sigfield-mode="draw"/); assert.ok(!/data-sig-list/.test(empty)); assert.ok(!/data-sig-mode/.test(empty), 'no choice to make when nothing is saved')
  assert.match(empty, /data-sig-keep="true"[^>]*checked|checked[^>]*data-sig-keep="true"/, 'keeping is ticked to begin with')
  assert.match(empty, /Keep this signature, so I can choose it on my next letters/)
  const saved = [{ id: 9, label: 'New one', signature: SIG2, createdAt: '2026-12-29T08:00:00Z' }, { id: 4, label: '', signature: SIG, createdAt: '2026-12-01T08:00:00Z' }]
  const html = field(saved, { id: 'f2' })
  assert.match(html, /data-sigfield-mode="saved"/); assert.match(html, /Use a saved signature \(2\)/); assert.match(html, /Draw a new signature/)
  assert.equal((html.match(/data-sig-saved=/g) || []).length, 2)
  assert.match(html, /data-sig-id="9"[^>]*data-checked="true"|data-checked="true"[^>]*data-sig-id="9"/, 'the newest is chosen')
  assert.match(html, /data-sig-id="4"[^>]*data-checked="false"|data-checked="false"[^>]*data-sig-id="4"/)
  assert.match(html, /New one/); assert.match(html, /Saved 1 Dec 2026/, 'a signature without a name is named by the day it was saved')
  assert.match(html, /aria-label="Delete the saved signature New one"/)
  assert.match(html, /data-sig-draw="true" hidden|hidden="" data-sig-draw="true"|data-sig-draw="true"[^>]*hidden/, 'the pad waits, hidden, so what is drawn is not lost by looking at the list')
})

await ok('five saved signatures is the most: the tick to keep another is off and says why; a problem with the list or the box is said under it', async () => {
  const { field } = await loadScreens()
  const five = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, label: `S${i + 1}`, signature: SIG, createdAt: '2026-12-0' + (i + 1) + 'T08:00:00Z' }))
  const html = field(five, { id: 'f3' })
  assert.match(html, /data-sig-full="true"/); assert.match(html, /You already keep 5 signatures, the most there can be/)
  assert.match(html, /data-sig-keep="true"[^>]*disabled|disabled[^>]*data-sig-keep="true"/)
  const err = field([], { id: 'f4', error: 'Draw your signature, or choose one you saved.' })
  assert.match(err, /data-sig-error="true"/); assert.match(err, /aria-invalid="true"/); assert.match(err, /role="alert"/)
  const bad = field([], { id: 'f5' }, { ok: false, message: SAVED_SIGNATURES_NEED_UPDATE })
  assert.match(bad, /data-sig-list-problem="true"/); assert.ok(bad.includes('Saving signatures needs update 59'))
  assert.match(field([], { id: 'f6', disabled: true }), /<fieldset[^>]*disabled/, 'nothing can be touched while the letter is being sent')
})

await ok('the line above a letter: a mark for what is waiting and for what is done, with a button to the signing box only where the person can sign', async () => {
  const { notes } = await loadScreens()
  const html = notes({ notes: signingNotes({ memberName: 'Timothy Mwakazi', letterDate: '2026-12-21' }, { isMember: true }), onGo: () => {} })
  assert.match(html, /data-sign-note="member-waiting"/); assert.match(html, /data-tone="wait"/); assert.match(html, /data-sign-go="true"/)
  const done = notes({ notes: signingNotes({ memberName: 'Timothy Mwakazi', letterDate: '2026-12-21', memberSignature: SIG, acknowledgedOn: '2026-12-24', directorSignature: SIG }, { isDirector: true }), onGo: () => {} })
  assert.match(done, /data-tone="done"/); assert.ok(!/data-sign-go/.test(done)); assert.match(done, /Timothy acknowledged the letter on 24 December 2026/)
  assert.equal(notes({ notes: [] }), '')
})

await ok('the letter on the screen draws the strokes the PDF has, and the placeholders only while there is nothing', async () => {
  const { preview } = await loadScreens()
  const both2 = prepareLetter(both).layout
  const html = preview({ layout: both2, label: 'Warning letter' })
  const drawn = [...html.matchAll(/<path d="([^"]*)"[^>]*data-letter-ink="true"/g)].map((m) => m[1])
  assert.equal(drawn.length, inksOf(both2).length, 'one drawing for each signature')
  assert.equal(drawn.reduce((t, d) => t + (d.match(/M/g) || []).length, 0), inksOf(both2).reduce((t, i) => t + i.paths.length, 0), 'and every stroke of it')
  assert.ok(drawn.every((d) => /^M[-\d. ]+[QL]/.test(d)), 'drawn as curves')
  assert.equal([...html.matchAll(/<path [^>]*data-letter-ink="true"/g)].filter((m) => m[0].includes('stroke-linecap="round"') && m[0].includes('stroke-linejoin="round"') && m[0].includes('stroke="rgb(15,28,107)"') && m[0].includes('fill="none"')).length, drawn.length, 'a round pen, in the pen colour, with nothing filled in')
  assert.ok(!html.includes('Sign here') && !html.includes('Director&#x27;s signature'))
  const blank = preview({ layout: prepareLetter(unsigned).layout, label: 'Warning letter' })
  assert.ok(!blank.includes('data-letter-ink'), 'no ink while unsigned')
  assert.ok(blank.includes('Sign here'))
})

// ======================================================================================================================
// 6. the SQL, and how the app is wired
// ======================================================================================================================
const migration = noComments(read('supabase/update-59-migration.sql'))
const App = read('src/App.jsx'), Viewer = read('src/components/LetterViewer.jsx'), Form = read('src/components/WarningLetterForm.jsx'), Rows = read('src/components/WarningLetters.jsx'), Server = read('netlify/lib/warningLetterEmail.mjs')
const Cards = read('src/components/LetterSigning.jsx')

await ok('the database: a letter cannot be issued without the Director\'s signature, a signature is set once, only the addressee can acknowledge and only the Director can sign, and the days are checked', () => {
  assert.match(migration, /Sign the letter before you issue it\./)
  assert.match(migration, /A signature on a warning letter cannot be changed or removed\./)
  assert.match(migration, /function public\.sign_warning_letter\(p_id bigint, p_signature jsonb\)/)
  assert.match(migration, /function public\.acknowledge_warning_letter\(p_id bigint, p_signature jsonb, p_date date\)/)
  assert.match(migration, /grant execute on function public\.sign_warning_letter\(bigint, jsonb\) to authenticated/)
  assert.match(migration, /grant execute on function public\.acknowledge_warning_letter\(bigint, jsonb, date\) to authenticated/)
  assert.match(migration, /revoke all on function public\.record_warning_letter_email\(bigint, text, text, date\) from public, anon, authenticated/)
  assert.match(migration, /grant execute on function public\.record_warning_letter_email\(bigint, text, text, date\) to service_role/)
  assert.match(migration, /The date cannot be later than today\./); assert.match(migration, /The date cannot be before the day you received the letter/)
  assert.match(migration, /alter table public\.saved_signatures enable row level security/)
  assert.match(migration, /owner_id = auth\.uid\(\)/)
  assert.match(migration, /notify pgrst, 'reload schema'/)
})

await ok('the schema files carry update 59 whole, and the old updates are not touched', () => {
  const mig = read('supabase/update-59-migration.sql')
  for (const file of ['supabase/schema.sql', 'supabase/job-card-rebuild.sql']) {
    const all = read(file)
    assert.ok(all.includes('create table if not exists public.saved_signatures'), `${file} has the saved signatures`)
    assert.ok(all.trimEnd().endsWith(mig.trimEnd()), `${file} ends with update 59, whole`)
  }
})

await ok('the app: the two actions call the database functions with the right names, refresh the letters after a refusal too, and the whole signed-in app is inside both providers', () => {
  assert.match(App, /supabase\.rpc\('acknowledge_warning_letter', \{ p_id: letter\.id, p_signature: signature, p_date: date \}\)/)
  assert.match(App, /supabase\.rpc\('sign_warning_letter', \{ p_id: letter\.id, p_signature: signature \}\)/)
  assert.match(App, /<SignaturesProvider client=\{supabase\} userId=\{currentUser\.id\}>/)
  assert.match(App, /<LetterSigningProvider meId=\{currentUser\.id\} isDirector=\{currentUser\.isDirector\} acknowledge=\{handleAcknowledgeLetter\} sign=\{handleSignLetter\}>/)
  const ack = App.slice(App.indexOf('async function handleAcknowledgeLetter'), App.indexOf('async function handleSignLetter'))
  assert.ok(/if \(error\) \{\s*await refreshLetters\(\)/.test(ack), 'after a refusal the letters are read again (it may have been signed on another screen)')
  assert.ok(/await refreshLetters\(\)\s*return \{ ok: true \}/.test(ack))
  const dir = App.slice(App.indexOf('async function handleSignLetter'), App.indexOf('async function handleSignLetter') + 700)
  assert.ok(/if \(error\) \{\s*await refreshLetters\(\)/.test(dir), 'the Director\'s signing too: after a refusal the letters are read again')
  assert.ok(/showToast\('Your signature is on the letter\.'\)\s*await refreshLetters\(\)\s*return \{ ok: true \}/.test(dir), 'and after a signing the letter shows the signature')
  assert.ok(!/from\('warning_letters'\)\s*\.(update|upsert|delete)/.test(App), 'the app never writes a letter itself, apart from issuing one: only the database functions sign it')
})

await ok('the Director\'s form: the signature is a step of its own, it cannot be issued without it, it shows on the preview, and it is sent with the letter', () => {
  assert.match(Form, /<SignatureField id="wl-signature"/)
  assert.match(Form, /const signed = hasSignature\(sign\)/)
  assert.match(Form, /if \(bad\.length > 0 \|\| !nature \|\| !signed\)/)
  assert.match(Form, /directorSignature: draft\.signature \|\| null/)
  assert.match(Form, /onSubmit\(\{ level, nature, months, content: validation\.content, signature: sign\.signature \}\)/)
  assert.match(Form, /keepChoice\(sign, signatures\.save\)/)
  assert.match(Form, /A letter cannot be issued without your signature/)
})

await ok('the letter window: the member\'s box only for the one the letter is for, the Director\'s only for a letter without his signature, neither on a withdrawn letter or a paper that is not a warning letter', () => {
  assert.match(Viewer, /const isMember = Boolean\(letter && !communication && signing\.meId && letter\.memberId === signing\.meId\)/)
  assert.match(Viewer, /const canAcknowledge = isMember && status\.needsMember && typeof signing\.acknowledge === 'function'/)
  assert.match(Viewer, /const canDirectorSign = !canAcknowledge && isDirector && status\.needsDirector && typeof signing\.sign === 'function'/)
  assert.match(Viewer, /\{canAcknowledge && <AcknowledgeCard/); assert.match(Viewer, /\{canDirectorSign && <DirectorSignCard/)
  assert.match(Cards, /<SignatureField id="sign-ack"/); assert.match(Cards, /<SignatureField id="sign-director"/)
  assert.match(Cards, /min=\{received \|\| undefined\} max=\{today\}/, 'the day acknowledged cannot be before the day received or after today')
  assert.match(Cards, /const \[date, setDate\] = useState\(\(\) => eatDateKey\(new Date\(\)\)\)/, 'the day offered is today (the person may choose another)')
  assert.match(Cards, /acknowledge\(letter, sign\.signature, date\)/)
  assert.ok(!/communication/.test(Cards), 'communications are not signed')
  assert.match(Cards, /if \(dateError \|\| !signed\) return/, 'the member cannot sign without a signature or with a wrong day')
  assert.match(Cards, /setAttempted\(true\); setProblem\(''\)\s*\n\s*if \(!signed\) return/, 'the Director cannot sign without a signature')
  assert.equal((Cards.match(/if \(!result \|\| !result\.ok\) \{ setBusy\(false\); setProblem\(/g) || []).length, 2, 'a refused signing is said, not shown as done (both cards)')
  assert.equal((Cards.match(/const kept = await keepChoice\(sign, signatures\.save\)/g) || []).length, 2, 'a signature to be kept is kept after the signing (both cards)')
  assert.match(Cards, /: date > today \? 'The day cannot be later than today\.' : ''/); assert.match(Cards, /received && date < received \?/, 'the day itself is allowed, an earlier day is not')
})

await ok('the lists: a member sees what is waiting for their signature with a button, the Director sees both signatures for each letter and can sign an earlier one', () => {
  assert.match(Rows, /data-letter-sign="waiting"/); assert.match(Rows, /data-letter-sign-open="true"/)
  assert.match(Rows, /data-letter-director-sign-open="true"/)
  assert.match(Rows, /data-letter-acknowledged=/); assert.match(Rows, /data-letter-director-sign=/)
  assert.match(Rows, /startAt=\{startAt\}/)
})

await ok('the server: the email carries the day received and the signatures, and a failed send writes down no day', () => {
  assert.match(Server, /receivedDay\(letter, new Date\(\(deps\.now \|\| Date\.now\)\(\)\)\)/)
  assert.match(Server, /buildLetterFile\(\{ \.\.\.letter, receivedOn \}\)/)
  assert.match(Server, /p_received_on: receivedOn/)
})

await ok('what was not changed: the papers sent through Communications are not signed, and keep their own sign-off', () => {
  const layout = read('src/lib/letterLayout.js')
  assert.match(layout, /const signs = 'directorSignature' in model/)
  assert.match(layout, /\(signs \? 3 : 2\.4\) \* S/, 'the Director\'s gap is as before for every paper that is not a warning letter')
  const comm = read('src/lib/communications.js')
  assert.ok(!/directorSignature|memberSignature|saved_signatures|signature_ok/.test(comm), 'communications know nothing of drawn signatures')
})

await ok('the new suite is part of npm test', () => {
  assert.match(read('package.json'), /node scripts\/test-letter-signatures\.mjs/)
})

console.log(`${n} letter signature checks passed`)
