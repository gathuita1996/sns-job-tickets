// Emails a warning letter to its member. Called by the app (the Director's "Send the email again", and once when a letter is issued) at
// /.netlify/functions/warning-letter-email. All the work is in ../lib/warningLetterEmail.mjs; this file only hands it the real environment
// and the real network. The settings it needs are the ones of the late-payment email (EMAIL-ALERT-SETUP.md).
import { handleLetterEmail } from '../lib/warningLetterEmail.mjs'

export default async (request) => handleLetterEmail(request, { env: process.env, fetch: globalThis.fetch })
