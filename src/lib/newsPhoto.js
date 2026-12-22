// The photo on a piece of news (Update 57). An admin can add one picture to a news post; it is optional.
//
// Whatever the phone camera made is opened in the browser, drawn on a white page (a PNG with see-through parts keeps a clean background), shrunk so that its longest side
// is at most 1280 pixels and saved again as a JPEG, trying a lower quality (and then a smaller size) until the picture is small enough. So a 6 MB photo becomes a picture of
// about 100-300 KB, the post stays quick to open, and the database keeps it with the post (supabase/update-57-migration.sql: communication_photos). The picture travels as
// text ("data:image/jpeg;base64,..."), which is also how it is shown again.
//
// Everything that is plain logic is here so that it can be tested without a screen: the file check, the size, the steps tried, and the check of the finished picture. The
// database has the same rules in communication_photo_problem; the tests compare the two.
export const PHOTO_MAX_INPUT = 15 * 1024 * 1024        // the photo as it comes from the camera, in bytes
export const PHOTO_MAX_SIDE = 1280                      // the longest side of the picture that is kept, in pixels
export const PHOTO_TARGET_BYTES = 300000                // what the picture is shrunk to
export const PHOTO_MAX_BYTES = 400000                   // the most the database accepts (the picture itself, not the text it travels as)
export const PHOTO_PREFIX = 'data:image/jpeg;base64,'
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp'
// the most characters the text of a picture can have: 4 characters for every 3 bytes, rounded up
export const PHOTO_MAX_CHARS = Math.ceil(PHOTO_MAX_BYTES / 3) * 4
// what is tried, one after another, until the picture is small enough: [how big compared with the biggest size allowed, JPEG quality]
export const PHOTO_ATTEMPTS = [[1, 0.85], [1, 0.75], [1, 0.65], [0.85, 0.7], [0.7, 0.7], [0.55, 0.65], [0.4, 0.6]]

// the photo as a file picked on the screen -> a sentence when it cannot be used, otherwise null
export function validatePhotoFile(file) {
  if (!file) return 'Choose a photo.'
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type || '')) return 'Use a JPG, PNG or WebP photo.'
  if (file.size > PHOTO_MAX_INPUT) return `That photo is too large. Choose one under ${PHOTO_MAX_INPUT / 1024 / 1024} MB.`
  return null
}

// a width and a height -> the same shape, no side longer than maxSide (never made bigger)
export function fitSize(width, height, maxSide = PHOTO_MAX_SIDE) {
  const w = Math.max(1, Math.round(Number(width) || 1)), h = Math.max(1, Math.round(Number(height) || 1))
  const longest = Math.max(w, h)
  if (longest <= maxSide) return { width: w, height: h }
  const k = maxSide / longest
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

// the picture inside "data:image/jpeg;base64,..." -> how many bytes it is (0 when the text is not such a picture)
export function photoBytes(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PHOTO_PREFIX)) return 0
  const b64 = dataUrl.slice(PHOTO_PREFIX.length)
  if (b64.length === 0 || b64.length % 4 !== 0 || !BASE64.test(b64)) return 0
  return (b64.length / 4) * 3 - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0)
}

const bytesOf = (b64) => { const raw = atob(b64); return Array.from(raw, (c) => c.charCodeAt(0)) }

// A finished picture -> '' when the database will keep it, otherwise the sentence to show. The same rules as communication_photo_problem in the database: a JPEG (it starts
// FF D8 FF and ends FF D9), written as plain base64 text, no bigger than PHOTO_MAX_BYTES.
export function photoProblem(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PHOTO_PREFIX)) return 'The photo must be a JPEG picture.'
  const b64 = dataUrl.slice(PHOTO_PREFIX.length)
  if (b64.length > PHOTO_MAX_CHARS) return `The photo is too large (${Math.round(PHOTO_MAX_BYTES / 1000)} KB at most). Choose a smaller picture.`
  if (b64.length < 8 || b64.length % 4 !== 0 || !BASE64.test(b64)) return 'The photo is not a picture that can be kept. Choose it again.'
  const n = photoBytes(dataUrl)
  const head = bytesOf(b64.slice(0, 4)), tail = bytesOf(b64.slice(-8))
  if (n < 100 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff || tail[tail.length - 2] !== 0xff || tail[tail.length - 1] !== 0xd9) return 'The photo is not a picture that can be kept. Choose it again.'
  if (n > PHOTO_MAX_BYTES) return `The photo is too large (${Math.round(PHOTO_MAX_BYTES / 1000)} KB at most). Choose a smaller picture.`
  return ''
}

// ---- opening a photo in the browser ---------------------------------------------------------------------------------------------------------------------------
// -> { width, height, encode(width, height, quality) -> "data:image/jpeg;base64,...", close() }
export async function openInBrowser(file) {
  const bitmap = await createImageBitmap(file)
  return {
    width: bitmap.width,
    height: bitmap.height,
    encode(width, height, quality) {
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height)
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(bitmap, 0, 0, width, height)
      return canvas.toDataURL('image/jpeg', quality)
    },
    close() { if (bitmap.close) bitmap.close() },
  }
}

// The photo the person picked -> the picture to keep: "data:image/jpeg;base64,..." no bigger than PHOTO_TARGET_BYTES. Throws an Error whose message is for the person.
//   open  how a file is opened (the browser's by default; the tests give their own)
export async function processPhoto(file, { open = openInBrowser } = {}) {
  const problem = validatePhotoFile(file)
  if (problem) throw new Error(problem)
  let image
  try { image = await open(file) } catch { throw new Error('That photo could not be opened. Try another one.') }
  try {
    const base = fitSize(image.width, image.height)
    for (const [scale, quality] of PHOTO_ATTEMPTS) {
      const w = Math.max(1, Math.round(base.width * scale)), h = Math.max(1, Math.round(base.height * scale))
      let url = ''
      try { url = image.encode(w, h, quality) } catch { url = '' }
      if (url && !photoProblem(url) && photoBytes(url) <= PHOTO_TARGET_BYTES) return url
    }
  } finally {
    if (image && image.close) image.close()
  }
  throw new Error('That photo could not be made small enough. Try another one.')
}
