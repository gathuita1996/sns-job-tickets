// The colour modes: Light mode and Dark mode, and Light mode is the DEFAULT, the one everybody sees until they choose another from the
// menu. (Update 52 added a third, "Custom mode", and Update 53 made it the default; Update 54 took it out again, completely, and made
// Light mode the default.)
//
// This is the ONE list of the modes, and what is saved and put on the page:
//   * only a mode the person CHOOSES from the menu is kept, in this browser (localStorage, 'sns-theme-choice'), so it is remembered on
//     this phone or computer. Opening the app saves nothing, and the device's own light / dark setting decides nothing: a browser
//     that has never been asked starts in Light mode;
//   * a browser that saved "custom" (somebody chose Custom mode while it existed) is not a choice any more: it starts in Light mode, and
//     the person can pick Dark mode from the menu if they want it;
//   * the key the first two versions used ('sns-theme') is not read any more. Update 52 wrote the mode on EVERY visit, chosen or not,
//     so what that key holds is the device's guess and not a choice;
//   * it is put on the page as data-theme on <html>. The colours themselves are in src/styles/index.css (the plain :root is Light mode,
//     [data-theme="dark"] is Dark mode).
// index.html carries a few lines that do the same thing before the first paint (and has data-theme="light" on <html> to begin with),
// so the mode never flashes the wrong colours. A test fails if they ever disagree with this file.
//
// Nothing here can throw: a private window, or a browser that blocks storage, simply forgets the choice when it is closed.

export const THEME_STORAGE_KEY = 'sns-theme-choice'
export const DEFAULT_THEME = 'light'

// key: what is saved and what data-theme says; label: what the person reads. The menu lists them in this order.
export const THEMES = [
  { key: 'light', label: 'Light mode' },
  { key: 'dark', label: 'Dark mode' },
]

export const isTheme = (value) => THEMES.some((t) => t.key === value)
export const themeLabel = (key) => (THEMES.find((t) => t.key === key) || THEMES.find((t) => t.key === DEFAULT_THEME)).label

const browserStorage = () => { try { return window.localStorage } catch { return null } }

// The mode this browser saved (one the person chose), or null (nothing saved, something that is not a mode, or storage that cannot
// be read).
export function readSavedTheme(storage = browserStorage()) {
  try {
    const value = storage ? storage.getItem(THEME_STORAGE_KEY) : null
    return isTheme(value) ? value : null
  } catch { return null }
}

// The mode to start in: the one the person chose, and otherwise Light mode. Nothing else is asked (not the device's setting).
export function initialTheme({ storage = browserStorage() } = {}) {
  return readSavedTheme(storage) || DEFAULT_THEME
}

// Remember the mode the person chose. Returns false when the browser would not keep it (the page still shows it until it is closed).
export function saveTheme(theme, storage = browserStorage()) {
  if (!isTheme(theme)) return false
  try { if (!storage) return false; storage.setItem(THEME_STORAGE_KEY, theme); return true } catch { return false }
}

// Put the mode on the page. Anything that is not a mode becomes the default, so the page is never left with colours that do not exist.
export function applyTheme(theme, root = typeof document !== 'undefined' ? document.documentElement : null) {
  const key = isTheme(theme) ? theme : DEFAULT_THEME
  if (root) root.setAttribute('data-theme', key)
  return key
}
