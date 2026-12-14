// Update 54: a member can look at the customers they recorded, but cannot edit or delete them: that is for an admin.
// Plain logic and plain files only (no browser, no database): the SQL that gives the real database the same rule
// (supabase/update-54-migration.sql: the two rules that let a member change their own customers are replaced by rules for admins),
// and the screens and the app (what a member's "My customers" has, what it no longer has, and what an admin still has).
// The same rule is also run against a real PostgreSQL by the maintainer's database tests (a member's update and delete change nothing and
// raise nothing, an admin's work, recording a customer still works for every member); those are not part of the shipped app.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')
const section = (text, from, to) => { const a = text.indexOf(from); assert.ok(a >= 0, `missing: ${from}`); const b = to ? text.indexOf(to, a + from.length) : text.length; return text.slice(a, b < 0 ? text.length : b) }
const noComments = (sql) => sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')

const mig = read('supabase/update-54-migration.sql')
const code = noComments(mig)
const member = read('src/components/MemberDashboard.jsx')
const app = read('src/App.jsx')

// ======================================================================================================================
// 1. The SQL
// ======================================================================================================================
await ok('in the database only an admin can change or delete a customer: the two member rules are dropped and replaced by admin-only ones', () => {
  const part = section(code, 'drop policy if exists "customers_update_own_or_admin" on public.customers;', "notify pgrst, 'reload schema';")
  assert.match(part, /drop policy if exists "customers_update_own_or_admin" on public\.customers;/)
  assert.match(part, /drop policy if exists "customers_update_admin" on public\.customers;\s+create policy "customers_update_admin" on public\.customers for update using \(public\.is_admin\(\)\) with check \(public\.is_admin\(\)\);/)
  assert.match(part, /drop policy if exists "customers_delete_own_or_admin" on public\.customers;/)
  assert.match(part, /drop policy if exists "customers_delete_admin" on public\.customers;\s+create policy "customers_delete_admin" on public\.customers for delete using \(public\.is_admin\(\)\);/)
})

await ok('recording a customer and seeing the customers are not touched by this update', () => {
  assert.ok(!/create policy "[^"]+" on public\.customers for (insert|select|all)/.test(code), 'no rule for adding or reading customers is created or changed')
  assert.ok(!/drop policy[^;]*"customers_(insert|select)[^"]*"/.test(code), 'and none is dropped')
  assert.equal((code.match(/on public\.customers for update/g) || []).length, 1)
  assert.equal((code.match(/on public\.customers for delete/g) || []).length, 1)
})

// ======================================================================================================================
// 2. A member's screens
// ======================================================================================================================
await ok('every member has "My customers" (it was the sales members\' only), and Field visits are still for sales members', () => {
  assert.match(member, /<NavCard icon=\{Users\} label="My customers" description=\{`\$\{myCustomers\.length\} recorded`\} onClick=\{\(\) => setView\('customers'\)\} \/>/)
  const before = member.slice(0, member.indexOf('label="My customers"'))
  assert.ok(!/isSales\s*&&\s*\(?\s*<NavCard[^>]*$/.test(before.slice(-300)), 'it is not behind the sales-only check')
  assert.match(member, /isSales && \(?\s*<NavCard[^>]*label="Field visits"/, 'Field visits are unchanged')
})

await ok('the list is the member\'s own customers only', () => {
  assert.match(member, /const myCustomers = useMemo\(\(\) => customers\.filter\(\(c\) => c\.recordedBy === currentUser\.id\), \[customers, currentUser\.id\]\)/)
  assert.match(member, /sortedMyCustomers = useMemo\(\(\) => \[\.\.\.myCustomers\]\.sort/)
})

await ok('it says plainly that a member can only look, and who changes things', () => {
  assert.match(member, /The customers you recorded\. You can look at them here\. Only an admin can change or delete a customer, so ask an admin if something needs correcting\./)
})

await ok('each row has one button, "View"; no Edit, no Delete, anywhere in a member\'s screens', () => {
  const view = section(member, "view === 'customers' ? (", ') : view ===')
  assert.match(view, /<button type="button" onClick=\{\(\) => setViewingCustomer\(c\)\} title="View" aria-label=\{`View \$\{c\.fullName\}`\} className="sns-icon-btn"><Eye size=\{15\} \/><\/button>/)
  assert.equal((view.match(/<button type="button" onClick=\{\(\) => setViewingCustomer/g) || []).length, 1)
  assert.ok(!/Pencil|Trash2|setEditingCustomer|setConfirmDeleteCustomer|Edit |Delete /.test(view), 'nothing in the list edits or deletes')
  for (const word of ['onUpdateCustomer', 'onDeleteCustomer', 'editingCustomer', 'confirmDeleteCustomer', 'Pencil', 'Trash2', 'Delete customer']) assert.ok(!member.includes(word), `"${word}" is still in the member's screen`)
  assert.match(member, /import \{[^}]*\bEye\b[^}]*\} from 'lucide-react'/)
})

await ok('the form in a member\'s screen only records a NEW customer (it cannot open an existing one)', () => {
  const form = section(member, '{showCustomerForm && (', '{showExpenseForm && (')
  assert.match(form, /initialCustomer=\{null\}/)
  assert.match(form, /onSave=\{async \(data\) => \{ await onAddCustomer\(data\); setShowCustomerForm\(false\) \}\}/)
  assert.ok(!/onUpdateCustomer/.test(form))
})

await ok('looking at a customer opens a window with nothing to change: the details, the commission, Close; no Print and no "Recorded by" for a member', () => {
  const modal = section(member, '{viewingCustomer && (', '{confirmDelete && (')
  assert.match(modal, /<CustomerViewModal/)
  assert.match(modal, /showRecordedBy=\{false\}/)
  assert.match(modal, /commission=\{viewingCustomer\.commissionExempt \? 'none' : viewingCustomer\.commissionPaidAt \? 'paid' : 'unpaid'\}/)
  assert.ok(!/onPrint|onEdit|onDelete/.test(modal))
  const src = read('src/components/CustomerViewModal.jsx')
  assert.ok(!/<input|<textarea|<select|<form|onEdit|onDelete|Pencil|Trash2/.test(src), 'the window has nothing to type in and nothing to delete with')
  assert.match(src, /\{onPrint && <button type="button" onClick=\{onPrint\}/, 'Print is only the admin\'s, and only when given')
  assert.match(src, /aria-label="Close window"/)
})

await ok('the app gives a member no way to change or delete a customer, and an admin still has both', () => {
  const memberLine = app.split('\n').find((l) => l.includes('<MemberDashboard '))
  assert.ok(memberLine && memberLine.includes('onAddCustomer={handleAddCustomer}'), 'a member can record')
  assert.ok(!/onUpdateCustomer|onDeleteCustomer/.test(memberLine), 'but not change or delete')
  const adminLine = app.split('\n').find((l) => l.includes('<AdminDashboard '))
  assert.match(adminLine, /onUpdateCustomer=\{handleUpdateCustomer\}/)
  assert.match(adminLine, /onDeleteCustomer=\{handleDeleteCustomer\}/)
  const admin = read('src/components/AdminDashboard.jsx')
  assert.match(admin, /await onUpdateCustomer\(editingCustomer\.id, data\)/)
  assert.match(admin, /await onDeleteCustomer\(confirmDeleteCustomer\.id\)/)
})

await ok('both windows read the same customer window (the admin\'s was moved out, not copied)', () => {
  const admin = read('src/components/AdminDashboard.jsx')
  assert.match(admin, /import CustomerViewModal from '\.\/CustomerViewModal'/)
  assert.match(member, /import CustomerViewModal from '\.\/CustomerViewModal'/)
  assert.ok(!/function CustomerViewModal/.test(admin), 'one definition only')
})

await ok('on a phone the three counts above the list sit two to a row (three across a 375 px screen pushed the page sideways); from the small-screen width up they are three across', () => {
  assert.match(member, /<div className="grid grid-cols-2 sm:grid-cols-3 gap-3" style=\{\{ marginBottom: '1rem', maxWidth: '30rem' \}\}>\s+<StatCard label="Customers recorded"/)
})

console.log(`${n} member-customer checks passed`)
