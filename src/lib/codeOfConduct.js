// Update 54: the Swahili Net Solution Code of Conduct, and the rules for signing it.
//
// The text is DATA (below), so the screen, the printout and the tests all read the same words. It is the text of the company's own
// document, SNS_Code_of_Conduct.pdf, dated 11th December 2026, word for word.
//
// A version of the Code never changes once people have signed it: a signed copy shows the text of the version that was signed
// (code_version in the database is that version's date). To change the wording, ADD a new version to CODE_VERSIONS, make it the
// CURRENT_CODE_VERSION and keep the old one: everybody then sees the new version as "not signed yet", and the old signed copies still
// open with their own text. A test fails if the words of a version are edited.
//
// What a block is:
//   { t: 'p',   text }            a paragraph
//   { t: 'sub', text }            a bold sub-heading inside a section ("Network security and access")
//   { t: 'ul',  items: [...] }    a bulleted list
//   { t: 'ol',  items: [...] }    a numbered list
// An item is a string, or { lead, text }: a bold lead and the rest of the sentence ("Integrity:" + "We are honest ...").
import { DEPARTMENTS } from './helpers.js'
import { eatDateKey, formatEatDateTimeComma } from './eat.js'

export const COMPANY = {
  name: 'Swahili Net Solution',
  location: 'Ukunda, Kenya',
  email: 'swahilinet25@gmail.com',
  phones: ['0119 995 491', '0710 995 041'],
  website: 'swahilinetsolution.co.ke',
  tagline: { blue: 'Fast. Reliable.', orange: 'Always Connected.' },
  footerLine: 'Ukunda, Kenya | 0119 995 491 (Call / WhatsApp) | swahilinet25@gmail.com',
}

const V2026_12_11 = {
  version: '2026-12-11',
  dateLabel: '11th December 2026',
  title: 'Swahili Net Solution – Code of Conduct',
  subtitle: 'Applies to all staff in the Technical Department and the Sales & Marketing Department',
  sections: [
    { n: 1, heading: 'Purpose', blocks: [
      { t: 'p', text: 'This Code of Conduct sets out the standards of behaviour expected from everyone at Swahili Net Solution. We provide hotspot and PPPoE internet to homes and businesses, and our customers trust us with their connectivity and their information. Our reputation depends on how every one of us works, together and individually.' },
    ] },
    { n: 2, heading: 'Scope', blocks: [
      { t: 'p', text: 'This Code applies to all employees, interns, contractors and agents, in both departments, whether in the office, in the field, on customer premises, on calls, or online.' },
    ] },
    { n: 3, heading: 'Our Core Values', blocks: [
      { t: 'ul', items: [
        { lead: 'Integrity:', text: 'We are honest with customers, colleagues and the company.' },
        { lead: 'Reliability:', text: 'We do what we promise, when we promise it.' },
        { lead: 'Respect:', text: 'We treat everyone with courtesy and dignity.' },
        { lead: 'Teamwork:', text: 'Technical and Sales & Marketing succeed only when we work as one team.' },
        { lead: 'Accountability:', text: 'We own our actions, our mistakes and our results.' },
        { lead: 'Customer First:', text: "Every decision considers the customer's experience." },
      ] },
    ] },
    { n: 4, heading: 'General Conduct for All Staff', blocks: [
      { t: 'ol', items: [
        'Report to work on time, dressed neatly, and wear company ID when meeting customers.',
        'Be polite and professional in person, by phone, on WhatsApp and by email.',
        'Do not discriminate against or harass anyone based on gender, tribe, religion, age, disability, or any other personal characteristic.',
        'Do not come to work under the influence of alcohol or drugs.',
        'Use company vehicles, equipment, airtime, data and tools only for company business.',
        'Keep workplace disagreements respectful and resolve them through your supervisor, not in front of customers.',
        "Protect the company's name. Do not post negative or confidential company matters on social media.",
      ] },
    ] },
    { n: 5, heading: 'Customer Interaction', blocks: [
      { t: 'ul', items: [
        'Greet customers promptly and listen before responding.',
        'Give honest answers. If you do not know, say so and find out.',
        'Never argue with, insult or shout at a customer.',
        'Follow up on every complaint until it is resolved or properly escalated.',
        'Never ask customers for personal favours, tips or payments outside official channels.',
      ] },
    ] },
    { n: 6, heading: 'Data Protection and Confidentiality', blocks: [
      { t: 'ul', items: [
        'Customer information (names, phone numbers, locations, PPPoE credentials, usage and payment records) is confidential and handled in line with the Kenya Data Protection Act, 2019.',
        'Access customer data only when your job requires it.',
        'Do not share customer data, network details or company records with outsiders, competitors or on personal social media groups.',
        'Do not copy customer data to personal devices or accounts.',
        'Confidentiality continues after you leave the company.',
      ] },
    ] },
    { n: 7, heading: 'Technical Department Standards', blocks: [
      { t: 'sub', text: 'Network security and access' },
      { t: 'ul', items: [
        'Use only the access you are authorised for. Never share admin passwords for routers, MikroTik devices, servers or billing systems.',
        "Never view, browse or interfere with customers' traffic or private data without authorisation.",
        'Do not create hidden accounts, backdoors or unauthorised bandwidth or speed changes.',
        'Do not give free or discounted service to anyone without written management approval.',
      ] },
      { t: 'sub', text: 'Quality of work' },
      { t: 'ul', items: [
        'Plan and document configuration changes. Schedule risky changes outside peak hours and inform affected staff and customers in advance.',
        'Keep accurate records: installations, faults, equipment issued, job cards and network changes.',
        'Install and repair to company standards, with neat cabling and secure equipment.',
        'Respond to faults within agreed service times and update the customer if there is a delay.',
      ] },
      { t: 'sub', text: 'Equipment and safety' },
      { t: 'ul', items: [
        'Account for all equipment (routers, ONUs, antennas, cables). Report loss or damage immediately.',
        'Follow safety rules when working at heights, on masts and rooftops, near power lines or with electrical equipment. Use protective gear and never work unsafely to save time.',
        'Never sell, lend or remove company equipment for personal use.',
      ] },
    ] },
    { n: 8, heading: 'Sales & Marketing Standards', blocks: [
      { t: 'sub', text: 'Honest selling' },
      { t: 'ul', items: [
        'Give accurate information on packages, speeds, prices, coverage and installation timelines. Do not exaggerate or make promises the technical team cannot deliver.',
        'Confirm coverage and feasibility with the Technical Department before promising installation.',
        'Explain terms, fees and payment conditions clearly before the customer signs up.',
        'Do not pressure, mislead or take advantage of customers.',
      ] },
      { t: 'sub', text: 'Fair marketing' },
      { t: 'ul', items: [
        'All adverts, promotions and offers must be truthful and approved by management.',
        'Do not make false or damaging statements about competitors.',
        "Respect customers' preferences on messages. Do not spam or send unsolicited bulk messages.",
      ] },
      { t: 'sub', text: 'Money and records' },
      { t: 'ul', items: [
        'Collect payments only through official company channels and issue receipts or confirmations.',
        'Record all leads, sales and customer details accurately and promptly.',
        'Do not manipulate sales figures, targets or commissions.',
      ] },
    ] },
    { n: 9, heading: 'Working Together: Technical and Sales & Marketing', blocks: [
      { t: 'ul', items: [
        { lead: 'One team, one customer:', text: 'Treat the other department as a partner, not a rival.' },
        { lead: 'Clean handovers:', text: 'Sales passes complete and accurate customer details to Technical (name, location, contact, package, agreed terms). Technical confirms installation status and completion back to Sales.' },
        { lead: 'Honest feedback:', text: 'Technical informs Sales about network limits, outages and capacity so promises stay realistic. Sales informs Technical about customer expectations, complaints and demand.' },
        { lead: 'Shared communication:', text: 'Customers should hear a consistent message about service status, downtime and fixes.' },
        { lead: 'No blame culture:', text: 'When something goes wrong, focus on solving it first and learning from it afterwards.' },
      ] },
    ] },
    { n: 10, heading: 'Conflict of Interest, Gifts and Corruption', blocks: [
      { t: 'ul', items: [
        'Do not use your position for personal gain or to benefit relatives or friends.',
        'Do not run a competing or private internet business while employed here without written approval.',
        'Do not accept or offer bribes, kickbacks or inducements. Small token gifts of nominal value may be accepted only if openly declared to your supervisor.',
      ] },
    ] },
    { n: 11, heading: 'Use of Technology and Social Media', blocks: [
      { t: 'ul', items: [
        'Company systems, email and devices are for work. The company may monitor their use in line with the law.',
        'Do not install pirated or unauthorised software on company devices.',
        'Do not use company networks to access illegal or inappropriate content, or to carry out attacks or unauthorised testing.',
        'Speak on behalf of the company on social media only if you are authorised to.',
      ] },
    ] },
    { n: 12, heading: 'Reporting Concerns', blocks: [
      { t: 'p', text: 'Anyone who sees or suspects a breach of this Code should report it to their supervisor or to management. Reports will be handled confidentially and fairly, and no one will be punished for raising a concern in good faith.' },
    ] },
    { n: 13, heading: 'Breaches and Disciplinary Action', blocks: [
      { t: 'p', text: 'Breaches of this Code will be investigated fairly. Depending on seriousness, action may include:' },
      { t: 'ol', items: ['Verbal warning', 'Written warning', 'Suspension', 'Termination of employment', 'Legal action, where the law has been broken'] },
      { t: 'p', text: 'Serious breaches such as theft, fraud, harassment, data misuse or deliberate network sabotage may lead to immediate dismissal.' },
    ] },
    { n: 14, heading: 'Review', blocks: [
      { t: 'p', text: 'This Code will be reviewed at least once a year and updated as the company grows.' },
    ] },
  ],
  // Section 15 is the one the person answers on screen: the sentence they agree to, then Agree / Disagree, then their details.
  acknowledgement: { n: 15, heading: 'Acknowledgement', text: 'I have read and understood the Swahili Net Solution Code of Conduct and agree to follow it.' },
}

export const CODE_VERSIONS = { [V2026_12_11.version]: V2026_12_11 }
export const CURRENT_CODE_VERSION = V2026_12_11.version
export const codeForVersion = (version) => CODE_VERSIONS[version] || null
export const currentCode = () => CODE_VERSIONS[CURRENT_CODE_VERSION]

// ---- the words of a version, as plain lines (the tests fingerprint them; a printout and the screen show the same) -----------------
const itemText = (item) => (typeof item === 'string' ? item : `${item.lead} ${item.text}`)
export function codeLines(code) {
  const out = [code.title, code.subtitle]
  for (const s of code.sections) {
    out.push(`${s.n}. ${s.heading}`)
    for (const b of s.blocks) {
      if (b.t === 'p' || b.t === 'sub') out.push(b.text)
      else b.items.forEach((item, i) => out.push(b.t === 'ol' ? `${i + 1}. ${itemText(item)}` : `• ${itemText(item)}`))
    }
  }
  out.push(`${code.acknowledgement.n}. ${code.acknowledgement.heading}`, code.acknowledgement.text)
  return out
}

// ---- who signs, and what they type ------------------------------------------------------------------------------------------
const NAME_LETTERS = /^[\p{L}\p{M}][\p{L}\p{M} '’.-]*$/u
const ID_SHAPE = /^[A-Za-z0-9][A-Za-z0-9 /-]*[A-Za-z0-9]$/
const collapse = (s) => String(s == null ? '' : s).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')

export const SIGNATURE_LIMITS = { nameMin: 3, nameMax: 100, idMin: 5, idMax: 20, phoneDigitsMin: 9 }

// What is saved: the spaces around each answer taken off, and runs of spaces inside the name and the ID number made single. Nothing
// else is changed ("as inserted"): upper and lower case stay as typed.
export function cleanSignature(form) {
  const f = form || {}
  return { fullName: collapse(f.fullName), idNumber: collapse(f.idNumber), phone: String(f.phone == null ? '' : f.phone).replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '') }
}

// A phone number is one number: a Kenyan mobile ("0712 345 678", "+254 712 345 678", "712345678"), or a number from abroad with its "+".
export function isPhoneNumber(text) {
  const cleaned = String(text == null ? '' : text).replace(/[\s().-]/g, '')
  if (/^(\+?254|0)?[17]\d{8}$/.test(cleaned)) return true
  return /^\+(?!254)\d{9,15}$/.test(cleaned)
}

// { ok, errors: { fullName?, idNumber?, phone? }, clean }. The screen is a little stricter than the database (two names, real
// characters), never looser: whatever passes here is accepted by the database's own check.
export function validateSignature(form) {
  const clean = cleanSignature(form)
  const errors = {}
  const L = SIGNATURE_LIMITS
  if (clean.fullName === '') errors.fullName = 'Type your full name.'
  else if (clean.fullName.length < L.nameMin || clean.fullName.split(' ').length < 2) errors.fullName = 'Type your full name: at least your first and last name.'
  else if (clean.fullName.length > L.nameMax) errors.fullName = `The name is too long (${L.nameMax} letters at most).`
  else if (!NAME_LETTERS.test(clean.fullName)) errors.fullName = 'A name can only have letters, spaces, hyphens, apostrophes and full stops.'
  if (clean.idNumber === '') errors.idNumber = 'Type your ID number.'
  else if (clean.idNumber.length < L.idMin || clean.idNumber.length > L.idMax || !ID_SHAPE.test(clean.idNumber)) errors.idNumber = `The ID number must be ${L.idMin} to ${L.idMax} letters or digits.`
  if (clean.phone === '') errors.phone = 'Type your phone number, for example 0712 345 678.'
  else if (!isPhoneNumber(clean.phone)) errors.phone = 'This does not look like a phone number. Write it like 0712 345 678 or +254 712 345 678.'
  return { ok: Object.keys(errors).length === 0, errors, clean }
}

// What the form starts with: the person's own details from their profile (the person can change every one before signing).
export function startingSignature(profile) {
  const p = profile || {}
  return { fullName: p.fullName || '', idNumber: p.idNumber || '', phone: p.contact && isPhoneNumber(p.contact) ? String(p.contact).trim() : '' }
}

// The department boxes at the bottom of the Code: Technical and Sales & Marketing as in the company's document, plus Admin for a person
// whose department is Admin, so that nobody is ever shown a department that is not theirs. `ticked` is the person's own.
export function departmentBoxes(department) {
  const keys = ['technical', 'sales', ...(department === 'admin' ? ['admin'] : [])]
  return keys.map((key) => ({ key, label: (DEPARTMENTS.find((d) => d.key === key) || {}).label || key, ticked: key === department }))
}

// ---- who has signed ---------------------------------------------------------------------------------------------------------
// The signed copy a person has for a version (the current one unless said otherwise), or null.
export function signedCopy(acceptances, userId, version = CURRENT_CODE_VERSION) {
  return (acceptances || []).find((a) => a.userId === userId && a.codeVersion === version) || null
}

// 'signed' | 'unsigned' | 'none': a member who has not signed is "unsigned"; an admin who has not is "none" (nothing is asked of an admin).
export function conductState(person, acceptances, version = CURRENT_CODE_VERSION) {
  if (!person) return 'none'
  if (signedCopy(acceptances, person.id, version)) return 'signed'
  return person.role === 'admin' ? 'none' : 'unsigned'
}

// { signed, unsigned: [people], disagreed: [people], total }: the members (the people the Code is asked of) and how many of them have signed.
// `disagreed` are the members who have not signed and have recorded that they disagree (Update 55); they are also in `unsigned`.
export function conductSummary(people, acceptances, version = CURRENT_CODE_VERSION, disagreements = []) {
  const members = (people || []).filter((p) => p.role !== 'admin')
  const unsigned = members.filter((p) => !signedCopy(acceptances, p.id, version))
  const disagreed = unsigned.filter((p) => disagreementFor(disagreements, p.id, version))
  return { signed: members.length - unsigned.length, unsigned, disagreed, total: members.length }
}

// ---- "Disagree" is recorded (Update 55) ---------------------------------------------------------------------------------------
// Ticking Disagree and recording it saves the answer, the department and the moment (the database writes those two), with an optional
// short reason. Nobody can change or remove it afterwards; the person can still change their mind and sign, and then both are kept.
export const DISAGREE_REASON_MAX = 500

// The recorded Disagree answer a person has for a version (the current one unless said otherwise), or null.
export function disagreementFor(disagreements, userId, version = CURRENT_CODE_VERSION) {
  return (disagreements || []).find((d) => d.userId === userId && d.codeVersion === version) || null
}

// 'signed' | 'disagreed' | 'unsigned' | 'none': what the person has answered. Signing wins (someone who disagreed and then signed is "signed");
// an admin who has answered neither way is "none" (nothing is asked of an admin).
export function conductAnswer(person, acceptances, disagreements = [], version = CURRENT_CODE_VERSION) {
  const state = conductState(person, acceptances, version)
  if (state === 'signed') return 'signed'
  if (person && disagreementFor(disagreements, person.id, version)) return 'disagreed'
  return state
}

// The reason as it is saved: one tidy line (spaces round it taken off, runs of spaces, tabs and line breaks inside it made one space).
export const cleanReason = (text) => collapse(text)

// How many letters the saved reason has, counted the way the database counts them (a picture or emoji is one letter, not two).
export const reasonLength = (text) => Array.from(cleanReason(text)).length

// { ok, error, clean }: the reason is optional, at most DISAGREE_REASON_MAX letters.
export function validateReason(text) {
  const clean = cleanReason(text)
  const length = Array.from(clean).length
  if (length > DISAGREE_REASON_MAX) return { ok: false, error: `The reason is too long (${DISAGREE_REASON_MAX} letters at most; it is ${length}).`, clean }
  return { ok: true, error: '', clean }
}

// "14 Dec 2026, 12:45 PM" in Kenya time, whatever the device's own time zone is
export const signedOnLabel = (iso) => (iso ? formatEatDateTimeComma(iso) : '')
// "2026-12-14" in Kenya time
export const signedDayKey = (iso) => (iso ? eatDateKey(iso) : '')

// ---- what the database says, in plain words ---------------------------------------------------------------------------------
export const CONDUCT_NEEDS_UPDATE = 'This needs update 54 in the database: run supabase/update-54-migration.sql first.'
export function conductErrorMessage(error, fallback = 'Your signature could not be saved. Please try again.') {
  if (!error) return ''
  const text = String(error.message || '')
  if (error.code === '23505' || /coc_acceptance_once|duplicate key/i.test(text)) return 'You have already signed this Code of Conduct.'
  if (/can only sign the Code of Conduct for yourself/i.test(text)) return 'You can only sign the Code of Conduct for yourself.'
  if (/cannot be changed or removed/i.test(text)) return 'A signed Code of Conduct cannot be changed or removed.'
  if (error.code === '23514' || /coc_acceptance_filled|violates check constraint/i.test(text)) return 'Please check your full name, ID number and phone number, then submit again.'
  if (error.code === 'PGRST205' || error.code === '42P01' || /code_of_conduct_acceptances/i.test(text) && /schema cache|does not exist|relation/i.test(text)) return CONDUCT_NEEDS_UPDATE
  if (error.code === '42501' || /row-level security|permission denied/i.test(text)) return 'You can only sign the Code of Conduct for yourself.'
  return fallback
}
export const CONDUCT_DISAGREE_NEEDS_UPDATE = 'This needs update 55 in the database: run supabase/update-55-migration.sql first.'
export function disagreeErrorMessage(error, fallback = 'Your answer could not be saved. Please try again.') {
  if (!error) return ''
  const text = String(error.message || '')
  if (error.code === '23505' || /coc_disagreement_once|duplicate key/i.test(text)) return 'You have already recorded your answer to this Code of Conduct.'
  if (/already signed/i.test(text)) return 'You have already signed this Code of Conduct.'
  if (/only record your own answer/i.test(text)) return 'You can only record your own answer to the Code of Conduct.'
  if (/cannot be changed or removed/i.test(text)) return 'A recorded answer cannot be changed or removed.'
  if (/500 letters/i.test(text) || error.code === '23514' || /coc_disagreement_reason|violates check constraint/i.test(text)) return `Please keep the reason to ${DISAGREE_REASON_MAX} letters or fewer.`
  if (error.code === 'PGRST205' || error.code === '42P01' || /code_of_conduct_disagreements/i.test(text) && /schema cache|does not exist|relation/i.test(text)) return CONDUCT_DISAGREE_NEEDS_UPDATE
  if (error.code === '42501' || /row-level security|permission denied/i.test(text)) return 'You can only record your own answer to the Code of Conduct.'
  return fallback
}

// Why the signed copies could not be read (the update is missing, or anything else)
export const conductLoadMessage = (error) => conductErrorMessage(error, 'The Code of Conduct could not be loaded. Check the connection and try again.')
