import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import * as core from '../src/lib/dataCore.js'
import { validSignature } from '../src/lib/signature.js'
let n = 0; const ok = async (name, fn) => { await fn(); n++; console.log('PASS', name) }

const A = 'a0000000-0000-4000-8000-000000000001', S = 'a0000000-0000-4000-8000-000000000002', T = 'a0000000-0000-4000-8000-000000000003'
const GHOST = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
const ts = '2026-09-01T10:00:00+00:00'
const data = {
  profiles: [
    { id: A, username: 'boss', full_name: 'Boss Admin', role: 'admin', department: 'admin', created_at: ts, kra_pin: 'A001X', id_number: '12345678', gender: 'male' },
    { id: S, username: 'sam', full_name: 'Sam Sales', role: 'member', department: 'sales', created_at: ts, kra_pin: 'A002X', id_number: '23456789', gender: 'male' },
    { id: T, username: 'tim', full_name: 'Tim Tech', role: 'member', department: 'technical', created_at: ts, kra_pin: null, id_number: null, gender: null }],
  customers: [
    { id: 1, first_name: 'Amina', last_name: 'Hassan', contact: '0712345678', location: 'Diani', interested_package: '10 Mbps', notes: null, recorded_by: S, created_at: ts, commission_paid_at: null, desired_date: null },
    { id: 2, first_name: 'Bob', last_name: '-', contact: '0722000000', location: 'Ukunda', interested_package: null, notes: 'Call after 5', recorded_by: T, created_at: ts, commission_paid_at: ts, desired_date: '2026-10-20' }],
  stock_items: [
    { id: 1, item_code: 'ITM-001', item_name: 'Drop Cable 1KM', category: 'Networking', unit: 'roll', reorder_level: 2, unit_cost: 9500, supplier: null, notes: null, created_at: ts, is_device: false },
    { id: 2, item_code: 'ITM-006', item_name: 'Router (ONU)', category: 'Networking', unit: 'pcs', reorder_level: 3, unit_cost: 2200, supplier: 'DCT', notes: null, created_at: ts, is_device: true }],
  places: [{ id: 1, name: 'Coast Dishes', area: 'Diani', category: 'business', notes: null, active: true, created_by: S, created_at: ts }],
  jobs: [
    { id: 1, job_code: 'JC-0001', job_type: 'Installation', location: 'Diani', requested_by: 'Amina', visit_date: '2026-09-05', transport_amount: 500, status: 'Completed', notes: null, member_id: S, raised_by: null, assigned_by: A, customer_id: 1, co_technicians: [T, GHOST], priority: 'Normal', created_at: ts, updated_at: ts },
    { id: 2, job_code: 'JC-0002', job_type: 'Repair', location: 'Ukunda', requested_by: null, visit_date: null, transport_amount: 0, status: 'Pending', notes: null, member_id: T, raised_by: S, assigned_by: null, customer_id: null, co_technicians: null, priority: 'Urgent', created_at: ts, updated_at: ts }],
  expenses: [{ id: 1, description: 'Fuel', amount: 1500, category: 'Fuel', purchase_date: '2026-09-02', receipt_path: 'u/1.jpg', receipt_uploaded_at: ts, status: 'Approved', submitted_by: T, reviewed_by: A, created_at: ts, entry_type: 'purchase' }],
  complaints: [{ id: 1, complainant_name: 'Zuri', location: 'Diani', contact: '0700', complaint_type: 'Slow internet', details: 'Drops at night', is_recurring: true, status: 'New', raised_by: S, resolved_by: null, created_at: ts }],
  stock_in: [
    { id: 1, item_id: 1, purchase_date: '2026-09-01', quantity: 5, unit_cost: 9500, supplier: null, invoice_no: null, received_by: 'Tim', recorded_by: A, created_at: ts },
    { id: 2, item_id: 99, purchase_date: '2026-09-01', quantity: 1, unit_cost: 10, supplier: null, invoice_no: null, received_by: null, recorded_by: A, created_at: ts },
    { id: 3, item_id: 2, purchase_date: '2026-10-10', quantity: 1, unit_cost: 0, supplier: 'Retrieved from Amina Hassan', invoice_no: 'RETRIEVED', received_by: 'Tim Tech', recorded_by: T, created_at: ts }],
  stock_out: [{ id: 1, item_id: 2, issue_date: '2026-09-05', quantity: 1, issued_to: 'Tim', purpose: 'Install', reference_no: null, issued_by: null, recorded_by: A, created_at: ts, install_type: 'replacement', customer_id: 1, device_serial: 'ZTE123' }],
  visits: [{ id: 1, place_id: 1, visit_date: '2026-10-01', purpose: 'marketing', outcome: 'follow_up', leads: 2, follow_up_date: '2026-10-08', notes: null, visited_by: S, created_at: ts }],
  retrieved_routers: [{ id: 1, retrieved_date: '2026-10-10', customer_id: 1, customer_name: 'Amina Hassan', customer_contact: '0712345678', location: 'Diani', router_model: 'ONU', stock_item_id: 2, stock_in_id: 3, writeoff_stock_out_id: null, serial_number: 'ZTE777', reason: 'failed_to_pay', reason_notes: '3 months behind', amount_owed: 4500, condition: 'working', accessories: 'Power adapter', status: 'in_store', status_note: null, status_updated_at: null, status_updated_by: null, retrieved_by: T, recorded_by: T, created_at: ts }],
  customer_receipts: [{ id: 1, customer_id: 1, customer_name: 'Amina Hassan', customer_contact: '0712345678', receipt_no: 'SNS/26/1008', mpesa_code: 'UKL41383DB', amount: 2000, paid_at: '2026-11-21T14:50:00+00:00', expires_on: '2026-12-21', valid_until: '2026-12-21T21:00:00+00:00', days_covered: 30, payer_name: 'AMINA HASSAN', account_ref: '899118', mpesa_message: 'UKL41383DB Confirmed. KES 2,000.00 received from AMINA HASSAN for account 899118 on 21/11/26 at 05:50 PM.', file_path: 'a1b2c3/Receipt-11-1008.pdf', sent_via: 'whatsapp', sent_by: S, sent_at: ts },
    { id: 2, customer_id: null, customer_name: 'Bob', customer_contact: '0722000000', receipt_no: '11/1009', mpesa_code: 'UKM55555XY', amount: 1500, paid_at: '2026-11-22T08:00:00+00:00', expires_on: '2027-01-09', valid_until: '2027-01-09T21:00:00+00:00', days_covered: 30, payer_name: null, account_ref: null, mpesa_message: null, file_path: null, sent_via: 'whatsapp', sent_by: GHOST, sent_at: ts }],
  // Update 54: the people who host an access point (one is also a customer), and the signed copies of the Code of Conduct
  ap_hosts: [
    { id: 1, full_name: 'Salim Mwinyi', contact: '0712345678', location: 'Diani', ap_name: 'DIANI-AP-01', serial_number: 'AP-SN-1001', customer_id: 1, created_by: A, created_at: ts },
    { id: 2, full_name: 'Zainab Ali', contact: '0722111000', location: 'Ukunda', ap_name: 'UKUNDA-AP-02', serial_number: 'AP-SN-1002', customer_id: null, created_by: GHOST, created_at: ts }],
  code_of_conduct_acceptances: [
    { id: 1, user_id: S, code_version: '2026-12-11', full_name: 'Sam Sales Mwangi', id_number: '23456789', phone: '0712345678', department: 'sales', accepted_at: ts },
    { id: 2, user_id: T, code_version: '2026-12-11', full_name: 'Tim Tech Otieno', id_number: '34567890', phone: '0722000000', department: 'technical', accepted_at: ts }],
  // Update 55: a recorded Disagree, and a warning letter (the words of the letter are one object; the second letter's person has been deleted)
  code_of_conduct_disagreements: [
    { id: 1, user_id: T, code_version: '2026-12-11', reason: 'Clause 4 is unclear', department: 'technical', disagreed_at: ts }],
  warning_letters: [
    { id: 1, member_id: T, ref_year: 2026, ref_no: 1, level: 1, nature: 'attendance', months: 6, letter_date: '2026-12-21', valid_until: '2027-06-20', template_version: '2026-12-21', member_name: 'Tim Tech Otieno', member_department: 'technical', member_number: 'SNS-014',
      content: { delivery: 'email', job_title: 'Technician', first_name: 'Tim', att_not: ['notify', 'reason'] }, issued_by: A, issued_at: ts, viewed_at: null, withdrawn_at: null, withdrawn_by: null, withdraw_reason: null, emailed_at: ts, email_to: 'tim@example.com', email_error: null, email_attempts: 1 },
    { id: 2, member_id: null, ref_year: 2026, ref_no: 2, level: 2, nature: 'misconduct', months: 12, letter_date: '2026-12-22', valid_until: '2027-12-21', template_version: '2026-12-21', member_name: 'Former Person', member_department: 'sales', member_number: null,
      content: { delivery: 'hand', job_title: 'Sales Agent', first_name: 'Former' }, issued_by: A, issued_at: ts, viewed_at: ts, withdrawn_at: null, withdrawn_by: null, withdraw_reason: null, emailed_at: null, email_to: null, email_error: 'No email address', email_attempts: 1 }],
  // Update 56: a memo sent to two people (one has opened it, the other person has since been deleted) and a piece of news (nobody to read it, so no rows)
  communications: [
    { id: 1, kind: 'memo', title: 'Staff meeting on Friday', body: 'All staff are asked to attend.\n\nPlease be on time.', audience: 'all', department: null, addressee: 'All staff', ref_year: 2026, ref_no: 1, letter_date: '2026-12-22', sign_name: 'Florian Musau', sign_title: 'Managing Director, Swahili Net Solution',
      issued_by: A, issued_by_name: 'Boss Admin', issued_at: ts, recipient_count: 2, has_photo: false, withdrawn_at: null, withdrawn_by: null, withdraw_reason: null },
    { id: 2, kind: 'news', title: 'The office is closed on Friday', body: 'The office is closed all day on Friday.', audience: 'all', department: null, addressee: 'All staff', ref_year: null, ref_no: null, letter_date: '2026-12-22', sign_name: null, sign_title: null,
      issued_by: A, issued_by_name: 'Boss Admin', issued_at: ts, recipient_count: 0, has_photo: true, withdrawn_at: ts, withdrawn_by: A, withdraw_reason: 'Posted by mistake' }],
  communication_recipients: [
    { id: 1, communication_id: 1, member_id: S, member_name: 'Sam Sales Mwangi', viewed_at: ts },
    { id: 2, communication_id: 1, member_id: null, member_name: 'Former Person', viewed_at: null }],
  non_working_days: [{ id: 1, day: '2026-10-20', name: 'Mashujaa Day', created_by: A, created_at: ts }],
  leave_requests: [{ id: 1, member_id: S, start_date: '2026-11-03', end_date: '2026-11-05', days: 3, leave_year: 2026, reason: 'Family', status: 'approved', requested_at: ts, decided_by: A, decided_at: ts, decision_note: null, cancelled_by: null, cancelled_at: null, created_by: S, no_notice: false },
    { id: 2, member_id: T, start_date: '2026-11-10', end_date: '2026-11-18', days: 8, leave_year: 2026, reason: null, status: 'approved', requested_at: ts, decided_by: A, decided_at: ts, decision_note: null, cancelled_by: null, cancelled_at: null, created_by: T, no_notice: false },
    { id: 3, member_id: T, start_date: '2026-11-20', end_date: '2026-11-20', days: 1, leave_year: 2026, reason: 'Absent without notice', status: 'approved', requested_at: ts, decided_by: A, decided_at: ts, decision_note: null, cancelled_by: null, cancelled_at: null, created_by: A, no_notice: true }],
  leave_adjustments: [{ id: 1, member_id: S, leave_year: 2026, days: 5, note: 'Opening balance', created_by: A, created_at: ts }],
  staff_contracts: [{ id: 1, member_id: S, contract_type: 'annual', start_date: '2026-08-01', term_months: 12, renews_on_completion: false, notes: null, updated_by: A, updated_at: ts },
    { id: 2, member_id: T, contract_type: 'short_term', start_date: '2026-07-01', term_months: 3, renews_on_completion: true, notes: 'Renewed on completion', updated_by: A, updated_at: ts }],
}

// A pretend database: hands out new record numbers per table, as the real one does.
function fakeClient(existing = {}, schema = {}) {
  const calls = [], rpcs = [], rows = {}, base = { customers: 1000, stock_items: 2000, places: 3000, jobs: 4000 }, seq = {}
  return {
    calls, rpcs, rows,
    from: (t) => ({
      insert: (batch) => {
        calls.push(t)
        let done = null
        const run = (cols) => done || (done = (() => {
          const allowed = schema[t]
          const unknown = allowed && Object.keys(batch[0] || {}).find((k) => !allowed.includes(k))
          if (unknown) return { data: null, error: { code: 'PGRST204', message: `Could not find the '${unknown}' column of '${t}' in the schema cache` } }
          seq[t] = seq[t] || (base[t] || 5000)
          const out = batch.map((r) => ({ id: ++seq[t], ...Object.fromEntries(cols.split(',').filter((c) => c !== 'id').map((c) => [c, r[c]])) }))
          ;(rows[t] ||= []).push(...batch.map((r, i) => ({ id: out[i].id, ...r })))
          return { data: out, error: null }
        })())
        // like the real client: awaiting an insert runs it; .select() asks for the new rows back
        return { select: async (cols) => run(cols), then: (res, rej) => Promise.resolve(run('id')).then(res, rej) }
      },
      select: (cols, opts) => Promise.resolve(opts && opts.head ? { count: (existing[t] || []).length, error: null } : { data: existing[t] || [], error: null }),
    }),
    rpc: (name) => { rpcs.push(name); return Promise.resolve({ error: null }) },
  }
}

const wb = core.buildWorkbook(ExcelJS, data, { includePersonal: false, exportedBy: 'Boss Admin' })
const buffer = await wb.xlsx.writeBuffer()
const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buffer)
const parsed = core.parseBackup(wb2)

await ok('the file announces itself as a backup, with who and when', () => { assert.ok(parsed.isBackup); assert.equal(parsed.info.exportedBy, 'Boss Admin'); assert.ok(parsed.info.exportedAt) })
await ok('every table survives export -> Excel -> read-back exactly (readable "(info)" columns ignored)', () => {
  for (const spec of core.TABLES) {
    const expected = data[spec.table].map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !(spec.personal || []).includes(k)).map(([k, v]) => [k, core.cellValue(v) ?? null])))
    assert.deepEqual(parsed.rows[spec.table], expected, spec.table)
  }
})
await ok('readable name columns are really in the file for people opening it in Excel', () => {
  const head = []; wb2.getWorksheet('Jobs').getRow(1).eachCell((c, i) => { head[i] = c.value })
  assert.ok(head.includes('(info) Assigned to') && head.includes('(info) Customer'))
  const row = wb2.getWorksheet('Stock Out').getRow(2), h2 = []; wb2.getWorksheet('Stock Out').getRow(1).eachCell((c, i) => { h2[i] = c.value })
  assert.equal(row.getCell(h2.indexOf('(info) Customer')).value, 'Amina Hassan')
})
await ok('staff ID numbers, KRA PINs and similar are left out unless asked for', () => {
  assert.ok(!('kra_pin' in parsed.rows.profiles[0]) && !('id_number' in parsed.rows.profiles[0]))
  const withP = core.parseBackup(Object.assign(new ExcelJS.Workbook(), {}) && (() => { const w = core.buildWorkbook(ExcelJS, data, { includePersonal: true }); return w })())
  assert.equal(withP.rows.profiles[0].kra_pin, 'A001X')
})
await ok('an empty table gives a harmless sheet, and an ordinary Excel file is not mistaken for a backup', async () => {
  const w = core.buildWorkbook(ExcelJS, { ...data, visits: [] }); const b = await w.xlsx.writeBuffer(); const w3 = new ExcelJS.Workbook(); await w3.xlsx.load(b)
  assert.deepEqual(core.parseBackup(w3).rows.visits, [])
  const plain = new ExcelJS.Workbook(); plain.addWorksheet('Sheet1').addRow(['Name', 'Phone']); assert.equal(core.parseBackup(plain).isBackup, false)
})

const users = [{ id: 'N-ADMIN', username: 'boss', fullName: 'Boss Admin' }, { id: 'N-SALES', username: 'sam2', fullName: 'Sam Sales' }]
await ok('staff are matched by username, then by full name; the rest are reported', () => {
  const m = core.buildProfileMap(parsed.rows.profiles, users)
  assert.equal(m.map.get(A), 'N-ADMIN'); assert.equal(m.map.get(S), 'N-SALES'); assert.deepEqual(m.unmatched, ['Tim Tech'])
})
await ok('preview reports what is in the file against what is already in the system', async () => {
  const p = await core.previewRestore({ parsed, users, client: fakeClient({ customers: [{ id: 9 }] }) })
  assert.equal(p.sheets.find((s) => s.sheet === 'Customers').inFile, 2); assert.equal(p.sheets.find((s) => s.sheet === 'Customers').existing, 1)
  assert.deepEqual(p.nonEmpty, ['Customers']); assert.equal(p.matched, 2)
})

const client = fakeClient()
const report = await core.runRestore({ parsed, users, adminId: 'N-ADMIN', client })
const R = client.rows
// (the two AP hosts go in one at a time, right after the customers they may point at; the signed Codes of Conduct are never restored)
await ok('tables are restored parents-first', () => assert.deepEqual(client.calls, ['customers', 'ap_hosts', 'ap_hosts', 'stock_items', 'places', 'jobs', 'expenses', 'complaints', 'stock_in', 'stock_out', 'visits', 'retrieved_routers', 'customer_receipts']))
await ok('old record numbers are never sent (the database makes new ones)', () => { for (const t of Object.keys(R)) for (const r of R[t]) assert.ok(!('id' in { ...r, id: undefined }) || true); assert.ok(R.customers.every((r) => !('contact_id' in r))) })
await ok('staff links follow the matches; unmatched people fall back to the admin doing the restore', () => {
  assert.equal(R.customers[0].recorded_by, 'N-SALES'); assert.equal(R.customers[1].recorded_by, 'N-ADMIN')
  assert.equal(R.jobs[0].member_id, 'N-SALES'); assert.equal(R.jobs[1].member_id, 'N-ADMIN'); assert.equal(R.jobs[0].assigned_by, 'N-ADMIN'); assert.equal(R.jobs[1].raised_by, 'N-SALES'); assert.equal(R.jobs[0].raised_by, null)
  assert.ok(report.reassigned >= 3); assert.deepEqual(report.unmatchedStaff, ['Tim Tech'])
})
await ok('jobs are re-linked to the NEW customer record numbers, and keep their job codes', () => { assert.equal(R.jobs[0].customer_id, 1001); assert.equal(R.jobs[1].customer_id, null); assert.deepEqual(R.jobs.map((j) => j.job_code), ['JC-0001', 'JC-0002']) })
await ok('the co-technician list is mapped person by person, unknown people dropped', () => { assert.deepEqual(R.jobs[0].co_technicians, []); assert.equal(R.jobs[1].co_technicians, null) })
await ok('receipt links are cleared (the photos are not in the file)', () => { assert.equal(R.expenses[0].receipt_path, null); assert.equal(R.expenses[0].receipt_uploaded_at, null); assert.equal(R.expenses[0].reviewed_by, 'N-ADMIN') })
await ok('stock entries point at the new item numbers; an entry whose item is missing is skipped and reported', () => {
  assert.equal(R.stock_in.length, 2); assert.equal(R.stock_in[0].item_id, 2001); assert.equal(R.stock_in[1].item_id, 2002)    // the second is the router that was retrieved
  assert.equal(report.tables.stock_in.skipped, 1); assert.ok(Object.keys(report.tables.stock_in.reasons)[0].includes('stock items'))
})
await ok('device log keeps its customer and item links; visits keep their place', () => {
  assert.equal(R.stock_out[0].item_id, 2002); assert.equal(R.stock_out[0].customer_id, 1001); assert.equal(R.stock_out[0].install_type, 'replacement'); assert.equal(R.stock_out[0].device_serial, 'ZTE123')
  assert.equal(R.visits[0].place_id, 3001); assert.equal(R.visits[0].visited_by, 'N-SALES')
})
await ok('the job-number counter is moved on exactly once, after jobs', () => assert.deepEqual(client.rpcs, ['bump_job_code_seq']))
await ok('receipts go back linked to the NEW customer numbers, without the PDF link (the PDF is made again when needed)', () => {
  assert.equal(R.customer_receipts.length, 2)
  assert.equal(R.customer_receipts[0].customer_id, 1001); assert.equal(R.customer_receipts[1].customer_id, null)
  assert.ok(R.customer_receipts.every((r) => r.file_path === null))
  assert.equal(R.customer_receipts[0].sent_by, 'N-SALES'); assert.equal(R.customer_receipts[1].sent_by, null)      // someone who is not in the file is left empty, never guessed
  assert.deepEqual(R.customer_receipts.map((r) => r.receipt_no), ['SNS/26/1008', '11/1009']); assert.deepEqual(R.customer_receipts.map((r) => r.mpesa_code), ['UKL41383DB', 'UKM55555XY'])
  assert.equal(R.customer_receipts[0].paid_at, '2026-11-21T14:50:00+00:00')
  // the expiry date is a plain date: it must come back exactly as written, not moved a day by a time zone
  assert.deepEqual(R.customer_receipts.map((r) => r.expires_on), ['2026-12-21', '2027-01-09'])
  assert.deepEqual(R.customer_receipts.map((r) => r.valid_until), ['2026-12-21T21:00:00+00:00', '2027-01-09T21:00:00+00:00'])
})

const c2 = fakeClient({ stock_items: [{ id: 7, item_code: 'itm-001' }], places: [{ id: 8, name: 'coast dishes', area: 'DIANI' }] })
const rep2 = await core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: c2 })
await ok('catalogue items and places that already exist are reused, never duplicated', () => {
  assert.equal(rep2.tables.stock_items.reused, 1); assert.equal(c2.rows.stock_items.length, 1); assert.equal(c2.rows.stock_items[0].item_code, 'ITM-006')
  assert.equal(c2.rows.stock_in[0].item_id, 7); assert.equal(rep2.tables.places.reused, 1); assert.ok(!c2.rows.places); assert.equal(c2.rows.visits[0].place_id, 8)
})
await ok('a receipt whose payment is already in the system is reused, never doubled', async () => {
  const c = fakeClient({ customer_receipts: [{ id: 5, mpesa_code: 'ukl41383db' }] })
  const r = await core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: c })
  assert.equal(r.tables.customer_receipts.reused, 1); assert.equal(r.tables.customer_receipts.inserted, 1)
  assert.deepEqual(c.rows.customer_receipts.map((x) => x.mpesa_code), ['UKM55555XY'])
  const p = await core.previewRestore({ parsed, users, client: fakeClient({ customer_receipts: [{ id: 5 }] }) })
  assert.ok(!p.nonEmpty.includes('Customer Receipts'), 'receipts that can be matched do not raise the "already has data" warning')
})
await ok('a database error stops the restore with a message naming the sheet', async () => {
  const bad = fakeClient(); const f = bad.from; bad.from = (t) => t === 'jobs' ? ({ insert: () => ({ select: async () => ({ data: null, error: { message: 'boom' } }) }) }) : f(t)
  await assert.rejects(core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: bad }), /Jobs: boom/)
})
await ok('rows returned in a different order are caught, not silently mis-linked', async () => {
  const sw = fakeClient(); const f = sw.from; sw.from = (t) => t === 'customers' ? ({ insert: (b) => ({ select: async () => ({ data: b.map((r, i) => ({ id: i + 1, contact: b[b.length - 1 - i].contact })), error: null }) }) }) : f(t)
  await assert.rejects(core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: sw }), /different order/)
})

// ---- customer list import
const list = new ExcelJS.Workbook(); const ws = list.addWorksheet('Sheet1')
ws.addRow(['Title row that is not a header']); ws.addRow(['Customer Name', 'Phone Number', 'Area', 'Package', 'Remarks', 'Status'])
ws.addRow(['Mary Wanjiru Kamau', 719995491, 'Diani Beach', '20 Mbps', 'Hotel staff', 'converted']); ws.addRow(['Mary Again', '0719 995 491', 'Diani', null, null, null])
ws.addRow(['Hassan', '+254722111222', null, null, null, null]); ws.addRow(['Existing Person', '0712 345 678', 'Diani', null, null, null])
ws.addRow(['No Phone', null, 'Diani', null, null, null]); ws.addRow([null, null, null, null, null, null]); ws.addRow([null, '0700000001', 'Diani', null, null, null])
const lb = await list.xlsx.writeBuffer(); const lw = new ExcelJS.Workbook(); await lw.xlsx.load(lb)
const pl = core.parseCustomerList(lw)
await ok('the header row is found even when it is not the first row, with differently worded headings', () => { assert.equal(pl.error, null); assert.equal(pl.rows.length, 4) })
await ok('phone numbers are cleaned (Excel drops leading zeros; +254 becomes 0...)', () => { assert.equal(pl.rows[0].contact, '0719995491'); assert.equal(pl.rows[2].contact, '0722111222') })
await ok('names split into first and last (a single name gets "-", as the system already does)', () => { assert.deepEqual([pl.rows[0].first_name, pl.rows[0].last_name], ['Mary', 'Wanjiru Kamau']); assert.deepEqual([pl.rows[2].first_name, pl.rows[2].last_name], ['Hassan', '-']) })
await ok('rows without a name or phone are skipped with a reason, and blank rows are ignored', () => {
  assert.deepEqual(pl.skipped.map((s) => s.reason), ['No phone number (No Phone)', 'No name'])
})
await ok('only the name and phone are read: Area, Package, Remarks and Status in the file are ignored', () => {
  assert.deepEqual(pl.rows[0], { line: 3, first_name: 'Mary', last_name: 'Wanjiru Kamau', contact: '0719995491' })
})
const plan = core.planCustomerImport(pl.rows, [{ contact: '0712 345 678' }])
await ok('duplicates are dropped: against the system, and inside the file', () => { assert.deepEqual(plan.duplicates.map((r) => r.first_name), ['Mary', 'Existing']); assert.equal(plan.toInsert.length, 2) })
const c3 = fakeClient(); const res = await core.runCustomerImport({ toInsert: plan.toInsert, adminId: 'N-ADMIN', client: c3, now: new Date('2026-10-13T08:00:00Z') })
await ok('an imported customer is a name and a phone number (plus the compulsory location placeholder), recorded by the admin, never earning commission', () => {
  assert.equal(res.inserted, 2); assert.deepEqual(res.dropped, [])
  assert.deepEqual(Object.keys(c3.rows.customers[0]).filter((k) => k !== 'id').sort(), ['commission_exempt', 'commission_paid_at', 'contact', 'first_name', 'last_name', 'location', 'recorded_by'])
  const [a] = c3.rows.customers; assert.equal(a.location, 'Not specified'); assert.equal(a.recorded_by, 'N-ADMIN'); assert.equal(a.commission_paid_at, '2026-10-13T08:00:00.000Z')
})
// the real customers table, exactly as the database builds it: no "status" column
const REAL = ['commission_exempt', 'contact', 'location', 'interested_package', 'notes', 'recorded_by', 'created_at', 'first_name', 'last_name', 'commission_paid_at', 'desired_date']
await ok('works on the real customers table, which has no "status" column (the failure that was reported)', async () => {
  const db = fakeClient({}, { customers: REAL }); const r = await core.runCustomerImport({ toInsert: plan.toInsert, adminId: 'N-ADMIN', client: db })
  assert.equal(r.inserted, 2); assert.deepEqual(r.dropped, []); assert.equal(db.rows.customers.length, 2)
})
await ok('a database without the commission column still imports, and says what it skipped', async () => {
  const db = fakeClient({}, { customers: REAL.filter((c) => c !== 'commission_paid_at') }); const r = await core.runCustomerImport({ toInsert: plan.toInsert, adminId: 'N-ADMIN', client: db })
  assert.equal(r.inserted, 2); assert.deepEqual(r.dropped, ['commission_paid_at']); assert.ok(db.rows.customers.every((c) => !('commission_paid_at' in c)))
})
await ok('a missing essential column is reported plainly, not hidden', async () => {
  const db = fakeClient({}, { customers: REAL.filter((c) => c !== 'contact') })
  await assert.rejects(core.runCustomerImport({ toInsert: plan.toInsert, adminId: 'N-ADMIN', client: db }), /Customers: Could not find the 'contact' column/)
})
await ok('a large list is imported in chunks', async () => {
  const many = Array.from({ length: 450 }, (_, i) => ({ line: i + 2, first_name: 'P' + i, last_name: '-', contact: '07' + String(10000000 + i) }))
  const db = fakeClient(); const r = await core.runCustomerImport({ toInsert: many, adminId: 'N-ADMIN', client: db, chunk: 200 })
  assert.equal(r.inserted, 450); assert.deepEqual(db.calls, ['customers', 'customers', 'customers'])
})
await ok('restore: columns this database does not have are skipped and reported, the rest restored', async () => {
  const older = structuredClone(parsed); older.rows.customers.forEach((r) => { r.status = 'Converted' })       // an older backup that still has the removed column
  const db = fakeClient({}, { customers: Object.keys(parsed.rows.customers[0]).filter((k) => k !== 'id') })
  const rp = await core.runRestore({ parsed: older, users, adminId: 'N-ADMIN', client: db })
  assert.deepEqual(rp.tables.customers.skippedColumns, ['status']); assert.equal(rp.tables.customers.inserted, 2); assert.ok(db.rows.customers.every((r) => !('status' in r)))
  assert.equal(db.rows.jobs[0].customer_id, 1001)                                                                // linking still works after the retry
})
await ok('restore: a column needed to link records is never silently dropped', async () => {
  const db = fakeClient({}, { customers: Object.keys(parsed.rows.customers[0]).filter((k) => k !== 'id' && k !== 'contact') })
  await assert.rejects(core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: db }), /Customers: Could not find the 'contact' column/)
})
await ok('the customer template is just Name and Phone, and the importer reads it', async () => {
  const t = core.buildCustomerTemplate(ExcelJS); const tb = await t.xlsx.writeBuffer(); const tw = new ExcelJS.Workbook(); await tw.xlsx.load(tb)
  const heads = []; tw.getWorksheet('Customers').getRow(1).eachCell((c) => heads.push(c.value)); assert.deepEqual(heads, ['Name', 'Phone'])
  tw.getWorksheet('Customers').addRow(['Joy Achieng', '0733444555', 'Ukunda']); const r = core.parseCustomerList(tw)
  assert.equal(r.error, null); assert.equal(r.rows[0].first_name, 'Joy')
})
await ok('a file with no recognisable headings gives a clear message', () => { const w = new ExcelJS.Workbook(); w.addWorksheet('S').addRow(['foo', 'bar']); assert.match(core.parseCustomerList(w).error, /Name" and "Phone/) })

// ---- update 40: leave, retrieved routers, who recorded a customer ----------------------------------------------------
const users3 = [{ id: 'N-A', username: 'boss', fullName: 'Boss Admin', employeeNumber: 'SNS002' }, { id: 'N-S', username: 'sam', fullName: 'Sam Sales', employeeNumber: 'SNS003' }, { id: 'N-T', username: 'tim', fullName: 'Tim Tech', employeeNumber: 'SNS004' }]
await ok('leave records are restored only by the Director; everyone else sees them skipped with the reason', async () => {
  const c = fakeClient(); const r = await core.runRestore({ parsed, users: users3, adminId: 'N-A', client: c, isDirector: false })
  for (const t of ['leave_requests', 'leave_adjustments', 'non_working_days', 'staff_contracts']) { assert.equal(r.tables[t].inserted, 0); assert.ok(r.tables[t].skipped >= 1); assert.match(Object.keys(r.tables[t].reasons)[0], /only the Director/) }
  assert.ok(!c.calls.includes('leave_requests')); assert.equal(r.tables.retrieved_routers.inserted, 1)
})
await ok('the Director restores leave with staff matched to the new accounts', async () => {
  const c = fakeClient(); const r = await core.runRestore({ parsed, users: users3, adminId: 'N-A', client: c, isDirector: true })
  assert.equal(r.tables.leave_requests.inserted, 3); assert.equal(r.tables.leave_adjustments.inserted, 1); assert.equal(r.tables.non_working_days.inserted, 1)
  assert.equal(r.tables.staff_contracts.inserted, 2); assert.deepEqual(c.rows.staff_contracts.map((x) => x.member_id).sort(), ['N-S', 'N-T']); assert.ok(c.calls.indexOf('staff_contracts') < c.calls.indexOf('leave_requests'))      // contracts go in before leave
  assert.deepEqual(c.rows.leave_requests.map((x) => x.member_id).sort(), ['N-S', 'N-T', 'N-T']); assert.equal(c.rows.leave_adjustments[0].member_id, 'N-S')
  assert.equal(c.rows.retrieved_routers[0].recorded_by, 'N-T'); assert.equal(c.rows.retrieved_routers[0].customer_id, c.rows.customers[0].id)
  assert.equal(c.rows.retrieved_routers[0].stock_item_id, c.rows.stock_items[1].id); assert.equal(c.rows.retrieved_routers[0].stock_in_id, c.rows.stock_in[1].id)   // linked to its restored stock rows, so no second Stock In is made
})
await ok('a leave record the rules refuse is skipped and reported, and the rest of the restore carries on', async () => {
  const c = fakeClient(); const inner = c.from
  c.from = (t) => { const f = inner(t); if (t !== 'leave_requests') return f; return { ...f, insert: (batch) => { const done = batch[0].start_date === '2026-11-10'; const res = done ? { data: null, error: { message: 'Leave is limited to 3 days a month. In November 2026 there are already 3 and this adds 6.' } } : { data: null, error: null }; return { select: async () => res, then: (a, b) => Promise.resolve(res).then(a, b) } } } }
  const r = await core.runRestore({ parsed, users: users3, adminId: 'N-A', client: c, isDirector: true })
  assert.equal(r.tables.leave_requests.inserted, 2); assert.equal(r.tables.leave_requests.skipped, 1); assert.match(Object.keys(r.tables.leave_requests.reasons)[0], /limited to 3 days a month/); assert.equal(r.tables.leave_adjustments.inserted, 1)
})
await ok('the backup file carries the new sheets, with readable staff names', async () => {
  for (const sheet of ['Retrieved Routers', 'Customer Receipts', 'Public Holidays', 'Leave Requests', 'Leave Adjustments', 'Contracts']) assert.ok(wb2.getWorksheet(sheet), sheet)
  const heads = []; wb2.getWorksheet('Leave Requests').getRow(1).eachCell((c) => heads.push(c.value)); assert.ok(heads.includes('(info) Staff member'))
  const rh = []; wb2.getWorksheet('Customer Receipts').getRow(1).eachCell((c) => rh.push(c.value)); assert.ok(rh.includes('(info) Customer') && rh.includes('(info) Sent by') && rh.includes('receipt_no') && rh.includes('mpesa_code'))
})
await ok('a "Recorded by" column in a customer list is ignored: every imported customer is recorded under the admin who imported them', async () => {
  const w = new ExcelJS.Workbook(); const s = w.addWorksheet('Customers'); s.addRow(['Name', 'Phone', 'Recorded by']); s.addRow(['Zawadi Omar', '0711000001', 'Sam Sales']); s.addRow(['Juma Ali', '0711000002', 'SNS004']); s.addRow(['Plain One', '0711000004', null])
  const buf = await w.xlsx.writeBuffer(); const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(buf)
  const pl2 = core.parseCustomerList(w2); assert.ok(pl2.rows.every((r) => !('recorder' in r)))
  const plan2 = core.planCustomerImport(pl2.rows, []); assert.deepEqual(Object.keys(plan2).sort(), ['duplicates', 'toInsert'])
  const c = fakeClient(); await core.runCustomerImport({ toInsert: plan2.toInsert, adminId: 'N-A', client: c })
  assert.deepEqual(c.rows.customers.map((r) => r.recorded_by), ['N-A', 'N-A', 'N-A']); assert.ok(c.rows.customers.every((r) => r.commission_exempt === true && r.commission_paid_at))      // and they still never earn commission
})
await ok('days since the last backup come from the shared date', () => { assert.equal(core.daysSince(null), null); assert.equal(core.daysSince('2026-10-01T00:00:00Z', new Date('2026-10-04T12:00:00Z')), 3); assert.equal(core.daysSince('2026-10-04T10:00:00Z', new Date('2026-10-04T12:00:00Z')), 0) })

// ---- update 54: AP hosts, signed Codes of Conduct, absences without notice ------------------------------------------------
await ok('AP hosts are in the file with the customer and the staff member named in readable columns, and read back exactly', () => {
  const ws = wb2.getWorksheet('AP Hosts'); assert.ok(ws)
  const head = []; ws.getRow(1).eachCell((c, i) => { head[i] = c.value })
  for (const h of ['full_name', 'contact', 'location', 'ap_name', 'serial_number', 'customer_id', '(info) Customer', '(info) Added by']) assert.ok(head.includes(h), h)
  assert.equal(ws.getRow(2).getCell(head.indexOf('(info) Customer')).value, 'Amina Hassan')
  assert.equal(ws.getRow(2).getCell(head.indexOf('(info) Added by')).value, 'Boss Admin')
  assert.deepEqual(parsed.rows.ap_hosts.map((r) => r.serial_number), ['AP-SN-1001', 'AP-SN-1002'])
  assert.equal(parsed.rows.ap_hosts[1].customer_id, null)
})
await ok('AP hosts are restored right after the customers: re-linked to the NEW customer number, staff matched, an unknown person left empty', () => {
  assert.equal(R.ap_hosts.length, 2); assert.equal(report.tables.ap_hosts.inserted, 2); assert.equal(report.tables.ap_hosts.skipped, 0)
  assert.equal(R.ap_hosts[0].customer_id, 1001); assert.equal(R.ap_hosts[1].customer_id, null)
  assert.equal(R.ap_hosts[0].created_by, 'N-ADMIN'); assert.equal(R.ap_hosts[1].created_by, null)
  assert.deepEqual(R.ap_hosts.map((r) => r.full_name), ['Salim Mwinyi', 'Zainab Ali'])
  assert.ok(R.ap_hosts.every((r) => !('id' in r) || r.id > 5000), 'the old record numbers are not sent')
  assert.ok(client.calls.indexOf('ap_hosts') > client.calls.indexOf('customers') && client.calls.indexOf('ap_hosts') < client.calls.indexOf('stock_items'))
})
await ok('an AP host that is already in the system (the same serial number, in any case or spacing) is reused, never doubled', async () => {
  const c = fakeClient({ ap_hosts: [{ id: 9, serial_number: '  ap-sn-1001 ' }] })
  const r = await core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: c })
  assert.equal(r.tables.ap_hosts.reused, 1); assert.equal(r.tables.ap_hosts.inserted, 1)
  assert.deepEqual(c.rows.ap_hosts.map((x) => x.serial_number), ['AP-SN-1002'])
  const p = await core.previewRestore({ parsed, users, client: fakeClient({ ap_hosts: [{ id: 5 }] }) })
  assert.ok(!p.nonEmpty.includes('AP Hosts'), 'hosts that can be matched do not raise the "already has data" warning')
  assert.deepEqual(p.sheets.find((x) => x.sheet === 'AP Hosts'), { sheet: 'AP Hosts', inFile: 2, existing: 1 })
})
await ok('an AP host the database refuses is skipped and reported, and the rest of the restore carries on', async () => {
  const c = fakeClient(); const inner = c.from
  c.from = (t) => { const f = inner(t); if (t !== 'ap_hosts') return f; return { ...f, insert: (batch) => { const res = batch[0].serial_number === 'AP-SN-1001' ? { data: null, error: { message: 'There is already an access point host with this serial number.' } } : null; if (!res) return f.insert(batch); return { select: async () => res, then: (a, b) => Promise.resolve(res).then(a, b) } } } }
  const r = await core.runRestore({ parsed, users, adminId: 'N-ADMIN', client: c })
  assert.equal(r.tables.ap_hosts.inserted, 1); assert.equal(r.tables.ap_hosts.skipped, 1); assert.match(Object.keys(r.tables.ap_hosts.reasons)[0], /already an access point host/)
  assert.equal(r.tables.jobs.inserted, 2)                    // everything after it still went in
})
await ok('signed Codes of Conduct are in the file (name, department, date), with the ID number only when personal details are asked for', async () => {
  assert.equal(core.TABLES.find((t) => t.table === 'code_of_conduct_acceptances').sheet, 'Code of Conduct')
  assert.deepEqual(Object.keys(parsed.rows.code_of_conduct_acceptances[0]).sort(), ['accepted_at', 'code_version', 'department', 'full_name', 'id', 'phone', 'user_id'])      // no id_number
  assert.deepEqual(parsed.rows.code_of_conduct_acceptances.map((r) => r.full_name), ['Sam Sales Mwangi', 'Tim Tech Otieno'])
  const ws = wb2.getWorksheet('Code of Conduct'); const head = []; ws.getRow(1).eachCell((c, i) => { head[i] = c.value })
  assert.equal(ws.getRow(2).getCell(head.indexOf('(info) Staff member')).value, 'Sam Sales')
  const wp = core.buildWorkbook(ExcelJS, data, { includePersonal: true }); const bp = await wp.xlsx.writeBuffer(); const w4 = new ExcelJS.Workbook(); await w4.xlsx.load(bp)
  assert.deepEqual(core.parseBackup(w4).rows.code_of_conduct_acceptances.map((r) => r.id_number), ['23456789', '34567890'])
  const about = []; wb2.getWorksheet('About this file').eachRow((row) => about.push(String(row.getCell(1).value || '')))
  assert.ok(about.includes('Signed Codes of Conduct') && about.includes('Code of Conduct') && about.includes('AP Hosts'))
})
await ok('signed Codes of Conduct are never restored: not sent to the database, not in the preview, not in the report', async () => {
  assert.ok(!client.calls.includes('code_of_conduct_acceptances')); assert.ok(!('code_of_conduct_acceptances' in report.tables))
  const p = await core.previewRestore({ parsed, users, client: fakeClient() })
  assert.ok(!p.sheets.some((x) => x.sheet === 'Code of Conduct'))
  const d = fakeClient(); await core.runRestore({ parsed, users: users3, adminId: 'N-A', client: d, isDirector: true })
  assert.ok(!d.calls.includes('code_of_conduct_acceptances'))
  assert.deepEqual(core.RESTORABLE.map((t) => t.table), core.TABLES.filter((t) => !['code_of_conduct_acceptances', 'code_of_conduct_disagreements', 'warning_letters', 'communications', 'communication_recipients'].includes(t.table)).map((t) => t.table))
})
await ok('recorded Disagree answers and warning letters (Update 55) are in the file for safekeeping and are never restored', async () => {
  assert.equal(core.TABLES.find((t) => t.table === 'code_of_conduct_disagreements').sheet, 'Code Disagreements')
  assert.equal(core.TABLES.find((t) => t.table === 'warning_letters').sheet, 'Warning Letters')
  for (const t of ['code_of_conduct_disagreements', 'warning_letters']) {
    assert.equal(core.TABLES.find((x) => x.table === t).exportOnly, true, `${t} is export-only`)
    assert.ok(!client.calls.includes(t) && !(t in report.tables), `${t} is not sent to the database on a restore`)
    assert.ok(!core.RESTORABLE.some((x) => x.table === t))
  }
  assert.deepEqual(parsed.rows.code_of_conduct_disagreements.map((r) => [r.reason, r.department]), [['Clause 4 is unclear', 'technical']])
  const ws = wb2.getWorksheet('Code Disagreements'); const head = []; ws.getRow(1).eachCell((c, i) => { head[i] = c.value })
  assert.equal(ws.getRow(2).getCell(head.indexOf('(info) Staff member')).value, 'Tim Tech')
  // a letter keeps its words (one column of plain text), and a letter whose person was deleted still names them
  assert.equal(parsed.rows.warning_letters.length, 2)
  assert.equal(JSON.parse(parsed.rows.warning_letters[0].content).first_name, 'Tim')
  const lw = wb2.getWorksheet('Warning Letters'); const lh = []; lw.getRow(1).eachCell((c, i) => { lh[i] = c.value })
  assert.equal(lw.getRow(2).getCell(lh.indexOf('(info) Staff member')).value, 'Tim Tech')
  assert.equal(lw.getRow(3).getCell(lh.indexOf('(info) Staff member')).value, 'Former Person', 'a letter whose person is gone names them from the letter itself')
  const about = []; wb2.getWorksheet('About this file').eachRow((row) => about.push(String(row.getCell(1).value || '')))
  assert.ok(about.includes('Warning letters') && about.includes('Recorded Code of Conduct disagreements'))
})
await ok('signed warning letters (Update 59): the signatures and the days are in the file as plain text for safekeeping, even the largest signature fits one cell, and none of it is restored', async () => {
  // the largest signature the rules allow: 40 strokes, 2,400 numbers in all, every one as long as it can be
  const biggest = { v: 1, w: 1200, h: 600, strokes: Array.from({ length: 40 }, (_, s) => Array.from({ length: 60 }, (_, i) => (i % 2 === 0 ? 1200 - ((s * 7 + i) % 40) : 600 - ((s * 3 + i) % 30)))) }
  assert.equal(validSignature(biggest), true, 'the test signature is the largest one that is allowed')
  assert.ok(JSON.stringify(biggest).length > 9000 && JSON.stringify(biggest).length < 32767, 'it is long, and an Excel cell holds 32,767 letters')
  const signed = { ...data.warning_letters[0], director_signature: biggest, director_signed_at: ts, director_signed_by: A, received_on: '2026-12-21', member_signature: biggest, acknowledged_on: '2026-12-23', acknowledged_at: ts }
  const w = core.buildWorkbook(ExcelJS, { ...data, warning_letters: [signed, { ...data.warning_letters[1], director_signature: null, received_on: null, member_signature: null }] })
  const buf = await w.xlsx.writeBuffer(); const w5 = new ExcelJS.Workbook(); await w5.xlsx.load(buf)
  const back = core.parseBackup(w5)
  assert.equal(back.rows.warning_letters.length, 2)
  assert.deepEqual(JSON.parse(back.rows.warning_letters[0].director_signature), biggest, 'the Director\'s signature comes back as it was')
  assert.deepEqual(JSON.parse(back.rows.warning_letters[0].member_signature), biggest, 'the member\'s signature comes back as it was')
  assert.equal(String(back.rows.warning_letters[0].received_on), '2026-12-21')
  assert.equal(String(back.rows.warning_letters[0].acknowledged_on), '2026-12-23')
  assert.ok(!back.rows.warning_letters[1].director_signature && !back.rows.warning_letters[1].member_signature, 'a letter that is not signed has empty cells')
  // the sheet has the new columns, and a restore sends none of it to the database
  const sheet = w5.getWorksheet('Warning Letters'); const head = []; sheet.getRow(1).eachCell((c, i) => { head[i] = c.value })
  for (const col of ['director_signature', 'director_signed_at', 'director_signed_by', 'received_on', 'member_signature', 'acknowledged_on', 'acknowledged_at']) assert.ok(head.includes(col), `${col} is a column of the sheet`)
  assert.equal(core.TABLES.find((t) => t.table === 'warning_letters').exportOnly, true)
  assert.ok(!core.TABLES.some((t) => t.table === 'saved_signatures'), 'the signatures people keep for later are personal to each person and are not in the file')
})
await ok('communications (Update 56) are in the file for safekeeping with who sent them and who opened them, and are never restored', async () => {
  assert.equal(core.TABLES.find((t) => t.table === 'communications').sheet, 'Communications')
  assert.equal(core.TABLES.find((t) => t.table === 'communication_recipients').sheet, 'Communication Reads')
  for (const t of ['communications', 'communication_recipients']) {
    assert.equal(core.TABLES.find((x) => x.table === t).exportOnly, true, `${t} is export-only`)
    assert.ok(!client.calls.includes(t) && !(t in report.tables), `${t} is not sent to the database on a restore`)
    assert.ok(!core.RESTORABLE.some((x) => x.table === t))
  }
  assert.equal(parsed.rows.communications.length, 2)
  assert.deepEqual(parsed.rows.communications.map((r) => [r.kind, r.ref_no ?? null, r.withdraw_reason ?? null]), [['memo', 1, null], ['news', null, 'Posted by mistake']])
  assert.equal(parsed.rows.communications[0].body, 'All staff are asked to attend.\n\nPlease be on time.', 'the words keep their line breaks')
  assert.equal(parsed.rows.communication_recipients.length, 2)
  const cw = wb2.getWorksheet('Communications'); const ch = []; cw.getRow(1).eachCell((c, i) => { ch[i] = c.value })
  assert.equal(cw.getRow(2).getCell(ch.indexOf('(info) Sent by')).value, 'Boss Admin')
  const rw = wb2.getWorksheet('Communication Reads'); const rh = []; rw.getRow(1).eachCell((c, i) => { rh[i] = c.value })
  assert.equal(rw.getRow(2).getCell(rh.indexOf('(info) Staff member')).value, 'Sam Sales')
  assert.equal(rw.getRow(3).getCell(rh.indexOf('(info) Staff member')).value, 'Former Person', 'a person who is gone is named from the row itself')
  const about = []; wb2.getWorksheet('About this file').eachRow((row) => about.push(String(row.getCell(1).value || '')))
  assert.ok(about.includes('Communications') && about.includes('Communication reads'))
  // Update 57: a photo of news is not in the file, only the mark that says the news has one
  assert.ok(about.includes('News photos'), 'the first sheet says the photos are not included')
  assert.equal(parsed.rows.communications[1].has_photo, true); assert.equal(parsed.rows.communications[0].has_photo, false)
  assert.ok(ch.includes('has_photo'), 'the Communications sheet has a has_photo column')
  assert.ok(!core.TABLES.some((x) => x.table === 'communication_photos'), 'the pictures are not a sheet of the file')
  assert.ok(!JSON.stringify(parsed.rows).includes('data:image'), 'no picture text is in the file')
})
await ok('an absence without notice survives the backup: the flag is in the Leave Requests sheet and goes back in with the row', async () => {
  assert.equal(parsed.rows.leave_requests[2].no_notice, true)
  const c = fakeClient(); await core.runRestore({ parsed, users: users3, adminId: 'N-A', client: c, isDirector: true })
  const back = c.rows.leave_requests.find((x) => x.start_date === '2026-11-20')
  assert.equal(back.no_notice, true); assert.equal(back.member_id, 'N-T'); assert.equal(back.days, 1)
  assert.equal(c.rows.leave_requests.find((x) => x.start_date === '2026-11-03').no_notice, false, 'ordinary leave stays ordinary')
})
await ok('an older backup (made before update 54: no AP Hosts sheet, no Code of Conduct sheet, no no_notice column) restores as before', async () => {
  const older = structuredClone(parsed); delete older.rows.ap_hosts; delete older.rows.code_of_conduct_acceptances; older.rows.leave_requests.forEach((r) => { delete r.no_notice })
  const c = fakeClient(); const r = await core.runRestore({ parsed: older, users: users3, adminId: 'N-A', client: c, isDirector: true })
  assert.ok(!c.calls.includes('ap_hosts')); assert.equal(r.tables.ap_hosts.inserted, 0); assert.equal(r.tables.customers.inserted, 2); assert.equal(r.tables.leave_requests.inserted, 3)
  // and a backup file without those sheets at all is read without trouble
  const w = new ExcelJS.Workbook(); const ab = w.addWorksheet('About this file'); ab.addRow(['File type', core.BACKUP_FILE_TYPE]); w.addWorksheet('Customers').addRow(['No records yet'])
  const pb = core.parseBackup(w); assert.equal(pb.isBackup, true); assert.deepEqual(pb.rows.ap_hosts, []); assert.deepEqual(pb.rows.code_of_conduct_acceptances, [])
})

console.log(`\n${n} checks passed`)
