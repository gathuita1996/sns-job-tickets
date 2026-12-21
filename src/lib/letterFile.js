// A warning letter as a PDF file. The same code makes the file the member downloads from the portal, the page the Director previews, and the file
// that is attached to the email (the server calls it too), so they are always identical.
//   letter: a letter as the app reads it (mapWarningLetter)
import { composeLetter } from './warningLetter.js'
import { fitLetter } from './letterLayout.js'
import { buildLetterPdf } from './letterPdf.js'
import { COMPANY } from './codeOfConduct.js'

// the words and the page: { model, layout } (layout.size is the text size that makes it fit on one page)
export function prepareLetter(letter, options) {
  const model = composeLetter(letter, options)
  return { model, layout: fitLetter(model) }
}

// -> { bytes, fileName, size, fits, comfortable, model }
export function buildLetterFile(letter, prepared = prepareLetter(letter)) {
  const { model, layout } = prepared
  const issued = letter.issuedAt ? new Date(letter.issuedAt) : new Date(`${letter.letterDate}T09:00:00Z`)
  const bytes = buildLetterPdf(layout.items, {
    title: `Warning letter ${model.ref}`,
    author: COMPANY.name,
    subject: model.subject,
    createdAt: Number.isNaN(issued.getTime()) ? new Date() : issued,
  })
  return { bytes, fileName: model.fileName, size: layout.size, fits: layout.fits, comfortable: layout.comfortable, model }
}
