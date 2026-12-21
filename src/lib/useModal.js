import { useEffect, useRef } from 'react'

// The keyboard side of a pop-up window (used by the warning-letter form and the letter viewer):
//   - when it opens, the cursor moves into it (onto `initialFocus(root)` if given, else the first button or field);
//   - Tab and Shift+Tab stay inside it, also when a click on plain text has left the cursor on the page behind;
//   - Escape calls `onEscape` (only the window on top reacts, when two are open);
//   - when it closes, the cursor goes back to the button that opened it (if that button is still on the page).
export const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

const openWindows = []

export function focusableIn(root) {
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0)
}

export function useModal(rootRef, { onEscape, initialFocus } = {}) {
  const latest = useRef({ onEscape, initialFocus })
  latest.current = { onEscape, initialFocus }

  useEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    const opener = document.activeElement
    openWindows.push(root)
    const wanted = latest.current.initialFocus ? latest.current.initialFocus(root) : null
    const start = wanted || focusableIn(root)[0]
    if (start && typeof start.focus === 'function') start.focus()

    const onKey = (e) => {
      if (openWindows[openWindows.length - 1] !== root) return
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        e.stopPropagation()
        if (latest.current.onEscape) latest.current.onEscape()
        return
      }
      if (e.key !== 'Tab') return
      const nodes = focusableIn(root)
      if (nodes.length === 0) { e.preventDefault(); return }
      const at = document.activeElement
      if (!root.contains(at)) { e.preventDefault(); nodes[e.shiftKey ? nodes.length - 1 : 0].focus(); return }
      if (e.shiftKey && at === nodes[0]) { e.preventDefault(); nodes[nodes.length - 1].focus() }
      else if (!e.shiftKey && at === nodes[nodes.length - 1]) { e.preventDefault(); nodes[0].focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      const index = openWindows.lastIndexOf(root)
      if (index >= 0) openWindows.splice(index, 1)
      if (opener && opener.isConnected && typeof opener.focus === 'function') opener.focus()
    }
  }, [rootRef])
}
