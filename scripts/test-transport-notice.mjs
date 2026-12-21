// Update 55: the Transport tab tells the Director when transport is still unpaid, the way Expenses does for requests waiting:
//   * a red count on the tab ("Transport 3"), with a tooltip that says how much and to how many people;
//   * a notice at the top of the tab that lists every day with unpaid trips (the tab shows one day at a time, so a day owed is easy to miss),
//     with one click to the oldest unpaid day.
// Plain logic and plain files only (no browser, no database). The screens themselves are driven by the maintainer's UI tests.
// The one rule that matters most is that "unpaid" means exactly what it means in the 5:31 pm email to the Director and on each day's
// "Unpaid" figure: an amount over zero and no paid date. So the count is compared, trip by trip, with the email's own rule.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transportReport, unpaidTransport } from '../src/lib/reportsCore.js'
import { toDateInputValue } from '../src/lib/helpers.js'
import { isTransportOwed, latePayments } from '../netlify/lib/lateAlert.mjs'

let n = 0
const ok = async (name, fn) => { try { await fn(); n++ } catch (e) { console.error('FAIL', name, '\n', e && e.stack ? e.stack : e); process.exitCode = 1 } }
const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8')

// a small, repeatable random-number generator, so a failure can be run again
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 } }

const at = (day, hour = 10) => new Date(2026, 11, day, hour, 0, 0).toISOString()
let nextId = 1
const trip = (memberId, createdAt, transportAmount, paid = false) => ({ id: nextId++, jobId: `JC-${nextId}`, memberId, createdAt, transportAmount, transportPaidAt: paid ? createdAt : null })
const snake = (j) => ({ transport_amount: j.transportAmount, transport_paid_at: j.transportPaidAt, member_id: j.memberId })

// ======================================================================================================================
// 1. the count and the days
// ======================================================================================================================
await ok('nothing owed gives an empty answer', () => {
  for (const jobs of [[], null, undefined, [trip('a', at(1), 500, true)], [trip('a', at(1), 0)], [trip('a', at(1), '')], [trip('a', at(1), null)], [trip('a', at(1), 'abc')]]) {
    const u = unpaidTransport(jobs, [])
    assert.deepEqual(u, { count: 0, cents: 0, amount: 0, people: 0, days: [], oldest: null })
  }
})

await ok('a trip counts only with an amount over zero and no paid date', () => {
  const jobs = [trip('a', at(2), 500), trip('a', at(3), 300, true), trip('b', at(4), 0), trip('b', at(5), '250.50'), trip('c', at(5), -40)]
  const u = unpaidTransport(jobs, [])
  assert.equal(u.count, 2)
  assert.equal(u.cents, 75050)
  assert.equal(u.amount, 750.5)
  assert.equal(u.people, 2)
})

await ok('days are listed oldest first, one entry per calendar day, with the trips and money of that day', () => {
  const jobs = [trip('a', at(9, 15), 100), trip('b', at(9, 8), 50), trip('a', at(3), 200), trip('c', at(12), 75.25), trip('c', at(3, 23), 25)]
  const u = unpaidTransport(jobs, [])
  assert.deepEqual(u.days.map((d) => d.date), ['2026-12-03', '2026-12-09', '2026-12-12'])
  assert.deepEqual(u.days.map((d) => d.count), [2, 2, 1])
  assert.deepEqual(u.days.map((d) => d.amount), [225, 150, 75.25])
  assert.equal(u.oldest, '2026-12-03')
  assert.equal(u.people, 3)
  assert.equal(u.count, 5)
})

await ok('a day is the calendar day of the job card (the same day the daily Transport view uses)', () => {
  const jobs = [trip('a', at(15, 0)), trip('a', at(15, 23))].map((j) => ({ ...j, transportAmount: 10 }))
  const u = unpaidTransport(jobs, [])
  assert.equal(u.days.length, 1)
  assert.equal(u.days[0].date, toDateInputValue(jobs[0].createdAt))
  assert.equal(u.days[0].count, 2)
})

await ok('money is added in whole cents, so decimals leave no stray fraction', () => {
  const jobs = Array.from({ length: 10 }, () => trip('a', at(1), 0.1))
  const u = unpaidTransport(jobs, [])
  assert.equal(u.cents, 100)
  assert.equal(u.amount, 1)                       // not 0.9999999999999999
  assert.equal(u.days[0].amount, 1)
})

await ok('paying a trip takes it off the count and the day, and paying the last one clears everything', () => {
  const a = trip('a', at(4), 500), b = trip('b', at(4), 300), c = trip('b', at(6), 200)
  let u = unpaidTransport([a, b, c], [])
  assert.deepEqual([u.count, u.amount, u.days.length], [3, 1000, 2])
  u = unpaidTransport([a, { ...b, transportPaidAt: at(7) }, c], [])
  assert.deepEqual([u.count, u.amount, u.days.length, u.days[0].count], [2, 700, 2, 1])
  u = unpaidTransport([{ ...a, transportPaidAt: at(7) }, { ...b, transportPaidAt: at(7) }, c], [])
  assert.deepEqual([u.count, u.days.length, u.oldest], [1, 1, '2026-12-06'])
  u = unpaidTransport([{ ...a, transportPaidAt: at(7) }, { ...b, transportPaidAt: at(7) }, { ...c, transportPaidAt: at(7) }], [])
  assert.deepEqual(u, { count: 0, cents: 0, amount: 0, people: 0, days: [], oldest: null })
})

// ======================================================================================================================
// 2. the same rule as the 5:31 pm email and as each day's "Unpaid" figure (many random sets of trips)
// ======================================================================================================================
function randomJobs(seed, size = 120) {
  const r = rng(seed)
  const people = ['p1', 'p2', 'p3', 'p4', 'p5']
  const amounts = [0, 0, 50, 100, 150, 200, 250.5, 300, 75.25, 1000, 0.1, 0.2, 12.34]
  return Array.from({ length: size }, () => {
    const day = 1 + Math.floor(r() * 28), hour = Math.floor(r() * 24)
    const amount = amounts[Math.floor(r() * amounts.length)]
    return trip(people[Math.floor(r() * people.length)], at(day, hour), r() < 0.1 ? String(amount) : amount, r() < 0.45)
  })
}

await ok('across 300 random sets the count, the money, the people are the same as in the email', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const jobs = randomJobs(seed)
    const u = unpaidTransport(jobs, [])
    const mail = latePayments({ jobs: jobs.map(snake) })
    assert.equal(u.count, mail.transport.trips, `seed ${seed}: trips`)
    assert.equal(u.cents, mail.transport.cents, `seed ${seed}: cents`)
    assert.equal(u.people, mail.transport.staff, `seed ${seed}: people`)
    assert.equal(u.count, jobs.filter((j) => isTransportOwed(snake(j))).length, `seed ${seed}: per trip`)
  }
})

await ok('across 300 random sets each day on the list matches that day\'s "Unpaid" figure on the Transport tab', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const jobs = randomJobs(seed)
    const u = unpaidTransport(jobs, [])
    const owed = new Map(u.days.map((d) => [d.date, d.amount]))
    for (let day = 1; day <= 28; day++) {
      const start = new Date(2026, 11, day), end = new Date(2026, 11, day + 1)
      const dayReport = transportReport(jobs, [], start, end)
      const key = toDateInputValue(start)
      const listed = owed.get(key) || 0
      assert.ok(Math.abs(dayReport.unpaid - listed) < 0.005, `seed ${seed} day ${day}: tab says ${dayReport.unpaid}, notice says ${listed}`)
      assert.equal(owed.has(key), dayReport.unpaid > 0, `seed ${seed} day ${day}: listed only when the tab shows money owed`)
    }
    assert.ok(Math.abs(u.amount - [...owed.values()].reduce((s, v) => s + v, 0)) < 0.005, `seed ${seed}: days add up to the total`)
  }
})

await ok('days are always strictly increasing and counts and money add up to the totals', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const u = unpaidTransport(randomJobs(seed, 80), [])
    for (let i = 1; i < u.days.length; i++) assert.ok(u.days[i - 1].date < u.days[i].date)
    assert.equal(u.days.reduce((s, d) => s + d.count, 0), u.count)
    assert.equal(Math.round(u.days.reduce((s, d) => s + d.amount * 100, 0)), u.cents)
    assert.equal(u.oldest, u.days.length ? u.days[0].date : null)
  }
})

// ======================================================================================================================
// 3. the screens are wired (the maintainer's UI tests click through them)
// ======================================================================================================================
const admin = read('src/components/AdminDashboard.jsx')
const tab = read('src/components/TransportTab.jsx')
const css = read('src/styles/index.css')

await ok('the Transport tab has a red count like Expenses, and it comes from the same function as the notice', () => {
  const button = admin.slice(admin.indexOf("tab === 'transport' ? 'active'"), admin.indexOf("tab === 'expenses' ? 'active'"))
  assert.ok(button.includes('sns-badge sns-badge-overdue'), 'same red badge as the Expenses tab')
  assert.ok(button.includes('unpaidTrips.count > 0'), 'shown only while something is unpaid')
  assert.ok(button.includes('data-unpaid-transport'))
  assert.ok(/title=\{`\$\{unpaidTrips\.count\} unpaid/.test(button), 'tooltip says how many and how much')
  assert.ok(admin.includes("import { unpaidTransport } from '../lib/reportsCore'"))
  assert.ok(admin.includes('unpaidTransport(jobs, users)'))
  assert.ok(tab.includes('unpaidTransport(jobs, users)'))
})

await ok('the notice is inside the tab, can be skipped when nothing is owed, and never prints', () => {
  assert.ok(tab.includes('unpaid.count > 0 && ('))
  assert.ok(tab.includes('data-transport-notice'))
  assert.ok(tab.includes('no-print'))
  assert.ok(tab.includes('Go to the oldest unpaid day'))
  assert.ok(tab.includes('unpaid.oldest !== viewedKey'), 'no button when the oldest day is the one on show')
  assert.ok(/MAX_DAYS = 8/.test(tab), 'a long list of days is cut off, with a count of the rest')
})

await ok('the notice has the styles it needs and works on a phone', () => {
  for (const c of ['.sns-transport-notice', '.sns-transport-days', '.sns-transport-day', '.sns-transport-notice-btn']) assert.ok(css.includes(c), c)
  const phone = css.slice(css.indexOf('.sns-transport-notice-btn { flex-shrink'))
  assert.ok(/@media \(max-width: 640px\)[^}]*\.sns-transport-notice \{ flex-wrap: wrap/s.test(phone.slice(0, 900)))
})

console.log(`transport notice: ${n} checks passed`)
