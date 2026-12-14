// AP Hosts (Update 54): the people who host one of our access points (an "AP"). Each host has a full name, a contact, a location, the
// name of the AP and its serial number, and may also be one of our customers. Only admins see and change this list.
//
// This file is the rules and the wording, with no screen in it, so the form, the list and the tests all say the same thing. It imports
// only helpers.js (which imports nothing), so Node can load it directly.
import { LOCATIONS } from './helpers.js'

// Shown instead of the list while the database has not had update 54 yet (the table does not exist), and when saving fails for that reason.
export const AP_HOST_NEEDS_UPDATE = 'This needs update 54 in the database: run supabase/update-54-migration.sql first.'

// The five boxes on the form, in the order they are asked for. "label" is what the box is called; "required" is the message when it is empty.
export const AP_HOST_FIELDS = [
  { key: 'fullName', label: 'Full name', required: 'Enter the host\'s full name.' },
  { key: 'contact', label: 'Contact', required: 'Enter the host\'s contact.' },
  { key: 'location', label: 'Location', required: 'Enter where the AP is.' },
  { key: 'apName', label: 'AP name', required: 'Enter the name of the AP.' },
  { key: 'serialNumber', label: 'Serial number', required: 'Enter the serial number of the AP.' },
]

// The places already used for customers are offered as suggestions (the box is a free text box, so any place can still be typed).
export const AP_HOST_LOCATION_SUGGESTIONS = LOCATIONS

// A serial number is on the list once, whatever the capital letters or the spaces round it (the database says the same, with a unique index).
export const serialKey = (s) => String(s == null ? '' : s).trim().toLowerCase()

// A customer's name as a person writes it. A customer with one name is stored with "-" as the last name, which is not part of the name.
export function customerPlainName(c) {
  if (!c) return ''
  return [c.firstName, c.lastName && c.lastName !== '-' ? c.lastName : ''].map((p) => String(p || '').trim()).filter(Boolean).join(' ')
}

export function emptyApHostForm() {
  return { customerId: '', fullName: '', contact: '', location: '', apName: '', serialNumber: '' }
}

export function formFromApHost(host) {
  return {
    customerId: host.customerId == null ? '' : String(host.customerId),
    fullName: host.fullName || '', contact: host.contact || '', location: host.location || '', apName: host.apName || '', serialNumber: host.serialNumber || '',
  }
}

// Choosing one of our customers as the host fills in their name, contact and location (a customer whose place was never given is "Not specified",
// which is not copied). Everything stays editable afterwards. Choosing "Not a customer" only unlinks: whatever was typed is left alone.
export function applyCustomer(form, customer) {
  if (!customer) return { ...form, customerId: '' }
  const place = customer.location && customer.location !== 'Not specified' ? customer.location : form.location
  return { ...form, customerId: String(customer.id), fullName: customerPlainName(customer) || form.fullName, contact: customer.contact || form.contact, location: place }
}

// Checks the form before it is saved. "hosts" is the whole list (to refuse a serial number that is already on it) and "editingId" is the host
// being edited, who does not count against themselves. Returns { ok, errors: {fullName, contact, location, apName, serialNumber}, clean }.
// "clean" is what is saved: every box trimmed and the customer link as a number (or null).
export function validateApHost(form, hosts = [], editingId = null) {
  const errors = {}
  const clean = { customerId: form.customerId ? Number(form.customerId) : null }
  for (const f of AP_HOST_FIELDS) {
    const v = String(form[f.key] == null ? '' : form[f.key]).trim()
    clean[f.key] = v
    if (!v) errors[f.key] = f.required
  }
  if (!errors.serialNumber) {
    const same = hosts.find((h) => h.id !== editingId && serialKey(h.serialNumber) === serialKey(clean.serialNumber))
    if (same) errors.serialNumber = `This serial number is already on the list${same.fullName ? ` (${same.fullName}${same.apName ? `, ${same.apName}` : ''})` : ''}.`
  }
  if (form.customerId && !Number.isFinite(clean.customerId)) { clean.customerId = null }
  return { ok: Object.keys(errors).length === 0, errors, clean }
}

// What went wrong when the database refused, in plain words. "error" is the error object from Supabase (or the Error that reading a table throws,
// which carries the database's words in its message). "fallback" is what to say when the reason is none of the known ones.
export function apHostErrorMessage(error, fallback = 'Could not save the host. Please try again.') {
  const code = String((error && error.code) || '')
  const text = String((error && error.message) || '')
  if (code === '23505' || /ap_hosts_serial_unique/.test(text)) return 'There is already an access point host with this serial number.'
  if (code === '23514' || /ap_hosts_filled/.test(text)) return 'Every box needs something in it: full name, contact, location, AP name and serial number.'
  if (code === 'PGRST205' || code === '42P01' || (/ap_hosts/.test(text) && /schema cache|does not exist|could not find/i.test(text))) return AP_HOST_NEEDS_UPDATE
  if (code === '42501' || /row-level security/i.test(text)) return 'Only an admin can add, change or remove access point hosts.'
  return fallback
}

// Why the list could not be shown (it could not be read): update 54 missing, or anything else.
export const apHostLoadMessage = (error) => apHostErrorMessage(error, 'The AP hosts could not be loaded. Check the connection and try again.')

// The newest host first (the order they were added), then the highest number first when two were added in the same moment.
export function sortApHosts(hosts) {
  return [...hosts].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || (Number(b.id) || 0) - (Number(a.id) || 0))
}

// The search box looks in every column, and in the name of the customer the host is linked to (the customer may be known by another name).
export function filterApHosts(hosts, customersById, query) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return hosts
  return hosts.filter((h) => {
    const c = h.customerId != null ? customersById.get(h.customerId) : null
    return [h.fullName, h.contact, h.location, h.apName, h.serialNumber, c ? customerPlainName(c) : ''].some((f) => String(f || '').toLowerCase().includes(q))
  })
}
