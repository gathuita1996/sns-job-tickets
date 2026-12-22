import { useMemo, useState } from 'react'
import { AlertCircle, ArrowLeft, Bell, Calendar, CheckCircle2, ClipboardCheck, Clipboard, Clock, Eye, FileSignature, FileText, Inbox, Mail, Newspaper, Plane, Plus, Receipt, ScrollText, Send, UserPlus, Users, Wallet } from 'lucide-react'
import Header from './Header'
import ProfileBanner from './ProfileBanner'
import { ConductBanner } from './CodeOfConduct'
import { WarningLetterBanner } from './WarningLetters'
import { CommunicationBanner, CommunicationsView } from './Communications'
import Collapsible from './Collapsible'
import { KINDS, KIND_PLURAL, countKinds, itemsOfKind } from '../lib/communications'
import CustomerViewModal from './CustomerViewModal'
import JobFormModal from './JobForm'
import JobsTable from './JobsTable'
import CustomerFormModal from './CustomerForm'
import ExpenseFormModal from './ExpenseForm'
import ExpensesList from './ExpensesList'
import { JobPrintView } from './PrintViews'
import { ConfirmDialog, EmptyState, NavCard, PeriodSelector, SearchInput, StatCard, StatusFilterSelect } from './shared'
import { formatKSh, formatDate, isOverdue, isInPeriod, getPeriodRange, isInRange, COMMISSION_DEPARTMENTS, toDateInputValue, canRequestPurchases } from '../lib/helpers'
import FieldVisits from './FieldVisits'
import { analyzePlaces } from '../lib/visitsIntel'
import { jobFilingGate } from '../lib/profileComplete'
import { conductAnswer } from '../lib/codeOfConduct'
import { MapPin } from 'lucide-react'


// the pictures on the Communications choices
const KIND_ICON = { letter: Mail, memo: FileText, notice: Bell, circular: Send, directive: ScrollText, document: FileSignature, news: Newspaper }

export default function MemberDashboard({ extras, currentUser, jobs, customers, customerIdsWithJobs, expenses, memberNames, places, visits, onAddPlace, onRecordVisit, onDeleteVisit, onLogout, onAddJob, onUpdateJob, onDeleteJob, onAddCustomer, onUpdateProfile, onAddExpense, onAttachReceipt, onDeleteExpense, onViewReceipt, commissionRate }) {
  const [profileRequest, setProfileRequest] = useState(null)
  const leaveSummary = extras && extras.leave && extras.leave.summary
  const [view, setView] = useState('home') // 'home' | 'all' | 'pending' | 'today' | 'assigned' | 'customers' | 'visits' | 'expenses' | 'comms'
  // Update 56: Quick access has four tabs (Jobs, Customers, Expenses, Communications); the chosen tab shows its choices beneath it
  const [quickTab, setQuickTab] = useState('jobs')
  const [commKind, setCommKind] = useState('all')       // which kind of communication the list shows
  const comm = (extras && extras.communications) || null
  const commCounts = useMemo(() => countKinds(comm ? comm.feed : []), [comm])
  const commItems = useMemo(() => (comm ? itemsOfKind(comm.feed, commKind) : []), [comm, commKind])
  const [periodGranularity, setPeriodGranularity] = useState('day')
  const [periodAnchor, setPeriodAnchor] = useState(() => new Date())
  const [showForm, setShowForm] = useState(false)
  const [editingJob, setEditingJob] = useState(null)
  const [showCustomerForm, setShowCustomerForm] = useState(false)
  const [viewingCustomer, setViewingCustomer] = useState(null)      // a customer being looked at (Update 54: members only look; an admin changes or deletes)
  const [showExpenseForm, setShowExpenseForm] = useState(false)
  const [printing, setPrinting] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  // Update 50: until every field of the profile is filled in, a banner says so and a new job cannot be filed. The bank details come
  // from extras.header.bank (bankKnown is false while they have not been read yet, so nothing is reported wrongly in the meantime).
  const headerExtras = (extras && extras.header) || {}
  const profileGate = useMemo(
    () => jobFilingGate(currentUser, headerExtras.bank, { bankKnown: headerExtras.bankKnown !== false }),
    [currentUser, headerExtras.bank, headerExtras.bankKnown],
  )
  const openProfile = () => setProfileRequest({ tab: 'profile', n: Date.now() })
  // Update 54: until the Code of Conduct is signed, a notice says so (once it is known that it is not signed: nobody is told before the signed
  // copies have been read, and nobody is told when they could not be read).
  const conduct = (extras && extras.conduct) || null
  // Update 55: a member who recorded that they disagree sees a notice worded for that (they are still unsigned)
  const conductAnswerNow = conduct && conduct.loaded && !conduct.error ? conductAnswer(currentUser, conduct.rows, conduct.disagreements || []) : 'unknown'
  const openConduct = () => setProfileRequest({ tab: 'conduct', n: Date.now() })

  const isSales = currentUser.department === 'sales'
  const visitStats = useMemo(() => (isSales ? analyzePlaces({ places: places || [], visits: visits || [], customers, today: toDateInputValue(new Date()) }) : []), [isSales, places, visits, customers])
  const revisitCount = visitStats.filter((s) => s.needRevisit).length
  // Asking for a purchase (the Expenses feature) is for a Team Lead and for everyone in the Technical department; other
  // members do not get it. "Log a service" is never offered here -- it is an admin job (see AdminDashboard and the
  // database). Admins get the purchase form through AdminDashboard instead, not this component.
  const canMakePurchases = canRequestPurchases(currentUser)

  // jobs here is already scoped to this member (App.jsx filters it), so
  // "assigned" just means someone else (an admin) put it there.
  const pendingJobs = useMemo(() => jobs.filter((j) => j.status !== 'Completed'), [jobs])
  const overdueJobs = useMemo(() => jobs.filter(isOverdue), [jobs])
  const todayJobs = useMemo(() => jobs.filter((j) => isInPeriod(j.createdAt, 'day')), [jobs])
  const assignedJobs = useMemo(() => jobs.filter((j) => j.assignedBy), [jobs])
  const myCustomers = useMemo(() => customers.filter((c) => c.recordedBy === currentUser.id), [customers, currentUser.id])
  const newThisMonthCustomers = useMemo(() => {
    const now = new Date()
    return myCustomers.filter((c) => {
      const d = new Date(c.createdAt)
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    })
  }, [myCustomers])
  const [customersFilter, setCustomersFilter] = useState('all') // 'all' | 'thisMonth'
  const availableCustomers = useMemo(() => customers.filter((c) => !customerIdsWithJobs.has(c.id)), [customers, customerIdsWithJobs])

  const { start: periodStart, end: periodEnd } = useMemo(() => getPeriodRange(periodGranularity, periodAnchor), [periodGranularity, periodAnchor])
  const periodJobs = useMemo(() => jobs.filter((j) => isInRange(j.createdAt, periodStart, periodEnd)), [jobs, periodStart, periodEnd])
  const stats = useMemo(() => ({
    periodCount: periodJobs.length,
    periodTransport: periodJobs.reduce((s, j) => s + (Number(j.transportAmount) || 0), 0),
    periodCompleted: periodJobs.filter((j) => j.status === 'Completed').length,
    pending: pendingJobs.length,
    overdue: overdueJobs.length,
  }), [periodJobs, pendingJobs, overdueJobs])

  const filtered = useMemo(() => {
    let base = jobs
    if (view === 'pending') base = pendingJobs
    else if (view === 'today') base = todayJobs
    else if (view === 'assigned') base = assignedJobs
    return base.filter((j) => {
      const q = search.toLowerCase()
      const matchesSearch = !q || [j.location, j.requestedBy, j.jobId].some((f) => (f || '').toLowerCase().includes(q))
      const matchesStatus = statusFilter === 'all' || j.status === statusFilter
      return matchesSearch && matchesStatus
    }).sort((a, b) => new Date(b.visitDate) - new Date(a.visitDate))
  }, [view, jobs, pendingJobs, todayJobs, assignedJobs, search, statusFilter])

  const sortedMyCustomers = useMemo(() => [...myCustomers].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)), [myCustomers])
  // JobForm expects allMembers as a plain array (same shape admin already
  // passes from `users`) -- memberNames comes in as an id-keyed object, so
  // convert it once here rather than have JobForm handle two shapes.
  const memberList = useMemo(() => Object.entries(memberNames || {}).map(([id, m]) => ({ id, fullName: m.fullName, department: m.department })), [memberNames])

  if (printing) return <JobPrintView job={printing} filedByUser={currentUser} coTechnicianNames={(printing.coTechnicians || []).map((id) => memberNames?.[id]?.fullName).filter(Boolean)} onBack={() => setPrinting(null)} />

  const viewTitles = { all: 'All my jobs', pending: 'Pending jobs', today: "Today's jobs", assigned: 'Jobs assigned to me', customers: 'My customers' }
  // the four tabs of Quick access (Expenses only for those who may ask for a purchase)
  const quickTabs = [
    { key: 'jobs', label: 'Jobs' },
    { key: 'customers', label: 'Customers' },
    ...(canMakePurchases ? [{ key: 'expenses', label: 'Expenses' }] : []),
    { key: 'communications', label: 'Communications', badge: commCounts.unread },
  ]
  const openComms = (kind) => { setCommKind(kind); setView('comms') }

  function openNewJob() { setEditingJob(null); setShowForm(true) }

  return (
    <div className="sns-shell">
      <Header currentUser={currentUser} onLogout={onLogout} onUpdateProfile={onUpdateProfile} subtitle="Ticketing System" profileExtras={extras && extras.header} profileRequest={profileRequest} />
      <main className="sns-wrap" style={{ paddingTop: '1.5rem', paddingBottom: '3rem' }}>

        <ProfileBanner missing={profileGate.missing} onOpen={openProfile} />
        <ConductBanner state={conductAnswerNow === 'unsigned' || conductAnswerNow === 'disagreed' ? conductAnswerNow : 'signed'} onOpen={openConduct} />
        <WarningLetterBanner letters={extras && extras.myLetters} onOpened={extras && extras.onOpenLetter} />
        {comm && <CommunicationBanner items={comm.feed} actions={comm.actions} onSeeAll={() => { setQuickTab('communications'); setCommKind('all'); setView('comms') }} />}

        {stats.overdue > 0 && (
          <div className="sns-alert-banner" style={{ marginBottom: '1.25rem' }}>
            <AlertCircle size={17} style={{ flexShrink: 0 }} />
            <span>{stats.overdue} job{stats.overdue === 1 ? ' is' : 's are'} overdue (Pending more than 24 hours) — resolve {stats.overdue === 1 ? 'it' : 'them'} from Pending Jobs.</span>
          </div>
        )}

        {view === 'home' ? (
          <>
            <div className="flex items-center justify-between" style={{ marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h2 className="sns-display" style={{ fontSize: '1.05rem', fontWeight: 700 }}>Overview</h2>
              <PeriodSelector granularity={periodGranularity} anchor={periodAnchor} onGranularityChange={setPeriodGranularity} onAnchorChange={setPeriodAnchor} />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3" style={{ marginBottom: '2rem' }}>
              <StatCard label="Total Jobs" value={stats.periodCount} icon={Clipboard} onClick={() => setView('all')} />
              <StatCard label="Transport" value={formatKSh(stats.periodTransport)} icon={Wallet} masked tone="warning" />
              <StatCard label="Completed" value={stats.periodCompleted} icon={CheckCircle2} tone="success" onClick={() => { setView('all'); setStatusFilter('Completed') }} />
              <StatCard label="Pending" value={stats.pending} icon={Clock} onClick={() => setView('pending')} />
              <StatCard label="Overdue" value={stats.overdue} icon={AlertCircle} tone="danger" onClick={() => setView('pending')} />
            </div>

            <div className="sns-quick-head">
              <h2 className="sns-display" style={{ fontSize: '1.05rem', fontWeight: 700 }}>Quick access</h2>
              {!(leaveSummary && leaveSummary.eligible === false) && (
                <button type="button" className="sns-btn-link" onClick={() => setProfileRequest({ tab: 'leave', n: Date.now() })} data-quick-leave="true" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Plane size={15} aria-hidden="true" /> My leave{leaveSummary ? ` · ${leaveSummary.remaining} days left` : ''}
                </button>
              )}
            </div>
            <div className="sns-tabs-span sns-border-b" role="tablist" aria-label="Quick access" style={{ marginBottom: '1rem' }} data-quick-tabs="true">
              {quickTabs.map((t) => (
                <button key={t.key} type="button" role="tab" id={`quick-tab-${t.key}`} aria-selected={quickTab === t.key} aria-controls="quick-panel" className={`sns-tab ${quickTab === t.key ? 'active' : ''}`}
                  onClick={() => setQuickTab(t.key)} data-quick-tab={t.key}>
                  {t.label}{t.badge > 0 && <span className="sns-badge sns-badge-new" style={{ marginLeft: '0.4rem' }} data-quick-tab-badge={t.badge}>{t.badge}</span>}
                </button>
              ))}
            </div>
            <div id="quick-panel" role="tabpanel" aria-labelledby={`quick-tab-${quickTab}`} className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-quick-panel={quickTab}>
              {quickTab === 'jobs' && (
                <>
                  <NavCard icon={Plus} label="File a new job" description="Log a new job card" onClick={openNewJob} />
                  <NavCard icon={Clipboard} label="All my jobs" description={`${jobs.length} total`} onClick={() => setView('all')} />
                  <NavCard icon={Clock} label="Pending jobs" description={`${pendingJobs.length} waiting`} onClick={() => setView('pending')} badge={stats.overdue} />
                  <NavCard icon={Calendar} label="Jobs today" description={`${todayJobs.length} filed today`} onClick={() => setView('today')} />
                  <NavCard icon={ClipboardCheck} label="Assigned to me" description={`${assignedJobs.length} from admin`} onClick={() => setView('assigned')} />
                </>
              )}
              {quickTab === 'customers' && (
                <>
                  <NavCard icon={UserPlus} label="Record new customer" description={COMMISSION_DEPARTMENTS.includes(currentUser.department) ? `Earn KSh ${commissionRate} commission` : 'Log a lead for follow-up'} onClick={() => setShowCustomerForm(true)} />
                  <NavCard icon={Users} label="My customers" description={`${myCustomers.length} recorded`} onClick={() => setView('customers')} />
                  {isSales && (
                    <NavCard icon={MapPin} label="Field visits" description={`${(visits || []).filter((v) => v.visitedBy === currentUser.id).length} visits recorded · where to go next`} onClick={() => setView('visits')} badge={revisitCount} />
                  )}
                </>
              )}
              {quickTab === 'expenses' && canMakePurchases && (
                <>
                  <NavCard icon={Receipt} label="Submit a purchase" description="Upload a receipt" onClick={() => setShowExpenseForm(true)} />
                  <NavCard icon={Receipt} label="My Expenses/Purchases" description={`${(expenses || []).length} submitted`} onClick={() => setView('expenses')} />
                </>
              )}
              {quickTab === 'communications' && (
                // Update 57: the choices stay folded away until the heading is clicked (as "All expenses/purchases" does in the admin portal). The
                // number of new communications shows on the heading, so a new one is seen without opening it.
                <div style={{ gridColumn: '1 / -1' }} data-quick-collapsible="communications">
                  <Collapsible title="Communications" summary={commCounts.all === 0 ? 'Nothing yet' : `${commCounts.all} in all`}
                    badge={commCounts.unread > 0 ? <span className="sns-badge sns-badge-new" data-comm-unread={commCounts.unread}>{commCounts.unread} new</span> : null}>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" style={{ marginTop: '0.8rem' }} data-quick-comm-choices="true">
                      <NavCard icon={Inbox} label="All communications" description={commCounts.all === 0 ? 'Nothing yet' : `${commCounts.all} in all`} badge={commCounts.unread} badgeClass="sns-badge-new" onClick={() => openComms('all')} />
                      {KINDS.map((k) => (
                        <NavCard key={k} icon={KIND_ICON[k]} label={KIND_PLURAL[k]} description={commCounts[k] === 0 ? 'None yet' : `${commCounts[k]} received`} badge={commCounts.unreadBy[k]} badgeClass="sns-badge-new" onClick={() => openComms(k)} />
                      ))}
                    </div>
                  </Collapsible>
                </div>
              )}
            </div>
          </>
        ) : view === 'comms' ? (
          <>
            <div className="flex items-center gap-3" style={{ marginBottom: '1rem' }}>
              <button onClick={() => setView('home')} className="sns-btn-secondary" style={{ padding: '0.5rem' }} title="Back to dashboard" aria-label="Back to dashboard"><ArrowLeft size={16} /></button>
              <h2 className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>{commKind === 'all' ? 'All communications' : KIND_PLURAL[commKind]}</h2>
            </div>
            {comm && (
              <CommunicationsView items={commItems} me={comm.me} people={comm.people} loaded={comm.loaded} error={comm.error} actions={comm.actions} canWrite={false}
                emptyText={commKind === 'all' ? 'You have not received any communications yet.' : `You have not received any ${KIND_PLURAL[commKind].toLowerCase()} yet.`} />
            )}
          </>
        ) : view === 'customers' ? (
          <>
            <div className="flex items-center gap-3" style={{ marginBottom: '1rem' }}>
              <button onClick={() => setView('home')} className="sns-btn-secondary" style={{ padding: '0.5rem' }} title="Back to dashboard"><ArrowLeft size={16} /></button>
              <h2 className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>My customers</h2>
            </div>
            <p className="sns-text-soft" style={{ fontSize: '0.84rem', marginBottom: '1rem' }}>The customers you recorded. You can look at them here. Only an admin can change or delete a customer, so ask an admin if something needs correcting.</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3" style={{ marginBottom: '1rem', maxWidth: '30rem' }}>
              <StatCard label="Customers recorded" value={myCustomers.length} icon={Users} />
              <StatCard label="New this month" value={newThisMonthCustomers.length} icon={UserPlus} tone="success" />
              <StatCard label="Commission earned" value={formatKSh(myCustomers.filter((c) => !c.commissionExempt).length * commissionRate)} icon={Wallet} tone="success" />
            </div>
            <div className="flex items-center justify-between" style={{ marginBottom: '1rem', flexWrap: 'wrap', gap: '0.6rem' }}>
              <div className="flex gap-2">
                <button onClick={() => setCustomersFilter('all')} className={customersFilter === 'all' ? 'sns-btn-primary' : 'sns-btn-secondary'} style={{ fontSize: '0.8rem', padding: '0.5rem 0.9rem' }}>All</button>
                <button onClick={() => setCustomersFilter('thisMonth')} className={customersFilter === 'thisMonth' ? 'sns-btn-primary' : 'sns-btn-secondary'} style={{ fontSize: '0.8rem', padding: '0.5rem 0.9rem' }}>New this month</button>
              </div>
              <button onClick={() => setShowCustomerForm(true)} className="sns-btn-primary"><UserPlus size={17} /> Record new customer</button>
            </div>
            {(customersFilter === 'thisMonth' ? newThisMonthCustomers : sortedMyCustomers).length === 0 ? (
              <EmptyState message={customersFilter === 'thisMonth' ? 'No new customers recorded this month yet.' : 'No customers recorded yet.'} />
            ) : (
              <div className="sns-card" style={{ overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table className="sns-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr><th>No.</th><th>Name</th><th>Contact</th><th>Location</th><th>Package installed</th><th>Recorded</th><th>Commission</th><th style={{ textAlign: 'right' }}>Actions</th></tr>
                    </thead>
                    <tbody>
                      {(customersFilter === 'thisMonth' ? newThisMonthCustomers : sortedMyCustomers).map((c, idx) => (
                        <tr key={c.id}>
                          <td className="sns-mono sns-text-faint">{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>{c.fullName}</td>
                          <td className="sns-text-soft">{c.contact}</td>
                          <td className="sns-text-soft">{c.location}</td>
                          <td className="sns-text-soft">{c.interestedPackage || '—'}</td>
                          <td className="sns-text-soft">{formatDate(c.createdAt)}</td>
                          <td>
                            {c.commissionExempt ? (
                              <span className="sns-text-faint" title="No commission applies to this customer">—</span>
                            ) : c.commissionPaidAt ? (
                              <span className="sns-badge sns-badge-done">Paid</span>
                            ) : (
                              <span className="sns-badge" style={{ background: 'var(--stamp-pale)', color: 'var(--stamp-deep)' }}>Unpaid</span>
                            )}
                          </td>
                          <td>
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => setViewingCustomer(c)} title="View" aria-label={`View ${c.fullName}`} className="sns-icon-btn"><Eye size={15} /></button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        ) : view === 'visits' ? (
          <>
            <div className="flex items-center gap-3" style={{ marginBottom: '1rem' }}>
              <button onClick={() => setView('home')} className="sns-btn-secondary" style={{ padding: '0.5rem' }} title="Back to dashboard"><ArrowLeft size={16} /></button>
              <h2 className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>Field visits</h2>
            </div>
            <FieldVisits places={places || []} visits={visits || []} customers={customers} nameOf={(id) => (id === currentUser.id ? currentUser.fullName : (memberNames && memberNames[id] && memberNames[id].fullName) || '')} currentUser={currentUser} isAdmin={false} onAddPlace={onAddPlace} onRecordVisit={onRecordVisit} onDeleteVisit={onDeleteVisit} onSetPlaceActive={() => {}} />
          </>
        ) : view === 'expenses' ? (
          <>
            <div className="flex items-center justify-between" style={{ marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div className="flex items-center gap-3">
                <button onClick={() => setView('home')} className="sns-btn-secondary" style={{ padding: '0.5rem' }} title="Back to dashboard"><ArrowLeft size={16} /></button>
                <h2 className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>My Expenses/Purchases</h2>
              </div>
              <button onClick={() => setShowExpenseForm(true)} className="sns-btn-primary"><Receipt size={17} /> Submit a purchase</button>
            </div>
            <ExpensesList
              expenses={expenses || []}
              currentUserId={currentUser.id}
              onAttachReceipt={onAttachReceipt}
              onDelete={onDeleteExpense}
              onViewReceipt={onViewReceipt}
            />
          </>
        ) : (
          <>
            <div className="flex items-center gap-3" style={{ marginBottom: '1rem' }}>
              <button onClick={() => setView('home')} className="sns-btn-secondary" style={{ padding: '0.5rem' }} title="Back to dashboard"><ArrowLeft size={16} /></button>
              <h2 className="sns-display" style={{ fontSize: '1.1rem', fontWeight: 700 }}>{viewTitles[view]}</h2>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-between" style={{ marginBottom: '1rem' }}>
              <div className="flex flex-col sm:flex-row gap-2" style={{ flex: 1 }}>
                <SearchInput value={search} onChange={setSearch} placeholder="Search by location, requester, job ID…" />
                <StatusFilterSelect value={statusFilter} onChange={setStatusFilter} />
              </div>
              <button onClick={openNewJob} className="sns-btn-primary" style={{ whiteSpace: 'nowrap' }}>
                <Plus size={17} /> File new job
              </button>
            </div>
            {view === 'assigned' && filtered.length === 0 ? (
              <EmptyState message="No jobs have been assigned to you yet." />
            ) : (
              <JobsTable
                jobs={filtered}
                onView={(j) => setPrinting(j)}
                onEdit={(j) => { setEditingJob(j); setShowForm(true) }}
                onDelete={(j) => setConfirmDelete(j)}
                restrictEditing
              />
            )}
          </>
        )}
      </main>
      {showForm && (
        <JobFormModal
          initialJob={editingJob}
          availableCustomers={availableCustomers}
          allCustomers={customers}
          allMembers={memberList}
          currentUserId={currentUser.id}
          filerDepartment={currentUser.department}
          profileGate={profileGate}
          onOpenProfile={openProfile}
          onClose={() => { setShowForm(false); setEditingJob(null) }}
          onSave={async (data) => {
            if (editingJob) await onUpdateJob(editingJob.id, data)
            else {
              const result = await onAddJob(data)
              // The database refused the job because the profile is not complete: keep the form open (what was typed stays) so it
              // can show why (the same for a job refused because the reported fault or how it was solved was empty). Any other outcome closes the form as before.
              if (result && (result.profileIncomplete || result.faultReport)) return result
            }
            setShowForm(false); setEditingJob(null)
          }}
        />
      )}
      {showCustomerForm && (
        <CustomerFormModal
          initialCustomer={null}
          onClose={() => setShowCustomerForm(false)}
          onSave={async (data) => { await onAddCustomer(data); setShowCustomerForm(false) }}
        />
      )}
      {showExpenseForm && (
        <ExpenseFormModal
          onClose={() => setShowExpenseForm(false)}
          onSave={async (data) => { await onAddExpense(data); setShowExpenseForm(false) }}
        />
      )}
      {viewingCustomer && (
        <CustomerViewModal
          customer={viewingCustomer}
          showRecordedBy={false}
          commission={viewingCustomer.commissionExempt ? 'none' : viewingCustomer.commissionPaidAt ? 'paid' : 'unpaid'}
          onClose={() => setViewingCustomer(null)}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete job card"
          message={`Are you sure you want to delete job ${confirmDelete.jobId}? This cannot be undone.`}
          danger
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => { await onDeleteJob(confirmDelete.id); setConfirmDelete(null) }}
        />
      )}
    </div>
  )
}
