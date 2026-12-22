// Saving and printing a PDF file from the browser (the letter window and the receipt use them).
export function saveBytes(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url; a.download = fileName; a.rel = 'noopener'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}

// printing the PDF itself: it is loaded in a hidden frame and that frame is printed; where the browser will not (some phones), the file is saved instead
export function printBytes(bytes, fileName) {
  let url = ''
  try {
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
    const frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    frame.onload = () => {
      try { frame.contentWindow.focus(); frame.contentWindow.print() } catch { saveBytes(bytes, fileName) }
      setTimeout(() => { frame.remove(); URL.revokeObjectURL(url) }, 60000)
    }
    frame.src = url
    document.body.appendChild(frame)
  } catch { saveBytes(bytes, fileName) }
}
