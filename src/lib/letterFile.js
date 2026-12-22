// A letter as a PDF file. The same code makes the file the member downloads from the portal, the pages the Director previews, and the file that is
// attached to the email (the server calls it too), so they are always identical.
//   letter: a warning letter as the app reads it (mapWarningLetter)         model: any paper's words (composeLetter, composeCommunication)
// Update 56: the new letterhead and as many pages as the words need (letterLayout.js); the same builder serves every kind of paper.
import { composeLetter } from './warningLetter.js'
import { KIND_LABEL, composeCommunication } from './communications.js'
import { WARNING_LETTER_MAX_PAGES, fitDocument } from './letterLayout.js'
import { buildLetterPdf } from './letterPdf.js'
import { COMPANY } from './codeOfConduct.js'

// the words and the pages: { model, layout }
//   layout: { pages, pageCount, size (the text size in points), fits (false when it would need more than maxPages), fewest, shrunk, maxPages }
//   maxPages: the most pages the paper may take (without it, the limit of every other paper, MAX_PAGES)
export function prepareDocument(model, { maxPages } = {}) {
  return { model, layout: fitDocument(model, { maxPages }) }
}
// a warning letter takes two pages at the most (Update 57)
export function prepareLetter(letter, options) {
  return prepareDocument(composeLetter(letter, options), { maxPages: WARNING_LETTER_MAX_PAGES })
}
export function prepareCommunication(comm, options) {
  return prepareDocument(composeCommunication(comm, options))
}

const createdOn = (issuedAt, dayKey) => {
  const at = issuedAt ? new Date(issuedAt) : new Date(`${dayKey}T09:00:00Z`)
  return Number.isNaN(at.getTime()) ? new Date() : at
}

// any paper -> { bytes, fileName, size, pageCount, fits, shrunk, model }
//   title: the PDF's title      createdAt: when it was issued (a Date, or what new Date() reads)
export function buildDocumentFile(model, { title, subject, createdAt } = {}, prepared = prepareDocument(model)) {
  const { layout } = prepared
  const bytes = buildLetterPdf(layout.pages, {
    title: title || model.subject || 'Letter',
    author: COMPANY.name,
    subject: subject || model.subject || '',
    createdAt: createdAt || new Date(),
  })
  return { bytes, fileName: model.fileName, size: layout.size, pageCount: layout.pageCount, fits: layout.fits, shrunk: layout.shrunk, model }
}

// a warning letter -> { bytes, fileName, size, pageCount, fits, shrunk, model }
export function buildLetterFile(letter, prepared = prepareLetter(letter)) {
  const { model } = prepared
  return buildDocumentFile(model, { title: `Warning letter ${model.ref}`, createdAt: createdOn(letter.issuedAt, letter.letterDate) }, prepared)
}

// a paper sent through Communications (an official letter, memo, notice, circular, directive or other document) -> the same as above
export function buildCommunicationFile(comm, prepared = prepareCommunication(comm)) {
  const { model } = prepared
  return buildDocumentFile(model, { title: `${KIND_LABEL[comm.kind]} ${model.ref}`, subject: comm.title, createdAt: createdOn(comm.issuedAt, comm.letterDate) }, prepared)
}
