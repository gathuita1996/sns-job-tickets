// Update 54: AP Hosts (Customers > AP Hosts). The people who host one of our access points: full name, contact, location, AP name and serial
// number, and optionally the customer the host is. Only admins see and change the list.
// Plain logic only (no browser, no database): the rules and the wording (src/lib/apHosts.js), the way the app reads and writes a host
// (src/lib/mappers.js), the SQL file that gives the real database the same rules (supabase/update-54-migration.sql), and the way the
// screens and the app use them. The same rules are also run against a real PostgreSQL by the maintainer's database tests (they run the
// app's own form rules next to the database and compare); those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AP_HOST_FIELDS, AP_HOST_LOCATION_SUGGESTIONS, AP_HOST_NEEDS_UPDATE, apHostErrorMessage, apHostLoadMessage, applyCustomer, customerPlainName,
  emptyApHostForm, filterApHosts, formFromApHost, serialKey, sortApHosts, validateApHost,
} from '../src/lib/apHosts.js'
import { LOCATIONS } from '../src/lib/helpers.js'
import { apHostToDbFields, mapApHost } from '../src/lib/mappers.js'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const section = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = to ? text.indexOf(to, a + from.length) : text.length; return text.slice(a, b < 0 ? text.length : b) }
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

const FULL = { customerId: '', fullName: 'Salim Mwangi', contact: '0712 345 678', location: 'Diani Beach Road', apName: 'AP-Diani-01', serialNumber: 'SN-1001' }
const HOSTS = [
  { id: 1, fullName: 'Salim Mwangi', contact: '0712 345 678', location: 'Diani', apName: 'AP-Diani-01', serialNumber: 'SN-1001', customerId: null, createdAt: '2026-12-01T08:00:00+00:00' },
  { id: 2, fullName: 'Mama Neema', contact: '0722 000 111', location: 'Ukunda', apName: 'AP-Ukunda-02', serialNumber: 'sn-1002', customerId: 7, createdAt: '2026-12-05T08:00:00+00:00' },
  { id: 3, fullName: 'Juma Ali', contact: '0733 999 888', location: 'Msambweni', apName: 'AP-Msa-03', serialNumber: 'SN-1003', customerId: null, createdAt: '2026-12-05T08:00:00+00:00' },
]

// ======================================================================================================================
// 1. The rules
// ======================================================================================================================
await ok('the form asks for the five things in the order they were asked for: full name, contact, location, AP name, serial number', () => {
  assert.deepEqual(AP_HOST_FIELDS.map((f) => f.key), ['fullName', 'contact', 'location', 'apName', 'serialNumber'])
  assert.deepEqual(AP_HOST_FIELDS.map((f) => f.label), ['Full name', 'Contact', 'Location', 'AP name', 'Serial number'])
  for (const f of AP_HOST_FIELDS) assert.ok(f.required && /\.$/.test(f.required), f.key)
  assert.deepEqual(emptyApHostForm(), { customerId: '', fullName: '', contact: '', location: '', apName: '', serialNumber: '' })
  assert.equal(AP_HOST_LOCATION_SUGGESTIONS, LOCATIONS, 'the places already used for customers are offered as suggestions')
})

await ok('a host with all five boxes filled in is accepted, and what is saved is what was typed with the spaces round each box taken off', () => {
  const v = validateApHost({ ...FULL, fullName: '  Salim Mwangi ', serialNumber: '\tSN-1001\n' }, [])
  assert.equal(v.ok, true)
  assert.deepEqual(v.errors, {})
  assert.deepEqual(v.clean, { customerId: null, fullName: 'Salim Mwangi', contact: '0712 345 678', location: 'Diani Beach Road', apName: 'AP-Diani-01', serialNumber: 'SN-1001' })
})

await ok('every one of the five boxes is required: empty, spaces, tabs and line breaks all count as empty, each with its own message', () => {
  for (const f of AP_HOST_FIELDS) {
    for (const blank of ['', ' ', '   ', '\t', '\n', ' \r\n\t ', null, undefined]) {
      const v = validateApHost({ ...FULL, [f.key]: blank }, [])
      assert.equal(v.ok, false, `${f.key} ${JSON.stringify(blank)}`)
      assert.deepEqual(Object.keys(v.errors), [f.key], `only ${f.key} is wrong`)
      assert.equal(v.errors[f.key], f.required)
    }
  }
  const all = validateApHost(emptyApHostForm(), [])
  assert.deepEqual(Object.keys(all.errors), ['fullName', 'contact', 'location', 'apName', 'serialNumber'], 'all five are reported at once, in order')
})

await ok('the customer is optional, and is saved as a number (or as nothing)', () => {
  assert.equal(validateApHost({ ...FULL, customerId: '' }, []).clean.customerId, null)
  assert.equal(validateApHost({ ...FULL, customerId: '42' }, []).clean.customerId, 42)
  assert.equal(validateApHost({ ...FULL, customerId: 42 }, []).clean.customerId, 42)
  assert.equal(validateApHost({ ...FULL, customerId: 'abc' }, []).clean.customerId, null, 'something that is not a customer number is not saved as one')
  assert.equal(validateApHost({ ...FULL, customerId: undefined }, []).ok, true)
})

await ok('a serial number is on the list once, whatever the capital letters or the spaces round it; the host being edited does not count against itself', () => {
  for (const variant of ['SN-1001', 'sn-1001', ' SN-1001 ', 'Sn-1001\t', 'sN-1002']) {
    const v = validateApHost({ ...FULL, serialNumber: variant }, HOSTS)
    assert.equal(v.ok, false, variant)
    assert.match(v.errors.serialNumber, /^This serial number is already on the list \(.+\)\.$/, variant)
  }
  assert.equal(validateApHost({ ...FULL, serialNumber: 'SN-1001' }, HOSTS).errors.serialNumber, 'This serial number is already on the list (Salim Mwangi, AP-Diani-01).', 'it says who has it, so the right one can be found')
  assert.equal(validateApHost({ ...FULL, serialNumber: 'sn-1002' }, HOSTS).errors.serialNumber, 'This serial number is already on the list (Mama Neema, AP-Ukunda-02).')
  assert.equal(validateApHost({ ...FULL, serialNumber: 'SN-1001A' }, HOSTS).ok, true, 'a different serial number is fine')
  assert.equal(validateApHost({ ...FULL, serialNumber: 'SN 1001' }, HOSTS).ok, true, 'a space in the middle makes it a different number')
  assert.equal(validateApHost({ ...FULL, serialNumber: ' sn-1001 ' }, HOSTS, 1).ok, true, 'editing host 1: its own serial number is not "taken"')
  assert.equal(validateApHost({ ...FULL, serialNumber: 'SN-1003' }, HOSTS, 1).ok, false, '...but another host\'s is')
  assert.equal(validateApHost({ ...FULL, serialNumber: '' }, HOSTS).errors.serialNumber, 'Enter the serial number of the AP.', 'an empty serial number is "empty", not "taken"')
  assert.equal(serialKey('  SN-1001 \n'), 'sn-1001')
  assert.equal(serialKey(null), '')
})

await ok('choosing one of our customers fills in the name, contact and location, and everything can still be changed', () => {
  const blank = emptyApHostForm()
  const c = { id: 7, firstName: 'Neema', lastName: 'Wanjiru', contact: '0722 000 111', location: 'Ukunda' }
  assert.deepEqual(applyCustomer(blank, c), { customerId: '7', fullName: 'Neema Wanjiru', contact: '0722 000 111', location: 'Ukunda', apName: '', serialNumber: '' })
  const typed = { ...blank, apName: 'AP-1', serialNumber: 'S1' }
  const after = applyCustomer(typed, c)
  assert.equal(after.apName, 'AP-1', 'what was typed in the AP boxes is kept')
  assert.equal(after.serialNumber, 'S1')
  assert.equal(applyCustomer(after, { ...c, id: 8, firstName: 'Omar', lastName: 'Said' }).fullName, 'Omar Said', 'choosing another customer replaces the details')
  assert.equal(applyCustomer({ ...blank, location: 'Kinondo' }, { ...c, location: 'Not specified' }).location, 'Kinondo', 'a customer whose place was never given ("Not specified") does not overwrite it')
  assert.equal(applyCustomer({ ...blank, contact: '0700' }, { ...c, contact: '' }).contact, '0700', 'nor does one with no contact')
  assert.equal(applyCustomer(blank, { id: 9, firstName: 'Bakari', lastName: '-', contact: '0711', location: 'Diani' }).fullName, 'Bakari', 'a customer with one name (stored with "-" as the last name) is just that name')
  assert.equal(customerPlainName({ firstName: 'Bakari', lastName: '-' }), 'Bakari')
  assert.equal(customerPlainName({ firstName: ' Neema ', lastName: ' Wanjiru ' }), 'Neema Wanjiru')
  assert.equal(customerPlainName(null), '')
  const filled = applyCustomer(blank, c)
  assert.deepEqual(applyCustomer(filled, null), { ...filled, customerId: '' }, 'choosing "Not a customer" only unlinks: nothing that was typed is thrown away')
})

await ok('editing starts from the host as it is stored', () => {
  assert.deepEqual(formFromApHost(HOSTS[1]), { customerId: '7', fullName: 'Mama Neema', contact: '0722 000 111', location: 'Ukunda', apName: 'AP-Ukunda-02', serialNumber: 'sn-1002' })
  assert.equal(formFromApHost(HOSTS[0]).customerId, '', 'a host who is not a customer has no customer chosen')
  assert.deepEqual(formFromApHost({}), emptyApHostForm())
})

await ok('the list shows the newest host first, and the highest number first when two were added at the same moment', () => {
  assert.deepEqual(sortApHosts(HOSTS).map((h) => h.id), [3, 2, 1])
  assert.deepEqual(HOSTS.map((h) => h.id), [1, 2, 3], 'the list that was given is not changed')
  assert.deepEqual(sortApHosts([{ id: 1, createdAt: '' }, { id: 2 }]).map((h) => h.id), [2, 1], 'hosts with no date still sort')
})

await ok('the search box looks in every column, in capitals or not, and in the name of the customer the host is linked to', () => {
  const customers = new Map([[7, { id: 7, firstName: 'Neema', lastName: 'Wanjiru' }]])
  const ids = (q) => filterApHosts(HOSTS, customers, q).map((h) => h.id)
  assert.deepEqual(ids(''), [1, 2, 3])
  assert.deepEqual(ids('   '), [1, 2, 3])
  assert.deepEqual(ids('salim'), [1], 'full name')
  assert.deepEqual(ids('0733'), [3], 'contact')
  assert.deepEqual(ids('ukunda'), [2], 'location')
  assert.deepEqual(ids('ap-msa'), [3], 'AP name')
  assert.deepEqual(ids('SN-1003'), [3], 'serial number')
  assert.deepEqual(ids('SN-100'), [1, 2, 3])
  assert.deepEqual(ids('wanjiru'), [2], 'the linked customer\'s name, though the host\'s own name is different')
  assert.deepEqual(ids('nobody'), [])
})

await ok('when the database refuses, the person is told why in plain words', () => {
  assert.equal(apHostErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint "ap_hosts_serial_unique"' }), 'There is already an access point host with this serial number.')
  assert.equal(apHostErrorMessage({ message: 'duplicate key value violates unique constraint "ap_hosts_serial_unique"' }), 'There is already an access point host with this serial number.')
  assert.match(apHostErrorMessage({ code: '23514', message: 'new row for relation "ap_hosts" violates check constraint "ap_hosts_filled"' }), /^Every box needs something in it: full name, contact, location, AP name and serial number\.$/)
  assert.equal(apHostErrorMessage({ code: '42501', message: 'new row violates row-level security policy for table "ap_hosts"' }), 'Only an admin can add, change or remove access point hosts.')
  assert.equal(apHostErrorMessage({ message: 'new row violates row-level security policy' }), 'Only an admin can add, change or remove access point hosts.')
  assert.equal(apHostErrorMessage({ code: 'whatever', message: 'boom' }), 'Could not save the host. Please try again.')
  assert.equal(apHostErrorMessage(null), 'Could not save the host. Please try again.')
  assert.equal(apHostErrorMessage(undefined, 'Custom.'), 'Custom.')
})

await ok('a database that has not had update 54 yet is told so, when saving and when reading the list (the list reading throws an Error with the database\'s words)', () => {
  assert.equal(AP_HOST_NEEDS_UPDATE, 'This needs update 54 in the database: run supabase/update-54-migration.sql first.')
  for (const e of [
    { code: 'PGRST205', message: "Could not find the table 'public.ap_hosts' in the schema cache" },
    { code: '42P01', message: 'relation "public.ap_hosts" does not exist' },
    new Error('ap_hosts: Could not find the table \'public.ap_hosts\' in the schema cache'),
    new Error('ap_hosts: relation "public.ap_hosts" does not exist'),
  ]) {
    assert.equal(apHostErrorMessage(e), AP_HOST_NEEDS_UPDATE)
    assert.equal(apHostLoadMessage(e), AP_HOST_NEEDS_UPDATE)
  }
  assert.equal(apHostLoadMessage(new Error('ap_hosts: Failed to fetch')), 'The AP hosts could not be loaded. Check the connection and try again.')
  assert.equal(apHostLoadMessage(null), 'The AP hosts could not be loaded. Check the connection and try again.')
})

// ======================================================================================================================
// 2. How the app reads and writes a host
// ======================================================================================================================
await ok('the app reads a host the way the database holds it, and a host who is not a customer has no customer', () => {
  const row = { id: 5, full_name: 'Salim Mwangi', contact: '0712', location: 'Diani', ap_name: 'AP-1', serial_number: 'SN-1', customer_id: null, created_by: 'u-1', created_at: '2026-12-14T09:00:00+00:00' }
  assert.deepEqual(mapApHost(row), { id: 5, fullName: 'Salim Mwangi', contact: '0712', location: 'Diani', apName: 'AP-1', serialNumber: 'SN-1', customerId: null, createdBy: 'u-1', createdAt: '2026-12-14T09:00:00+00:00' })
  assert.equal(mapApHost({ ...row, customer_id: 12 }).customerId, 12)
  assert.equal(mapApHost({ ...row, customer_id: undefined }).customerId, null)
  assert.equal(mapApHost({ ...row, created_by: null }).createdBy, null)
})

await ok('the app writes only the six columns of a host (never who added it or when: the database does that)', () => {
  const f = apHostToDbFields(validateApHost({ ...FULL, customerId: '7', fullName: ' Salim  ', serialNumber: ' SN-9 ' }, []).clean)
  assert.deepEqual(Object.keys(f).sort(), ['ap_name', 'contact', 'customer_id', 'full_name', 'location', 'serial_number'])
  assert.deepStrictEqual(f, { full_name: 'Salim', contact: '0712 345 678', location: 'Diani Beach Road', ap_name: 'AP-Diani-01', serial_number: 'SN-9', customer_id: 7 })
  assert.equal(apHostToDbFields({ fullName: 'A', contact: 'B', location: 'C', apName: 'D', serialNumber: 'E' }).customer_id, null)
  // the customer's number is a number whichever way it arrives (a drop-down gives text), and "no customer" is null whichever way it is said
  const bare = { fullName: 'A', contact: 'B', location: 'C', apName: 'D', serialNumber: 'E' }
  assert.strictEqual(apHostToDbFields({ ...bare, customerId: '7' }).customer_id, 7)
  assert.strictEqual(apHostToDbFields({ ...bare, customerId: 12 }).customer_id, 12)
  assert.strictEqual(apHostToDbFields({ ...bare, customerId: '' }).customer_id, null)
  assert.strictEqual(apHostToDbFields({ ...bare, customerId: null }).customer_id, null)
  assert.strictEqual(apHostToDbFields({ ...bare, customerId: undefined }).customer_id, null)
  // whatever reaches the mapper is tidied here too (the database keeps what it is given), box by box
  const padded = apHostToDbFields({ fullName: '  Salim M  ', contact: ' 0712 345 678\t', location: '\nDiani ', apName: '  AP-1 ', serialNumber: '  SN-77  ', customerId: ' 7 ' })
  assert.deepStrictEqual(padded, { full_name: 'Salim M', contact: '0712 345 678', location: 'Diani', ap_name: 'AP-1', serial_number: 'SN-77', customer_id: 7 })
  assert.equal(apHostToDbFields({}).full_name, '', 'a missing box is an empty one, which the database refuses')
})

// ======================================================================================================================
// 3. The SQL: the same rules in the real database
// ======================================================================================================================
const mig = read('supabase/update-54-migration.sql')
const code = noComments(mig)
const table = section(code, 'create table if not exists public.ap_hosts', 'create index if not exists ap_hosts_customer_idx')

await ok('the database has the same five things, all required, and the customer, who added it and when', () => {
  for (const col of ['full_name', 'contact', 'location', 'ap_name', 'serial_number']) assert.match(table, new RegExp(`\\b${col}\\s+text not null`), col)
  assert.match(table, /customer_id\s+bigint references public\.customers\(id\) on delete set null/, 'if the customer is deleted the host stays and only the link is cleared')
  assert.match(table, /created_by\s+uuid references public\.profiles\(id\) on delete set null default auth\.uid\(\)/, 'the database says who added it')
  assert.match(table, /created_at\s+timestamptz not null default now\(\)/)
  assert.match(table, /id\s+bigint generated always as identity primary key/)
})

await ok('"empty" means the same in the database as on the screen: nothing but spaces, tabs and line breaks', () => {
  const check = section(table, 'constraint ap_hosts_filled check', ');')
  for (const col of ['full_name', 'contact', 'location', 'ap_name', 'serial_number']) assert.ok(check.includes(`${col} !~ '^[ \\t\\r\\n]*$'`), col)
})

await ok('a serial number is on the list once in the database too, whatever the capitals or the spaces round it', () => {
  assert.match(code, /create unique index if not exists ap_hosts_serial_unique on public\.ap_hosts \(lower\(btrim\(serial_number\)\)\);/)
})

await ok('only an admin can see, add, change or delete a host: one rule for all of it, and no rule for anybody else', () => {
  assert.match(code, /alter table public\.ap_hosts enable row level security;/)
  assert.match(code, /create policy "ap_hosts_admin_all" on public\.ap_hosts for all using \(public\.is_admin\(\)\) with check \(public\.is_admin\(\)\);/)
  assert.equal((code.match(/create policy "[^"]+" on public\.ap_hosts/g) || []).length, 1, 'that is the only rule on the table')
  assert.ok(!/grant\s+[^;]*public\.ap_hosts/i.test(code), 'nothing is granted to visitors by this script')
})

await ok('the script can be run again: the table, the index and the rule are all "if not exists" or dropped first', () => {
  assert.match(code, /drop policy if exists "ap_hosts_admin_all" on public\.ap_hosts;/)
  assert.ok(!/create table public\.ap_hosts/.test(code), 'never a plain create')
  assert.ok(!/drop table/i.test(code), 'and nothing is dropped')
})

// ======================================================================================================================
// 4. The screens and the app
// ======================================================================================================================
await ok('Customers has a tab "AP Hosts" after "By staff member", shown only when the app gives it the list (an admin)', () => {
  const tabs = read('src/components/CustomersTab.jsx')
  const a = tabs.indexOf('By staff member'), b = tabs.indexOf('AP Hosts')
  assert.ok(a > 0 && b > a, 'the tab comes after "By staff member"')
  const button = section(tabs, '{apHosts && <button', '</button>')
  assert.match(button, /role="tab"/)
  assert.match(button, /aria-selected=\{view === 'hosts'\}/)
  assert.match(button, /setView\('hosts'\)/)
  assert.match(button, /AP Hosts/)
  assert.match(tabs, /view === 'hosts' && apHosts \?/)
  assert.match(tabs, /apHosts = null/, 'no list given means no tab')
  assert.match(tabs, /<ApHosts rows=\{apHosts\.rows\}[^>]*onAdd=\{apHosts\.onAdd\} onUpdate=\{apHosts\.onUpdate\} onDelete=\{apHosts\.onDelete\}/)
  assert.match(read('src/components/AdminDashboard.jsx'), /apHosts=\{\(extras && extras\.apHosts\) \|\| null\}/)
})

await ok('the members\' portal knows nothing about hosts, and the app reads the list for admins only', () => {
  const member = read('src/components/MemberDashboard.jsx')
  assert.ok(!/apHosts|ApHosts|ap_hosts/.test(member))
  const app = read('src/App.jsx')
  assert.match(app, /await refreshReceiptMessages\(\)\n\s+await refreshApHosts\(\)\n\s+\} else \{\n\s+await refreshCommissionRate\(\)/, 'in the admin branch of loading, not the member branch')
  assert.match(app, /if \(currentUserRef\.current\.role === 'admin'\) \{ refreshAppSettings\(\); refreshReceipts\(\); refreshReceiptMessages\(\); refreshApHosts\(\); refreshConduct\(\) \}/, 'and when the app comes back to the front, for admins')
  assert.match(app, /apHosts: \{ rows: apHosts, error: apHostsError, onAdd: handleAddApHost, onUpdate: handleUpdateApHost, onDelete: handleDeleteApHost \}/)
  assert.match(app, /setApHosts\(\[\]\)/, 'signing out forgets the list')
})

await ok('the list has the five columns, who added each host, a search box, and an Add AP host button; a host who is a customer is marked', () => {
  const src = read('src/components/ApHosts.jsx')
  for (const h of ['Full name', 'Contact', 'Location', 'AP name', 'Serial number']) assert.ok(src.includes(h), h)
  assert.match(src, /Add AP host/)
  assert.match(src, /No AP hosts have been added yet\./)
  assert.match(src, /No AP hosts match\./)
  assert.match(src, /Customer<\/span>/, 'the "Customer" badge')
  assert.match(src, /Added by/)
  assert.match(src, /aria-label=\{`Edit \$\{h\.fullName\}`\}/)
  assert.match(src, /aria-label=\{`Delete \$\{h\.fullName\}`\}/)
  assert.match(src, /Remove this AP host\?/)
  assert.match(src, /filterApHosts\(/)
  assert.match(src, /sortApHosts\(/)
})

await ok('the form offers "Not a customer" and every customer, and fills in the host from the customer chosen; the five boxes come from the one list of fields', () => {
  const src = read('src/components/ApHosts.jsx')
  assert.match(src, /Not a customer/)
  assert.match(src, /applyCustomer\(/)
  assert.match(src, /validateApHost\(/)
  const at = AP_HOST_FIELDS.map((f) => src.indexOf(`<FormField label="${f.label}"`))
  assert.ok(at.every((i) => i > 0) && [...at].sort((a, b) => a - b).join() === at.join(), 'the five boxes are all on the form, in the order the list of fields gives')
  for (const f of AP_HOST_FIELDS) assert.ok(src.includes(`error={errors.${f.key}}`), `${f.key}: its own message is shown under it`)
  assert.match(src, /<datalist/, 'places are suggested, not forced')
  assert.match(src, /if \(answer && !answer\.ok\) setFailure\(answer\.message \|\| /, 'a refusal from the database is shown in the form, which stays open with what was typed')
  assert.match(src, /\{failure && <ErrorBanner message=\{failure\} \/>\}/)
  assert.match(src, /A customer who is no longer in the system/, 'a host whose customer has since been deleted from the system is not shown an empty choice')
})

await ok('while the database lacks update 54 the tab says so and offers no Add button', () => {
  const src = read('src/components/ApHosts.jsx')
  assert.match(src, /loadError === AP_HOST_NEEDS_UPDATE/)
  assert.match(src, /ErrorBanner/)
})

console.log(`${n} AP host checks passed`)
