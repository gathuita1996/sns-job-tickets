// Update 52 added the colour-mode menu and a third mode, Custom mode; Update 53 made Custom mode the default. Update 54 took Custom mode
// out COMPLETELY and made Light mode the default: the modes are Light mode and Dark mode, and a browser that has not been asked starts
// in Light mode.
// Plain logic and plain files only (no browser, no database):
//   1. src/lib/theme.js: the list of modes, the default, what is remembered (a choice, never a guess; a saved "custom" is not a choice any
//      more), what happens when the browser will not remember anything;
//   2. the few lines in index.html that put the mode on the page before it is first drawn, RUN here against every kind of browser
//      (storage that works, that throws, that is blocked; a device set to dark, to light, or that cannot say: it makes no difference)
//      and compared with theme.js, so the two can never disagree (a disagreement is a flash of the wrong colours on every page load);
//   3. src/styles/index.css: every colour name is set in both modes, Light and Dark keep the colours they had, nothing is left of Custom
//      mode (no colours, no curved background, no sign-in curves, no button overrides), and a printout is always the light colours;
//   4. the screens: the header has the mode menu and saves a mode only when one is chosen, the menu has a sun and a moon and nothing
//      else, and no file of the app still knows Custom mode.
// The behaviour of the menu itself (opening, the keys, choosing) is checked in a real browser by the maintainer's UI tests; those are
// not part of the shipped app.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_THEME, THEMES, THEME_STORAGE_KEY, applyTheme, initialTheme, isTheme, readSavedTheme, saveTheme, themeLabel } from '../src/lib/theme.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const here = (p) => fileURLToPath(new URL('../' + p, import.meta.url))
const read = (p) => readFileSync(here(p), 'utf8')

const KEYS = ['light', 'dark']
const GONE = 'custom'                       // the mode that no longer exists (Updates 52 and 53 had it)
const DARK_QUERY = '(prefers-color-scheme: dark)'
const OLD_KEY = 'sns-theme'   // what updates 50 to 52 saved on EVERY visit, chosen or not: it is not read any more

// ---- a browser that can be made to misbehave ---------------------------------------------------------------------------
const memoryStorage = (initial = {}) => {
  const data = { ...initial }
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v) }, removeItem: (k) => { delete data[k] } }
}
const brokenStorage = (what) => ({
  getItem: () => { if (what === 'get' || what === 'both') throw new Error('SecurityError: storage is blocked'); return null },
  setItem: () => { if (what === 'set' || what === 'both') throw new Error('QuotaExceededError'); },
})
const device = (prefersDark) => { const asked = []; const f = (q) => { asked.push(q); return { matches: q === DARK_QUERY ? prefersDark : false } }; f.asked = asked; return f }

// ======================================================================================================================
// 1. The modes (src/lib/theme.js)
// ======================================================================================================================
await ok('there are two modes, with the names the person reads: Light mode and Dark mode; Light mode is the default', () => {
  assert.deepEqual(THEMES.map((t) => t.key), KEYS)
  assert.deepEqual(THEMES.map((t) => t.label), ['Light mode', 'Dark mode'])
  assert.equal(DEFAULT_THEME, 'light')
  assert.ok(isTheme(DEFAULT_THEME), 'the default is one of the modes')
  for (const k of KEYS) assert.equal(themeLabel(k), THEMES.find((t) => t.key === k).label)
  assert.equal(themeLabel('nonsense'), 'Light mode', 'an unknown mode is shown as the default, never as an empty label')
  assert.equal(themeLabel(undefined), 'Light mode')
  assert.equal(themeLabel(GONE), 'Light mode', 'Custom mode is shown as Light mode: it is not a mode any more')
})

await ok('the choice is still saved under the key Update 53 introduced, not the one updates 50 to 52 wrote on every visit', () => {
  assert.equal(THEME_STORAGE_KEY, 'sns-theme-choice')
  assert.notEqual(THEME_STORAGE_KEY, OLD_KEY)
})

await ok('only the two exact names are modes (no other case, no spaces, no look-alikes), and Custom mode is not one', () => {
  for (const k of KEYS) assert.equal(isTheme(k), true, k)
  for (const v of ['', ' ', null, undefined, 0, 1, true, {}, [], ['dark'], 'Light', 'Dark', 'CUSTOM', 'custom', 'Custom mode', ' dark', 'dark ', 'light\n', 'blue', 'auto', 'system', 'null', 'undefined']) assert.equal(isTheme(v), false, JSON.stringify(v))
})

await ok('a saved mode is read back; anything else (a saved "custom" too), or a browser that will not answer, means "nothing saved"', () => {
  for (const k of KEYS) assert.equal(readSavedTheme(memoryStorage({ [THEME_STORAGE_KEY]: k })), k, k)
  assert.equal(readSavedTheme(memoryStorage()), null)
  assert.equal(readSavedTheme(memoryStorage({ [THEME_STORAGE_KEY]: GONE })), null, 'a browser that chose Custom mode while it existed has no choice now')
  assert.equal(readSavedTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'blue' })), null)
  assert.equal(readSavedTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'Dark' })), null)
  assert.equal(readSavedTheme(memoryStorage({ [THEME_STORAGE_KEY]: '' })), null)
  assert.equal(readSavedTheme(memoryStorage({ other: 'dark' })), null, 'only the key sns-theme-choice counts')
  for (const k of [...KEYS, GONE]) assert.equal(readSavedTheme(memoryStorage({ [OLD_KEY]: k })), null, `the earlier key holding "${k}" is not a choice`)
  assert.equal(readSavedTheme(brokenStorage('get')), null)
  assert.equal(readSavedTheme(brokenStorage('both')), null)
  assert.equal(readSavedTheme(null), null)
})

await ok('Light mode is what a browser shows until a mode is chosen: on any device, whatever the earlier versions saved, and for a saved "custom"', () => {
  for (const dark of [true, false]) {
    const asked = device(dark)
    assert.equal(initialTheme({ storage: memoryStorage(), matchMedia: asked }), 'light', `a device set to ${dark ? 'dark' : 'light'}`)
    assert.deepEqual(asked.asked, [], 'the device is not even asked')
  }
  assert.equal(initialTheme({ storage: memoryStorage() }), 'light')
  // what the earlier versions left behind: a mode saved on every visit (the device's guess), which is not a choice
  for (const old of [...KEYS, GONE]) for (const dark of [true, false]) assert.equal(initialTheme({ storage: memoryStorage({ [OLD_KEY]: old }), matchMedia: device(dark) }), 'light', `the earlier key holding "${old}"`)
  // a browser that chose Custom mode (it existed in updates 52 and 53) goes to Light mode, on any device
  for (const dark of [true, false]) assert.equal(initialTheme({ storage: memoryStorage({ [THEME_STORAGE_KEY]: GONE }), matchMedia: device(dark) }), 'light', `a saved custom on a ${dark ? 'dark' : 'light'} device`)
  // saved text that is not a mode is ignored
  for (const v of ['blue', 'Dark', '', 'null', 'Custom mode', 'Custom']) assert.equal(initialTheme({ storage: memoryStorage({ [THEME_STORAGE_KEY]: v }) }), 'light', JSON.stringify(v))
})

await ok('a mode the person chose always wins, on every kind of device, and next to the earlier key', () => {
  for (const saved of KEYS) {
    for (const dark of [true, false]) {
      const asked = device(dark)
      assert.equal(initialTheme({ storage: memoryStorage({ [THEME_STORAGE_KEY]: saved }), matchMedia: asked }), saved, `${saved} on a ${dark ? 'dark' : 'light'} device`)
      assert.deepEqual(asked.asked, [], 'the device is not asked')
    }
  }
  for (const [old, chosen] of [['dark', 'light'], ['light', 'dark'], [GONE, 'light'], [GONE, 'dark']]) assert.equal(initialTheme({ storage: memoryStorage({ [OLD_KEY]: old, [THEME_STORAGE_KEY]: chosen }) }), chosen, `${old} saved earlier, ${chosen} chosen`)
})

await ok('storage that cannot be read, or none at all, gives Light mode and never an error', () => {
  assert.equal(initialTheme({ storage: brokenStorage('get') }), 'light', 'a blocked store')
  assert.equal(initialTheme({ storage: brokenStorage('both') }), 'light')
  assert.equal(initialTheme({ storage: null }), 'light')
  // called with nothing at all in a plain Node (no window, no document): still an answer
  assert.equal(initialTheme(), 'light')
  assert.equal(initialTheme({}), 'light')
})

await ok('a chosen mode is remembered, and only a real mode is (Custom mode cannot be saved any more)', () => {
  for (const k of KEYS) {
    const s = memoryStorage()
    assert.equal(saveTheme(k, s), true, k)
    assert.deepEqual(s.data, { [THEME_STORAGE_KEY]: k }, 'one value, under the key')
    assert.equal(readSavedTheme(s), k)
    // the next visit starts where the person left off, whichever way the device leans
    assert.equal(initialTheme({ storage: s, matchMedia: device(k !== 'dark') }), k)
  }
  for (const v of ['', null, undefined, 'Dark', 'blue', 'light ', 0, {}, ['dark'], GONE, 'Custom mode']) {
    const s = memoryStorage()
    assert.equal(saveTheme(v, s), false, JSON.stringify(v))
    assert.deepEqual(s.data, {}, `${JSON.stringify(v)} is not saved`)
  }
})

await ok('a browser that will not keep the choice just forgets it (the page still changes), with no error', () => {
  assert.equal(saveTheme('dark', brokenStorage('set')), false)
  assert.equal(saveTheme('dark', brokenStorage('both')), false)
  assert.equal(saveTheme('dark', null), false)
})

await ok('choosing a mode puts it on the page as data-theme; anything else (Custom mode too) becomes the default, Light mode; no page at all is fine', () => {
  for (const k of KEYS) {
    const root = { attrs: {}, setAttribute(a, v) { this.attrs[a] = v } }
    assert.equal(applyTheme(k, root), k)
    assert.deepEqual(root.attrs, { 'data-theme': k })
  }
  for (const v of ['', null, undefined, 'Dark', 'blue', 0, {}, GONE, 'Custom mode']) {
    const root = { attrs: {}, setAttribute(a, val) { this.attrs[a] = val } }
    assert.equal(applyTheme(v, root), 'light', JSON.stringify(v))
    assert.deepEqual(root.attrs, { 'data-theme': 'light' }, 'the page is never left with colours that do not exist')
  }
  assert.equal(applyTheme('light', null), 'light')
  assert.equal(applyTheme('dark', null), 'dark')
})

// ======================================================================================================================
// 2. Before the first paint (index.html)
// ======================================================================================================================
const html = read('index.html')
const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'))

await ok('index.html puts the chosen mode on the page from a plain script in the head, before the stylesheet and before the app', () => {
  const scripts = [...head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  assert.equal(scripts.length, 1, 'one inline script in the head')
  assert.equal(scripts[0][1].trim(), '', 'a plain script: no type=module, no defer, no async (those would run after the first paint)')
  const at = (s) => html.indexOf(s)
  assert.ok(at('<script>') > at('<meta charset'), 'after the character set is declared')
  assert.ok(at('<script>') < at('<link'), 'before any stylesheet or font link')
  assert.ok(at('<script>') < at('<body>'), 'before the page body')
  assert.ok(at('<script>') < at('src="/src/main.jsx"'), 'before the app starts')
  const code = scripts[0][2].replace(/^\s*\/\/.*$/gm, '')   // the code, without its comments
  assert.ok(code.includes(`'${THEME_STORAGE_KEY}'`), 'it reads the same key theme.js saves under')
  assert.equal(code.includes(`'${OLD_KEY}'`), false, 'and not the key the earlier versions saved on every visit')
  for (const k of KEYS) assert.ok(code.includes(`'${k}'`), `it knows the mode "${k}"`)
  assert.equal(code.includes(`'${GONE}'`), false, 'and does not know Custom mode')
  assert.ok(code.includes(`'${DEFAULT_THEME}'`), 'and falls back to the default')
  assert.equal(/matchMedia|prefers-color-scheme/.test(code), false, 'it does not ask the device what it prefers')
  assert.ok(code.includes('data-theme'), 'and sets the same attribute')
})

await ok('the page itself starts as Light mode: data-theme="light" is on <html> before any script runs', () => {
  const tag = /<html\b([^>]*)>/.exec(html)
  assert.ok(tag, 'an <html> tag')
  const attr = /\bdata-theme="([^"]*)"/.exec(tag[1])
  assert.ok(attr, 'data-theme is on <html> from the start')
  assert.equal(attr[1], DEFAULT_THEME, 'the same as the default theme.js names')
  assert.equal(attr[1], 'light')
})

// the inline script, run for real
const inlineCode = (/<script\b[^>]*>([\s\S]*?)<\/script>/.exec(head) || [null, ''])[1]
function runInline({ saved, storage, device: dev = 'missing', extra = {} }) {
  const attrs = {}
  let asked = 0
  const sandbox = { document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v } } } }
  sandbox.window = sandbox
  const data = { ...(saved === null || saved === undefined ? {} : { [THEME_STORAGE_KEY]: saved }), ...extra }
  if (storage === 'blocked') Object.defineProperty(sandbox, 'localStorage', { get() { throw new Error('SecurityError: access is denied') } })
  else sandbox.localStorage = { getItem: (key) => { if (storage === 'throws') throw new Error('boom'); return key in data ? data[key] : null } }
  // the device: the lines must never ask it anything
  if (dev !== 'missing') sandbox.matchMedia = (q) => { asked++; if (dev === 'throws') throw new Error('boom'); return { matches: q === DARK_QUERY && dev === 'dark' } }
  vm.runInContext(inlineCode, vm.createContext(sandbox))
  return { mode: attrs['data-theme'], asked, attrs }
}

await ok('the lines in index.html and theme.js give the same mode in every kind of browser (156 combinations), and never ask the device', () => {
  const SAVED = [null, 'light', 'dark', 'custom', '', 'Dark', 'CUSTOM', 'Light mode', ' dark', 'dark ', 'blue', 'auto', 'null', 'undefined', '{"theme":"dark"}']
  let compared = 0
  for (const storage of ['works', 'throws', 'blocked']) {
    for (const dev of ['dark', 'light', 'throws', 'missing']) {
      for (const saved of SAVED) {
        const fake = storage === 'works' ? memoryStorage(saved === null ? {} : { [THEME_STORAGE_KEY]: saved }) : storage === 'throws' ? brokenStorage('get') : null
        const expected = initialTheme({ storage: fake })
        const got = runInline({ saved, storage, device: dev })
        const label = `saved=${JSON.stringify(saved)} storage=${storage} device=${dev}`
        assert.equal(got.mode, expected, label)
        assert.ok(isTheme(got.mode), `${label}: the page is always marked with a real mode`)
        assert.deepEqual(Object.keys(got.attrs), ['data-theme'], label)
        assert.equal(got.asked, 0, `${label}: the device is not asked`)
        compared++
      }
    }
  }
  assert.equal(compared, 3 * 4 * SAVED.length)
  assert.equal(compared, 180)
})

await ok('...a chosen mode wins in the lines that run first; the device and the earlier key decide nothing; a saved "custom" is Light mode', () => {
  for (const k of KEYS) for (const dev of ['dark', 'light', 'throws', 'missing']) assert.equal(runInline({ saved: k, storage: 'works', device: dev }).mode, k, `${k} / ${dev}`)
  for (const dev of ['dark', 'light']) assert.equal(runInline({ saved: null, storage: 'works', device: dev }).mode, 'light', `nothing chosen, a ${dev} device`)
  for (const old of [...KEYS, GONE]) for (const dev of ['dark', 'light']) assert.equal(runInline({ saved: null, storage: 'works', device: dev, extra: { [OLD_KEY]: old } }).mode, 'light', `the earlier key holding ${old}, a ${dev} device`)
  for (const dev of ['dark', 'light']) assert.equal(runInline({ saved: GONE, storage: 'works', device: dev }).mode, 'light', `a saved custom, a ${dev} device`)
  assert.equal(runInline({ saved: 'dark', storage: 'works', device: 'light', extra: { [OLD_KEY]: 'light' } }).mode, 'dark', 'a choice beside the earlier key is the choice')
  assert.equal(runInline({ saved: 'blue', storage: 'blocked', device: 'dark' }).mode, 'light')
})

// ======================================================================================================================
// 3. The colours (src/styles/index.css)
// ======================================================================================================================
const css = read('src/styles/index.css')
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// the text between the braces that open at `from` (nested braces counted)
function braced(text, from) {
  const open = text.indexOf('{', from)
  assert.ok(open >= 0, 'no { after position ' + from)
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return text.slice(open + 1, i)
  }
  return assert.fail('unbalanced braces')
}
// a rule whose selector starts a line: there must be exactly one
function rule(text, selector) {
  const hits = [...text.matchAll(new RegExp('^' + escapeRe(selector) + '\\s*\\{', 'gm'))]
  assert.equal(hits.length, 1, `expected exactly one "${selector} { ... }" at the start of a line, found ${hits.length}`)
  return braced(text, hits[0].index)
}
const tokensOf = (block) => Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()]))

let light = {}
let dark = {}
await ok('the stylesheet has exactly one block of colours for each of the two modes (Light mode is the plain :root)', () => {
  light = tokensOf(rule(css, ':root'))
  dark = tokensOf(rule(css, '[data-theme="dark"]'))
})
const FIXED = '--ink-fixed-dark'
const NAMES = Object.keys(light).filter((k) => k !== FIXED).sort()

await ok('every colour name is set in both modes', () => {
  assert.ok(NAMES.length >= 19, `found only ${NAMES.length} colour names`)
  for (const name of ['--ink', '--ink-soft', '--ink-faint', '--signal', '--signal-deep', '--signal-pale', '--stamp', '--stamp-deep', '--stamp-pale', '--confirmed', '--confirmed-pale', '--danger', '--danger-pale', '--overdue', '--overdue-pale', '--paper', '--card', '--line', '--line-soft']) assert.ok(NAMES.includes(name), name)
  assert.deepEqual(Object.keys(dark).sort(), NAMES, 'Dark mode sets exactly the names Light mode sets')
  for (const [mode, t] of [['light', light], ['dark', dark]]) for (const name of NAMES) assert.match(t[name], /^#[0-9A-Fa-f]{6}$/, `${mode} ${name}: ${t[name]}`)
})

await ok('the one colour that stays the same in every mode (the dark panel and the toasts) is set once, in Light mode, and not changed by Dark mode', () => {
  assert.equal(light[FIXED], '#16232E')
  assert.equal(dark[FIXED], undefined)
  assert.equal((css.match(/--ink-fixed-dark\s*:/g) || []).length, 1, 'declared once anywhere in the stylesheet')
})

// Update 55 added the colours of the three standing chips (good standing, warning, dismissal) on the staff list and in the warning-letter screens: one set for
// each mode, green, yellow and red, each a background, a text colour and a border. They are the only colours added since update 52.
const STANDING_LIGHT = {
  '--standing-green-bg': '#E3F5EA', '--standing-green-fg': '#0E6234', '--standing-green-line': '#7FCF9B',
  '--standing-yellow-bg': '#FFF2B8', '--standing-yellow-fg': '#5E4400', '--standing-yellow-line': '#E0B800',
  '--standing-red-bg': '#FBE0DC', '--standing-red-fg': '#98190C', '--standing-red-line': '#D9594A',
}
const STANDING_DARK = {
  '--standing-green-bg': '#14301F', '--standing-green-fg': '#86E3A8', '--standing-green-line': '#2F7A4C',
  '--standing-yellow-bg': '#3A3210', '--standing-yellow-fg': '#F3D766', '--standing-yellow-line': '#8D7814',
  '--standing-red-bg': '#3F1D19', '--standing-red-fg': '#FFA396', '--standing-red-line': '#9B3A2F',
}
await ok('Light mode and Dark mode keep exactly the colours they had before update 52 (and have only the status colours of update 55 besides)', () => {
  assert.deepEqual(light, {
    '--ink': '#16232E', '--ink-soft': '#4C5F72', '--ink-faint': '#8494A3',
    '--signal': '#1A4C93', '--signal-deep': '#123870', '--signal-pale': '#E7EFFA',
    '--stamp': '#F0781E', '--stamp-deep': '#D1620F', '--stamp-pale': '#FDF1E4',
    '--confirmed': '#1DA851', '--confirmed-pale': '#E6F7EC',
    '--danger': '#B3432F', '--danger-pale': '#FBEAE6',
    '--overdue': '#C0392B', '--overdue-pale': '#FBE4E1',
    '--paper': '#F7F9FC', '--card': '#FFFFFF', '--line': '#E1E7F0', '--line-soft': '#EEF2F8',
    '--ink-fixed-dark': '#16232E',
    ...STANDING_LIGHT,
  })
  assert.deepEqual(dark, {
    '--ink': '#EDF1F5', '--ink-soft': '#A3B1BE', '--ink-faint': '#667482',
    '--signal': '#3D7DCC', '--signal-deep': '#6FA3E0', '--signal-pale': '#1C2E45',
    '--stamp': '#F5904A', '--stamp-deep': '#FBB27D', '--stamp-pale': '#3A2A18',
    '--confirmed': '#34C874', '--confirmed-pale': '#163825',
    '--danger': '#E17A63', '--danger-pale': '#3D211C',
    '--overdue': '#E0584A', '--overdue-pale': '#3D1E1A',
    '--paper': '#10161D', '--card': '#1A222B', '--line': '#2B3542', '--line-soft': '#222A34',
    ...STANDING_DARK,
  })
})

await ok('nothing is left of Custom mode in the stylesheet: no colours, no curved background, no sign-in curves, no button overrides', () => {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '')                  // the rules, without their comments
  assert.equal(/data-theme="custom"/.test(css), false, 'no rule is keyed to the custom mode')
  assert.equal(/custom mode/i.test(css), false, 'and no comment speaks of it')
  assert.equal(/body::before/.test(code), false, 'the curved page background is gone')
  assert.equal(/%23152940|%23343339|#152940|#343339/i.test(css), false, 'and so are the two curve colours')
  assert.equal(/sns-auth-curve/.test(css), false, 'the sign-in curves are not styled by any rule')
  assert.equal(/color-scheme/.test(code), false, 'no colour-scheme override')
  assert.equal(/@media screen/.test(code), false, 'no screen-only block is left (it held only the Custom mode background)')
  assert.equal(/#16232E/i.test(code.replace(/--ink: #16232E|--ink-fixed-dark: #16232E/gi, '')), false, 'the navy appears only where it always did: the ink colour and the fixed dark colour')
})

await ok('every data-theme in the stylesheet is a real mode; Dark has its colours, and Light mode is the plain :root', () => {
  const used = new Set([...css.matchAll(/data-theme="([^"]*)"/g)].map((m) => m[1]))
  for (const u of used) assert.ok(KEYS.includes(u), `the stylesheet styles a mode that does not exist: "${u}"`)
  assert.ok(used.has('dark'), 'no colours for the mode "dark"')
  assert.equal(css.includes('data-theme="light"'), false, 'Light mode is the plain :root colours; nothing is keyed to data-theme="light"')
})

await ok('a printout is always the light colours, whichever mode is on the screen, and never carries the mode menu', () => {
  const at = css.indexOf(':root[data-theme="dark"] {')
  assert.ok(at > 0, 'a print rule for Dark mode')
  assert.equal(css.indexOf(':root[data-theme="dark"] {', at + 1), -1, 'one print rule')
  assert.equal(css.includes(':root[data-theme="dark"], '), false, 'and it is for Dark mode alone')
  const printTokens = tokensOf(braced(css, at))
  const expected = Object.fromEntries(NAMES.map((k) => [k, light[k]]))
  assert.deepEqual(printTokens, expected, 'in print, every colour name is the Light mode colour')
  // that rule sits inside @media print
  const printAt = css.lastIndexOf('@media print', at)
  assert.ok(printAt >= 0 && braced(css, printAt).includes(':root[data-theme="dark"] {'))
  assert.match(braced(css, printAt), /\.sns-theme-menu \{ display: none !important; \}/)
})

await ok('the menu in the header keeps its rules (it is still a menu of two modes)', () => {
  for (const sel of ['.sns-theme-menu', '.sns-theme-option', '.sns-theme-option:hover, .sns-theme-option:focus-visible', '.sns-theme-option.active', '.sns-theme-option .sns-theme-check']) assert.ok(css.includes(sel + ' {'), sel)
})

// ======================================================================================================================
// 4. The screens
// ======================================================================================================================
await ok('the header has the mode menu, and the menu is built from the one list of modes', () => {
  const header = read('src/components/Header.jsx')
  assert.match(header, /import ThemeMenu from '\.\/ThemeMenu'/)
  assert.match(header, /<ThemeMenu theme=\{theme\} onChange=\{chooseTheme\} \/>/)
  assert.match(header, /import \{ applyTheme, initialTheme, saveTheme \} from '\.\.\/lib\/theme'/)
  assert.match(header, /useState\(\(\) => initialTheme\(\)\)/)
  // Only a CHOICE is saved. The effect puts the mode on the page and saves nothing (a browser that has only opened the app must keep
  // following the default); the save is in the handler the menu calls.
  assert.match(header, /useEffect\(\(\) => \{ applyTheme\(theme\) \}, \[theme\]\)/)
  assert.match(header, /const choose = \(next\) => \{ setTheme\(next\); saveTheme\(next\) \}/)
  const headerCode = header.replace(/^\s*\/\/.*$/gm, '')
  assert.equal((headerCode.match(/saveTheme\(/g) || []).length, 1, 'saveTheme is called in one place only: when a mode is chosen')
  assert.equal(/saveTheme\(theme\)/.test(headerCode), false, 'opening the app (the mode in use) is never saved')
  assert.equal(/\buseEffect\([^)]*saveTheme/.test(headerCode), false, 'no effect saves the mode')
  assert.equal(/\b(Moon|Sun|Palette)\b/.test(header), false, 'the header holds no mode icon of its own')
  const menu = read('src/components/ThemeMenu.jsx')
  assert.match(menu, /import \{ DEFAULT_THEME, THEMES, themeLabel \} from '\.\.\/lib\/theme'/)
  assert.match(menu, /const CurrentIcon = ICONS\[theme\] \|\| ICONS\[DEFAULT_THEME\]/, 'a mode it does not know gets the default\'s icon, so the label and the icon always agree')
  assert.match(menu, /THEMES\.map\(/, 'one entry per mode in the list')
  const icons = /const ICONS = \{([^}]*)\}/.exec(menu)
  assert.ok(icons, 'an icon for each mode')
  for (const k of KEYS) assert.match(icons[1], new RegExp(`\\b${k}:`), `an icon for "${k}"`)
  assert.equal(new RegExp(`\\b${GONE}:`).test(icons[1]), false, 'no icon for Custom mode')
  assert.match(icons[1], /light: Sun, dark: Moon/, 'a sun and a moon')
  assert.equal(/Palette/.test(menu), false, 'the palette icon is not used any more')
  const menuCode = menu.replace(/^\s*\/\/.*$/gm, '')
  for (const label of ['Light mode', 'Dark mode', 'Custom mode']) assert.equal(menuCode.includes(label), false, `"${label}" comes from theme.js, not from the menu's code`)
  // what a screen reader and the keyboard get
  for (const needle of ['role="menu"', 'role="menuitemradio"', 'aria-checked={on}', 'aria-haspopup="menu"', 'aria-expanded={open}', "e.key === 'Escape'", "'ArrowDown'", "'ArrowUp'", "'Home'", "'End'", 'data-testid="theme-button"', 'data-theme-choice={t.key}']) assert.ok(menu.includes(needle), needle)
})

await ok('the sign-in page keeps its two decorative curves as they always were (the same shapes and fills), without any class for a mode to restyle', () => {
  const auth = read('src/components/Auth.jsx')
  assert.equal(/sns-auth-curve/.test(auth), false, 'no class names for Custom mode to hook on')
  assert.equal(/Custom mode/.test(auth), false)
  assert.match(auth, /<path d="M400,120 C300,180 340,300 250,400 L400,400 Z" fill="var\(--signal-deep\)" opacity="0.55" \/>/)
  assert.match(auth, /<path d="M400,220 C330,260 360,330 300,400 L400,400 Z" fill="var\(--stamp\)" opacity="0.28" \/>/)
  assert.match(auth, /background: 'var\(--ink-fixed-dark\)'/, 'the panel is the fixed navy')
})

function walk(dir) {
  const out = []
  for (const name of readdirSync(here(dir))) {
    const rel = dir + '/' + name
    if (statSync(here(rel)).isDirectory()) out.push(...walk(rel))
    else if (/\.(jsx?|css|html|mjs)$/.test(name)) out.push(rel)
  }
  return out
}

// what the person or the browser can reach: the code, the styles and the page, without the comments (a comment may tell the history
// of a file, "Custom mode was taken out in Update 54"; it changes nothing on the screen)
const withoutComments = (text) => text
  .replace(/\/\*[\s\S]*?\*\//g, '')          // /* ... */ (also the inside of {/* ... */})
  .replace(/<!--[\s\S]*?-->/g, '')             // <!-- ... -->
  .replace(/^\s*\/\/.*$/gm, '')                // whole-line // comments
  .replace(/\s\/\/\s.*$/gm, '')                // trailing  // comments

await ok('no file of the app still knows Custom mode (code, styles, page): no mode, no colours, no label, no icon, no class', () => {
  const files = [...walk('src'), 'index.html']
  assert.ok(files.length > 50, 'looked at every source file')
  const needles = [/Custom mode/i, /data-theme="custom"/, /data-theme='custom'/, /'custom'/, /"custom"/, /\bPalette\b/, /lucide-palette/, /sns-auth-curve/]
  for (const f of files) {
    const text = withoutComments(read(f))
    for (const re of needles) assert.equal(re.test(text), false, `${f} still knows Custom mode (${re})`)
  }
  // and the comment stripper really strips (otherwise the check above would be passing for the wrong reason)
  assert.equal(withoutComments("a // Custom mode\n// 'custom'\n/* \"custom\" */ b <!-- Custom mode -->").replace(/\s+/g, ' ').trim(), 'a b')
  assert.equal(withoutComments("const u = 'https://example.com/x'").includes('https://example.com/x'), true, 'a web address in a string stays')
})

await ok('the test chain runs this file, and the guide says Light mode is the default and where the modes are', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.scripts.test, /node scripts\/test-theme\.mjs/)
  const readme = read('README.md')
  assert.match(readme, /theme\.js/)
  assert.match(readme, /ThemeMenu\.jsx/)
  assert.match(readme, /## Update 54/)
  assert.match(readme, /Custom mode is gone/, 'update 54 says it is gone')
  assert.match(readme, /Light mode is the default/, 'and what the default is')
  assert.ok(readme.includes(THEME_STORAGE_KEY), 'and the name the choice is kept under')
  assert.match(readme, /Only a mode someone chooses is remembered/)
})

console.log(`\n${n} colour-mode checks passed`)
