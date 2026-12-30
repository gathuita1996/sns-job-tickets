// The sentences at the top of an open letter that say where it stands for signing (Update 59), for the person looking at it.
//   isMember    the person is the one the letter is for        isDirector   the person is the Director
// -> a list of { key, tone, text, go }   tone: 'wait' (something is still to be signed) or 'done'      go: true when the sentence is of a signature that
// the person can put on the letter themselves, so the screen offers a button that takes them to the signing box
import { firstNameOf, longDate, signingStatus } from './warningLetter.js'
import { eatDateKey } from './eat.js'

export function signingNotes(letter, { isMember = false, isDirector = false } = {}) {
  if (!letter) return []
  const st = signingStatus(letter)
  const withdrawn = Boolean(letter.withdrawnAt)
  const notes = []
  if (isMember) {
    if (st.needsMember) notes.push({ key: 'member-waiting', tone: 'wait', go: true, text: 'Your signature is needed on this letter. Read it, then sign below it.' })
    else if (st.acknowledged) notes.push({ key: 'member-done', tone: 'done', go: false, text: `You signed this letter on ${longDate(st.acknowledgedOn)}. You received it on ${longDate(st.receivedOn)}.` })
  }
  if (isDirector) {
    const first = firstNameOf(letter.memberName) || 'The member'
    if (st.needsDirector) notes.push({ key: 'director-waiting', tone: 'wait', go: true, text: 'This letter does not have your signature yet. Sign it below the letter.' })
    else if (st.directorSigned) {
      const when = letter.directorSignedAt && !Number.isNaN(new Date(letter.directorSignedAt).getTime()) ? ` on ${longDate(eatDateKey(new Date(letter.directorSignedAt)))}` : ''
      notes.push({ key: 'director-done', tone: 'done', go: false, text: `Signed by the Director${when}.` })
    }
    if (st.acknowledged) notes.push({ key: 'member-ack', tone: 'done', go: false, text: `${first} acknowledged the letter on ${longDate(st.acknowledgedOn)} (received on ${longDate(st.receivedOn)}).` })
    else if (!withdrawn) notes.push({ key: 'member-waiting-for', tone: 'wait', go: false, text: `${first} has not signed the acknowledgement yet.` })
  }
  return notes
}
