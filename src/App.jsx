import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabaseClient'
import { mapProfile, mapJob, jobToDbFields, mapCustomer, customerToDbFields, mapExpense, expenseToDbFields, serviceToDbFields, mapStockItem, stockItemToDbFields, mapStockIn, stockInToDbFields, mapStockOut, stockOutToDbFields , mapPlace, placeToDbFields, mapVisit, visitToDbFields, mapBank, bankToDbFields, mapRetrievedRouter, retrievedRouterToDbFields, issueRouterArgs, mapLeaveRequest, mapLeaveAdjustment, mapHoliday, mapDeviceItem, mapContract, contractToDbFields, mapContractChange, mapReceipt, mapReceiptMessage, mapApHost, apHostToDbFields, mapConductAcceptance, conductAcceptanceToDbFields, mapConductDisagreement, conductDisagreementToDbFields, mapWarningLetter, warningLetterToDbFields, mapCommunication, mapCommunicationRecipient } from './lib/mappers'
import { apHostErrorMessage, apHostLoadMessage } from './lib/apHosts'
import { CURRENT_CODE_VERSION, conductErrorMessage, conductLoadMessage, conductState, disagreeErrorMessage } from './lib/codeOfConduct'
import { fetchAll } from './lib/dataIO'
import { letterErrorMessage, unopenedLetters } from './lib/warningLetter'
import { communicationErrorMessage, feedItems, issueParams } from './lib/communications'
import { sendLetterEmail } from './lib/letterApi'
import { eatDateKey } from './lib/eat'
import { processAvatar } from './lib/image'
import { currentLeaveYear } from './lib/leave'
import LeavePanel from './components/LeavePanel'
import ContractCard from './components/ContractCard'
import { ConductTab } from './components/CodeOfConduct'
import { MemberLetters } from './components/WarningLetters'
import { LetterSigningProvider, SignaturesProvider } from './components/SignaturesContext'
import { COMMISSION_DEPARTMENTS } from './lib/helpers'
import { isProfileIncompleteError } from './lib/profileComplete'
import { tidyTitle } from './lib/jobTitles'
import { useJobTitles } from './components/JobTitleField'
import { FAULT_REPORT_MESSAGE, isFaultReportError } from './lib/faultReport'
import { LoadingScreen, Toast } from './components/shared'
import { LoginView, SignupView, ForgotPasswordView, ResetPasswordView } from './components/Auth'
import MemberDashboard from './components/MemberDashboard'
import AdminDashboard from './components/AdminDashboard'

export default function App() {
  const { reload: reloadJobTitles } = useJobTitles()        // update 57: the shared list of job titles is read again after a profile is saved
  const [booting, setBooting] = useState(true)
  const [currentUser, setCurrentUser] = useState(null)
  const [jobs, setJobs] = useState([])
  const [customers, setCustomers] = useState([])
  const [customerIdsWithJobs, setCustomerIdsWithJobs] = useState(new Set())
  const [retrievedRouters, setRetrievedRouters] = useState([])
  const [receipts, setReceipts] = useState([])
  const [receiptMessages, setReceiptMessages] = useState([])
  const [apHosts, setApHosts] = useState([])                // Customers > AP Hosts (Update 54): admins only
  const [apHostsError, setApHostsError] = useState('')      // why the list could not be read ('' when it was)
  const [conductRows, setConductRows] = useState([])        // signed Codes of Conduct (Update 54): a member's own, every one for an admin
  const [conductLoaded, setConductLoaded] = useState(false)  // true once they have been read (so nobody is told to sign before we know)
  const [conductError, setConductError] = useState('')
  const [disagreeRows, setDisagreeRows] = useState([])           // recorded "Disagree" answers (Update 55): a member's own, every one for an admin
  const [letterRows, setLetterRows] = useState([])               // warning letters (Update 55): a member's own, every one for the Director
  const [lettersLoaded, setLettersLoaded] = useState(false)      // true once they have been read (so nobody is told there are none before we know)
  const [lettersError, setLettersError] = useState('')
  const [commRows, setCommRows] = useState([])                   // papers sent through Communications (Update 56): what a person may read (the Director every one)
  const [commRecipients, setCommRecipients] = useState([])       // who each was sent to and who has opened it (a person's own rows; the Director's every row)
  const [commLoaded, setCommLoaded] = useState(false)            // true once they have been read (so nobody is told there is nothing before we know)
  const [commError, setCommError] = useState('')
  const [lastBackup, setLastBackup] = useState({ at: null, by: null })
  const [bankDetails, setBankDetails] = useState({})
  const [bankLoaded, setBankLoaded] = useState(false)     // true once the bank details have been read (the profile check needs them)
  const [leaveRequests, setLeaveRequests] = useState([])
  const [leaveAdjustments, setLeaveAdjustments] = useState([])
  const [leaveOverview, setLeaveOverview] = useState([])
  const [leaveSummary, setLeaveSummary] = useState(null)
  const [leavePolicy, setLeavePolicy] = useState({ annual_days: 21, max_per_month: 3, year_start_month: 8, count_saturdays: false })
  const [holidays, setHolidays] = useState([])
  const [contracts, setContracts] = useState({})
  const [contractHistory, setContractHistory] = useState([])
  const [deviceItems, setDeviceItems] = useState([])
  const [expenses, setExpenses] = useState([])
  const [stockItems, setStockItems] = useState([])
  const [stockIn, setStockIn] = useState([])
  const [stockOut, setStockOut] = useState([])
  const [places, setPlaces] = useState([])
  const [visits, setVisits] = useState([])
  const [memberNames, setMemberNames] = useState({})
  const [allUsers, setAllUsers] = useState([])
  const [accessCode, setAccessCode] = useState('')
  const [commissionRate, setCommissionRate] = useState(500)
  const [authView, setAuthView] = useState('login')
  const [authError, setAuthError] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [toast, setToast] = useState(null)
  const currentUserRef = useRef(null)
  const commPhotos = useRef(new Map())                          // the photos of news read so far, by the id of the news (Update 57)

  function showToast(message, type) { setToast({ message, type: type || 'success' }) }

  async function loadProfileAndData(userId) {
    const { data: profileRow, error: profileErr } = await supabase
      .from('profiles').select('*').eq('id', userId).single()

    if (profileErr || !profileRow) {
      // Extremely rare: the profile row is created by a database trigger
      // right after signup, so this can only happen if that trigger failed.
      setAuthError('Your account was created but your profile could not be loaded. Please contact your admin.')
      setBooting(false)
      return
    }

    const profile = mapProfile(profileRow)
    currentUserRef.current = profile
    setCurrentUser(profile)
    await refreshJobs()
    await refreshCustomers()
    await refreshExpenses()
    if (profile.role === 'admin') {
      await refreshUsers()
      await refreshAppSettings()
      await refreshStockItems()
      await refreshStockIn()
      await refreshStockOut()
      await refreshReceipts()
      await refreshReceiptMessages()
      await refreshApHosts()
    } else {
      await refreshCommissionRate()
    }
    if (profile.role === 'admin' || profile.department === 'sales') {
      await refreshPlaces()
      await refreshVisits()
      if (profile.role !== 'admin') await refreshMemberNames()
    }
    if (profile.role === 'admin' || profile.department === 'technical') {
      await refreshRetrievedRouters(false)
      await refreshDeviceItems()
      if (profile.role !== 'admin') await refreshMemberNames()
    }
    await refreshLeave(profile)
    await refreshContracts()
    await refreshBank(profile)
    await refreshConduct()
    await refreshLetters()
    await refreshCommunications()
    setBooting(false)
  }

  // This needs no role/department check -- RLS already
  // scopes it correctly for everyone (admin sees all, a member sees only
  // their own submissions), same as customers already works.
  async function refreshExpenses() {
    const { data, error } = await supabase.from('expenses').select('*')
    if (error) return
    setExpenses((data || []).map(mapExpense))
  }

  // Receipts sent to customers decide who is Active. Only admins can read them (the database refuses everyone else).
  async function refreshReceipts() {
    try { setReceipts((await fetchAll('customer_receipts')).map(mapReceipt)) } catch { /* not an admin, or offline: keep what is shown */ }
  }

  // What went out on WhatsApp for each receipt, and whether it was delivered or read. Only admins can read it. The newest 2,000
  // are kept on screen, which is far more than the receipts anyone looks at.
  async function refreshReceiptMessages() {
    try {
      const { data, error } = await supabase.from('receipt_messages').select('*').order('created_at', { ascending: false }).limit(2000)
      if (error) throw error
      setReceiptMessages((data || []).map(mapReceiptMessage))
    } catch { /* not an admin, the update has not been applied yet, or offline: keep what is shown */ }
  }

  // The people who host one of our access points (Update 54). Only admins can read the table. When the database has not had update 54 yet the
  // table is missing, and the tab says so instead of showing an empty list that looks as if nobody had been added.
  async function refreshApHosts() {
    try {
      setApHosts((await fetchAll('ap_hosts')).map(mapApHost))
      setApHostsError('')
    } catch (error) { setApHostsError(apHostLoadMessage(error)) }
  }

  // The signed Codes of Conduct (Update 54). The database lets a member read only their own and an admin everyone's, so this is the same
  // question for both. Until it has been answered nobody is asked to sign (so a person who signed is never shown the notice for a moment).
  async function refreshConduct() {
    try {
      setConductRows((await fetchAll('code_of_conduct_acceptances')).map(mapConductAcceptance))
      setConductError('')
    } catch (error) { setConductError(conductLoadMessage(error)) }
    // The recorded "Disagree" answers (Update 55) are read on their own: until update 55 is in the database the table is missing, and then the
    // Code of Conduct works exactly as before (nobody has disagreed on record).
    try { setDisagreeRows((await fetchAll('code_of_conduct_disagreements')).map(mapConductDisagreement)) } catch { /* update 55 not applied yet, or offline: keep what is shown */ }
    setConductLoaded(true)
  }

  // Warning letters (Update 55). The database lets a member read only their own and the Director every one; nobody else gets any. When update 55
  // is not in the database yet the table is missing: that is reported to the Director's screen, and a member simply sees no letters.
  async function refreshLetters() {
    try {
      setLetterRows((await fetchAll('warning_letters')).map(mapWarningLetter))
      setLettersError('')
    } catch (error) { setLettersError(letterErrorMessage(error, 'The warning letters could not be loaded. Check the connection and try again.')) }
    setLettersLoaded(true)
  }

  // Communications (Update 56). The database lets a person read the papers sent to them and the ones they sent, and the Director every one. When update 56
  // is not in the database yet the tables are missing: that is reported to the people who can send, and everyone else simply sees nothing.
  async function refreshCommunications() {
    try {
      const [papers, rows] = await Promise.all([fetchAll('communications'), fetchAll('communication_recipients')])
      setCommRows(papers.map(mapCommunication))
      setCommRecipients(rows.map(mapCommunicationRecipient))
      setCommError('')
    } catch (error) { setCommError(communicationErrorMessage(error, 'Communications could not be loaded. Check the connection and try again.')) }
    setCommLoaded(true)
  }

  async function refreshPlaces() {
    try { setPlaces((await fetchAll('places')).map(mapPlace)) } catch { /* RLS: only sales and admin can read places */ }
  }

  async function refreshVisits() {
    try { setVisits((await fetchAll('visits')).map(mapVisit)) } catch { /* RLS: only sales and admin can read visits */ }
  }

  async function refreshStockItems() {
    const { data, error } = await supabase.from('stock_items').select('*').order('item_name')
    if (error) return
    setStockItems((data || []).map(mapStockItem))
  }

  async function refreshStockIn() {
    const { data, error } = await supabase.from('stock_in').select('*')
    if (error) return
    setStockIn((data || []).map(mapStockIn))
  }

  async function refreshStockOut() {
    const { data, error } = await supabase.from('stock_out').select('*')
    if (error) return
    setStockOut((data || []).map(mapStockOut))
  }

  async function refreshMemberNames() {
    const { data, error } = await supabase.rpc('member_names')
    if (error) return
    const map = {}
    ;(data || []).forEach((row) => { map[row.id] = { fullName: row.full_name, department: row.department } })
    setMemberNames(map)
  }

  async function refreshCommissionRate() {
    const { data, error } = await supabase.rpc('get_commission_rate')
    if (error) return
    setCommissionRate(Number(data) || 500)
  }

  async function refreshJobs() {
    const { data, error } = await supabase.from('jobs').select('*')
    if (error) { showToast('Failed to load job cards.', 'error'); return }
    setJobs((data || []).map(mapJob))
    await refreshCustomerIdsWithJobs()
  }

  async function refreshCustomers() {
    const { data, error } = await supabase.from('customers').select('*')
    if (error) return
    setCustomers((data || []).map(mapCustomer))
  }

  async function refreshCustomerIdsWithJobs() {
    const { data, error } = await supabase.rpc('customers_with_jobs')
    if (error) return
    setCustomerIdsWithJobs(new Set((data || []).map((r) => r.customer_id)))
  }

  async function refreshUsers() {
    const { data, error } = await supabase.from('profiles').select('*')
    if (error) return
    setAllUsers((data || []).map(mapProfile))
  }

  async function refreshAppSettings() {
    const { data, error } = await supabase.from('app_settings').select('signup_access_code, commission_per_customer, last_backup_at, last_backup_by').eq('id', true).single()
    if (error) return
    setAccessCode(data?.signup_access_code || '')
    setLastBackup({ at: data?.last_backup_at || null, by: data?.last_backup_by || null })
    setCommissionRate(Number(data?.commission_per_customer) || 500)
  }

  async function handleUpdateAccessCode(newCode) {
    const { error } = await supabase.from('app_settings').update({ signup_access_code: newCode }).eq('id', true)
    if (error) { showToast('Failed to update access code.', 'error'); return }
    showToast('Access code updated.')
    await refreshAppSettings()
  }

  async function handleUpdateCommissionRate(newRate) {
    const { error } = await supabase.from('app_settings').update({ commission_per_customer: newRate }).eq('id', true)
    if (error) { showToast('Failed to update commission rate.', 'error'); return }
    showToast('Commission rate updated.')
    await refreshAppSettings()
  }

  // Only clears this month's commissions -- that's all the Commissions tab
  // shows, so the button can never silently clear older ones that aren't
  // visible on screen.
  // Marks exactly the customers the Director was looking at as paid (one click per person, whichever month): what you see is what gets paid.
  // The database refuses anyone who is not the Director.
  async function handleMarkCommissionPaid(member, customerIds) {
    const ids = [...new Set(customerIds || [])]
    if (ids.length === 0) return false
    const paidAt = new Date().toISOString()
    let marked = 0
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase.from('customers').update({ commission_paid_at: paidAt })
        .in('id', ids.slice(i, i + 200)).eq('recorded_by', member.id).eq('commission_exempt', false).is('commission_paid_at', null).select('id')
      if (error) { showToast(/Director/.test(error.message || '') ? 'Only the Director can mark commission as paid.' : 'Failed to mark commission as paid.', 'error'); await refreshCustomers(); return false }
      marked += (data || []).length
    }
    if (marked === 0) { showToast('Nothing to mark: it was already paid.', 'error'); await refreshCustomers(); return false }
    showToast(`Marked ${member.fullName}'s ${marked} commission${marked === 1 ? '' : 's'} as paid.`)
    await refreshCustomers()
    return true
  }

  // Customer status is no longer independently editable -- it's derived
  // from the linked job's status (see AdminDashboard), so there's nothing
  // to update here anymore.

  // Single source of truth for auth state. Handles first load, sign-in,
  // sign-out, and the password-recovery link redirect.
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setAuthView('reset')
        setBooting(false)
        return
      }
      if (event === 'SIGNED_OUT') {
        currentUserRef.current = null
        setCurrentUser(null)
        setJobs([])
        setAllUsers([])
        setReceipts([])
        setReceiptMessages([])
        setApHosts([])
        setApHostsError('')
        setConductRows([])
        setDisagreeRows([])
        setConductLoaded(false)
        setConductError('')
        setLetterRows([])
        setLettersLoaded(false)
        setLettersError('')
        setCommRows([])
        setCommRecipients([])
        setCommLoaded(false)
        setCommError('')
        setBankDetails({})
        setBankLoaded(false)
        setAuthView('login')
        setBooting(false)
        return
      }
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
        if (session?.user) loadProfileAndData(session.user.id)
        else setBooting(false)
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  // Realtime: keep everyone's view in sync when any job card changes,
  // mirroring the shared, always-current data everyone had before.
  useEffect(() => {
    if (!currentUser) return
    const channel = supabase
      .channel('jobs-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'jobs' }, () => {
        refreshJobs()
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id])

  // Other admins' backups show up here without a reload, and the leave numbers refresh when the window regains focus.
  useEffect(() => {
    if (!currentUser) return undefined
    const onFocus = () => { if (currentUserRef.current) { refreshLeave(); refreshLetters(); refreshCommunications(); if (currentUserRef.current.role === 'admin') { refreshAppSettings(); refreshReceipts(); refreshReceiptMessages(); refreshApHosts(); refreshConduct() } } }
    window.addEventListener('focus', onFocus)
    let channel = null, receiptsChannel = null
    // a letter issued to (or opened by, or withdrawn for) this person shows up without a reload; the database only tells each person about their own
    const lettersChannel = supabase.channel('letters-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'warning_letters' }, () => refreshLetters()).subscribe()
    // the same for a communication sent to this person (Update 56): the notice and the unread count appear without a reload
    const commChannel = supabase.channel('communications-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'communications' }, () => refreshCommunications())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'communication_recipients' }, () => refreshCommunications())
      .subscribe()
    if (currentUser.role === 'admin') {
      channel = supabase.channel('settings-realtime').on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => refreshAppSettings()).subscribe()
      // a receipt sent (or deleted) by another admin changes who is Active, so the list follows it
      // ...and WhatsApp's news about a message (sent, delivered, read, failed) shows up as it arrives
      receiptsChannel = supabase.channel('receipts-realtime')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customer_receipts' }, () => refreshReceipts())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'receipt_messages' }, () => refreshReceiptMessages())
        .subscribe()
    }
    return () => { window.removeEventListener('focus', onFocus); if (channel) supabase.removeChannel(channel); if (receiptsChannel) supabase.removeChannel(receiptsChannel); supabase.removeChannel(lettersChannel); supabase.removeChannel(commChannel) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id])

  async function handleSignup(form) {
    setAuthError('')
    try {
      const { data: codeOk, error: codeCheckErr } = await supabase.rpc('check_access_code', { candidate: form.accessCode.trim() })
      if (!codeCheckErr && codeOk === false) {
        setAuthError('That access code is incorrect. Ask an admin for the current one.')
        return
      }
      const { data, error } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          data: {
            username: form.username.trim(),
            full_name: form.fullName.trim(),
            contact: form.contact.trim(),
            title: tidyTitle(form.title) || null,
            access_code: form.accessCode.trim(),
            department: form.department,
          },
        },
      })
      if (error) {
        const msg = (error.message || '').toLowerCase()
        if (msg.includes('invalid_access_code')) setAuthError('That access code is incorrect. Ask an admin for the current one.')
        else if (msg.includes('username')) setAuthError('That username is already taken. Please choose another.')
        else if (msg.includes('already registered') || msg.includes('already been registered')) setAuthError('An account with that email already exists.')
        else if (msg.includes('duplicate') || msg.includes('unique constraint')) setAuthError('That username is already taken. Please choose another.')
        else setAuthError(error.message)
        return
      }
      if (data.session) {
        // Email confirmation is off in your Supabase project — signed in immediately.
        showToast('Account created. Welcome to Swahili Net Solution!')
      } else {
        // Email confirmation is on (Supabase's default) — they must confirm before logging in.
        setAuthNotice('Account created! Check your email to confirm it, then log in.')
        setAuthView('login')
      }
    } catch (err) {
      setAuthError('Something went wrong. Please try again.')
    }
  }

  async function handleLogin(email, password) {
    setAuthError('')
    setAuthNotice('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      setAuthError(error.message.includes('Invalid login credentials') ? 'Incorrect email or password.' : error.message)
      return false
    }
    return true
  }

  async function handleLogout() {
    await supabase.auth.signOut()
  }

  async function handleForgotPassword(email) {
    setAuthError('')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error) { setAuthError(error.message); return false }
    return true
  }

  async function handleResetPassword(newPassword) {
    setAuthError('')
    const { data, error } = await supabase.auth.updateUser({ password: newPassword })
    if (error) { setAuthError(error.message); return }
    showToast('Password updated!')
    if (data?.user) await loadProfileAndData(data.user.id)
  }

  // A member whose profile is not complete cannot file a job (Update 50). The screens check first and the database has the last word, so a
  // refusal for that reason (a screen that is out of date, or a profile that changed since it was loaded) is handled here: the profile
  // is read again so the banner is right, and the form is told, so it stays open with what was typed and shows the message.
  // Returns { ok: true }, { ok: false, profileIncomplete: true }, { ok: false, faultReport: true } or { ok: false }.
  async function handleAddJob(formData) {
    const { error } = await supabase.from('jobs').insert({ ...jobToDbFields(formData), member_id: currentUserRef.current.id })
    if (error) {
      if (isProfileIncompleteError(error)) {
        await reloadSelf()
        await refreshBank()
        return { ok: false, profileIncomplete: true }
      }
      // Update 52: the database refuses a new job from a member when the reported fault or how it was solved is empty (the form asks for
      // both first, so this is only a form that is out of date). The form stays open, with what was typed, and says so.
      if (isFaultReportError(error)) {
        showToast(FAULT_REPORT_MESSAGE, 'error')
        return { ok: false, faultReport: true }
      }
      showToast('Failed to save job card.', 'error')
      return { ok: false }
    }
    showToast('Job card filed successfully.')
    await refreshJobs()
    return { ok: true }
  }

  // Admin creating a brand-new job and handing it to a Technical or Sales &
  // reported or raised issue), rather than a member filing their own.
  async function handleAssignJob(formData) {
    const { error } = await supabase.from('jobs').insert({
      ...jobToDbFields(formData),
      member_id: formData.assignedTo,
      assigned_by: currentUserRef.current.id,
      raised_by: formData.raisedBy || null,
      customer_id: formData.customerId || null,
    })
    if (error) { showToast('Failed to assign job.', 'error'); return }
    showToast('Job assigned.')
    await refreshJobs()
  }

  // For a job a member filed themselves (or that was auto-created from a
  // customer's desired date) — admin can hand it to someone else, but
  // can't touch any of its other details.
  // Note: reassigning a self-filed job (the "reassignOnly" flow in
  // JobFormModal) goes through handleUpdateJob below, not a separate
  // function -- its assignedTo branch already handles setting member_id
  // and assigned_by correctly.

  async function handleAddCustomer(formData) {
    const { data: inserted, error } = await supabase.from('customers')
      .insert({ ...customerToDbFields(formData), recorded_by: currentUserRef.current.id })
      .select().single()
    if (error) { showToast('Failed to save customer.', 'error'); return }

    const earnsCommission = COMMISSION_DEPARTMENTS.includes(currentUserRef.current.department)
    let message = earnsCommission ? `Customer recorded — KSh ${commissionRate} commission added.` : 'Customer recorded.'

    // A desired service date turns into a real, tracked job automatically —
    // not just a note that relies on someone remembering to act on it.
    if (formData.desiredDate) {
      // This job is filed for the member, so like any job they file it needs a complete profile (Update 50). The database says no
      // when it is not; the customer is still recorded, and the member is told why the follow-up job is missing.
      const { error: jobError } = await supabase.from('jobs').insert({
        job_type: 'New Installation',
        location: formData.location,
        requested_by: `${formData.firstName} ${formData.lastName}`,
        requester_contact: formData.contact,
        visit_date: formData.desiredDate,
        transport_from: 'Office',
        transport_to: [formData.location],
        transport_amount: 0,
        status: 'Pending',
        priority: 'Normal',
        notes: `Follow-up for potential customer.${formData.notes ? ' ' + formData.notes : ''} Interested in ${formData.interestedPackage || 'a package (not yet specified)'}.`,
        member_id: currentUserRef.current.id,
        raised_by: currentUserRef.current.id,
        customer_id: inserted.id,
      })
      if (!jobError) message += ` A follow-up job was scheduled for ${formData.desiredDate}.`
      else if (isProfileIncompleteError(jobError)) {
        message += ' The follow-up job was not scheduled because your profile is not complete. Update your profile, then file the job yourself.'
        await reloadSelf()
        await refreshBank()
      }
      await refreshJobs()
    }

    showToast(message)
    await refreshCustomers()
  }

  async function handleUpdateCustomer(id, formData) {
    const { error } = await supabase.from('customers').update(customerToDbFields(formData)).eq('id', id)
    if (error) { showToast('Failed to update customer.', 'error'); return }
    showToast('Customer updated.')
    await refreshCustomers()
  }

  async function handleDeleteCustomer(id) {
    const { error } = await supabase.from('customers').delete().eq('id', id)
    if (error) { showToast('Failed to delete customer.', 'error'); return }
    showToast('Customer deleted.')
    await refreshCustomers()
  }

  // AP hosts (Update 54). Each of these answers { ok, message }, so the form can stay open with what was typed and say what went wrong.
  // The database has the last word: a serial number already on the list, an empty box and a non-admin are all refused there.
  async function handleAddApHost(clean) {
    const { error } = await supabase.from('ap_hosts').insert(apHostToDbFields(clean))
    if (error) return { ok: false, message: apHostErrorMessage(error) }
    showToast('AP host added.')
    await refreshApHosts()
    return { ok: true }
  }

  async function handleUpdateApHost(id, clean) {
    const { data, error } = await supabase.from('ap_hosts').update(apHostToDbFields(clean)).eq('id', id).select('id')
    if (error) return { ok: false, message: apHostErrorMessage(error) }
    if (!data || data.length === 0) { await refreshApHosts(); return { ok: false, message: 'This host is no longer on the list. The list has been refreshed.' } }
    showToast('AP host updated.')
    await refreshApHosts()
    return { ok: true }
  }

  async function handleDeleteApHost(host) {
    const { data, error } = await supabase.from('ap_hosts').delete().eq('id', host.id).select('id')
    if (error) { showToast(apHostErrorMessage(error, 'Could not remove the host. Please try again.'), 'error'); return { ok: false } }
    await refreshApHosts()
    if (!data || data.length === 0) { showToast('Nothing was removed: this host is no longer on the list.', 'error'); return { ok: false } }
    showToast('AP host removed.')
    return { ok: true }
  }

  // Signing the Code of Conduct (Update 54): a person signs for themselves, once. The screen has checked the three answers; the database checks
  // them again, puts the department and the time there itself, and refuses a second signature. Answers { ok, message } so the reader can stay
  // open with what was typed. When the database says it was already signed (another device, another tab) the copies are read again, so the
  // reader shows the signed copy instead of the form.
  async function handleSignConduct(clean) {
    const me = currentUserRef.current
    const { error } = await supabase.from('code_of_conduct_acceptances').insert(conductAcceptanceToDbFields(me.id, CURRENT_CODE_VERSION, clean))
    if (error) {
      await refreshConduct()
      return { ok: false, message: conductErrorMessage(error) }
    }
    showToast('Code of Conduct signed.')
    await refreshConduct()
    return { ok: true }
  }

  // Recording "Disagree" on the Code of Conduct (Update 55): a person records their own answer, once, with an optional short reason. The database
  // puts the department and the time there itself and refuses a second answer, and nobody can change or remove it afterwards. Answers
  // { ok, message } like signing does; a person who has already answered somewhere else (another device) gets the answers read again.
  async function handleDisagreeConduct(reason) {
    const me = currentUserRef.current
    const { error } = await supabase.from('code_of_conduct_disagreements').insert(conductDisagreementToDbFields(me.id, CURRENT_CODE_VERSION, reason))
    if (error) {
      await refreshConduct()
      return { ok: false, message: disagreeErrorMessage(error) }
    }
    showToast('Your answer was recorded.')
    await refreshConduct()
    return { ok: true }
  }

  // ---- Warning letters (Update 55) ------------------------------------------------------------------------------------------
  // Issuing: only the Director can (the database refuses everyone else, and a letter to oneself). The database checks every word again, writes the
  // date, the reference number and the name itself, and refuses a letter that does not climb the ladder (a second warning when a second is already
  // in force). Then the server emails the letter; if that fails the letter is still issued and the Director is told. Answers { ok, message?, letter?, email? }.
  async function handleIssueLetter(member, payload) {
    const { data, error } = await supabase.from('warning_letters').insert(warningLetterToDbFields(member.id, payload)).select('*').single()
    if (error) {
      await refreshLetters()
      return { ok: false, message: letterErrorMessage(error) }
    }
    const letter = mapWarningLetter(data)
    const email = await sendLetterEmail(supabase, letter.id)
    await refreshLetters()
    return { ok: true, letter, email }
  }

  // "Send the email again" (the first try failed, or nobody has sent it yet)
  async function handleResendLetterEmail(letter) {
    const result = await sendLetterEmail(supabase, letter.id)
    await refreshLetters()
    if (result.ok) showToast(`The letter was emailed to ${result.to}.`)
    else showToast(result.message, 'error')
    return result
  }

  // A member opening their own letter: the database remembers the first time (it is the Director's proof that the letter was seen)
  async function handleOpenLetter(letter) {
    const me = currentUserRef.current
    if (!me || letter.memberId !== me.id || letter.viewedAt) return
    const { error } = await supabase.rpc('mark_warning_letter_viewed', { p_id: letter.id })
    if (!error) await refreshLetters()
  }

  // The Director withdrawing a letter (issued by mistake, for example): it stays in the profile, marked as withdrawn, with the reason
  async function handleWithdrawLetter(letter, reason) {
    const { error } = await supabase.rpc('withdraw_warning_letter', { p_id: letter.id, p_reason: reason })
    if (error) return { ok: false, message: letterErrorMessage(error, 'The letter could not be withdrawn. Please try again.') }
    showToast('The letter was withdrawn.')
    await refreshLetters()
    return { ok: true }
  }

  // Signing a letter (Update 59). The member acknowledges that they received it (their signature and the day they acknowledge it; the day it was received is
  // the day the email went, and the database fixes it), and the Director signs a letter that was issued without his signature. The database is the only
  // thing that writes a signature on a letter: it checks the strokes, who is signing, that the letter is theirs and that nothing is signed twice.
  // Both answer { ok, message? }. After a refusal the letters are read again, so a letter that was signed on another screen shows as signed.
  async function handleAcknowledgeLetter(letter, signature, date) {
    const { error } = await supabase.rpc('acknowledge_warning_letter', { p_id: letter.id, p_signature: signature, p_date: date })
    if (error) {
      await refreshLetters()
      return { ok: false, message: letterErrorMessage(error, 'Your signature could not be added to the letter. Please try again.') }
    }
    showToast('Your signature and the date are on the letter.')
    await refreshLetters()
    return { ok: true }
  }
  async function handleSignLetter(letter, signature) {
    const { error } = await supabase.rpc('sign_warning_letter', { p_id: letter.id, p_signature: signature })
    if (error) {
      await refreshLetters()
      return { ok: false, message: letterErrorMessage(error, 'Your signature could not be added to the letter. Please try again.') }
    }
    showToast('Your signature is on the letter.')
    await refreshLetters()
    return { ok: true }
  }

  // ---- Communications (Update 56) ----------------------------------------------------------------------------------------------------------------
  // Sending: only the Director can send the six official kinds and any admin can post news (the database refuses everyone else). The database checks every
  // word again, writes the date, the number and the sender's name, and works out who it goes to. Answers { ok, message?, communication? }.
  async function handleIssueCommunication(clean) {
    const { data, error } = await supabase.rpc('issue_communication', issueParams(clean))
    if (error) {
      await refreshCommunications()
      return { ok: false, message: communicationErrorMessage(error, undefined, { photo: Boolean(clean.photo) }) }
    }
    await refreshCommunications()
    const row = Array.isArray(data) ? data[0] : data
    return { ok: true, communication: row ? mapCommunication(row) : null }
  }

  // The photo of a piece of news (Update 57), read when the news is opened. A photo never changes once it is posted, so the ones read are kept for the next time.
  async function handleLoadCommunicationPhoto(communication) {
    const kept = commPhotos.current
    if (kept.has(communication.id)) return kept.get(communication.id)
    const { data, error } = await supabase.from('communication_photos').select('photo').eq('communication_id', communication.id).maybeSingle()
    if (error) throw error
    const url = data && typeof data.photo === 'string' ? data.photo : ''
    if (url) { kept.set(communication.id, url); if (kept.size > 12) kept.delete(kept.keys().next().value) }
    return url
  }

  // A person opening a paper that was sent to them: the database remembers the first time (that is what takes away the "New" mark and tells the Director it was read)
  async function handleViewCommunication(item) {
    if (!item || item.source !== 'communication' || !item.toMe || !item.unread) return
    const { error } = await supabase.rpc('mark_communication_viewed', { p_id: item.id })
    if (!error) await refreshCommunications()
  }

  // Taking a paper back (sent by mistake, for example): it stays in the list, marked as withdrawn, with the reason
  async function handleWithdrawCommunication(item, reason) {
    const { error } = await supabase.rpc('withdraw_communication', { p_id: item.id, p_reason: reason })
    if (error) return { ok: false, message: communicationErrorMessage(error, 'It could not be withdrawn. Please try again.') }
    showToast('It was withdrawn.')
    await refreshCommunications()
    return { ok: true }
  }

  // Marks every one of a member's jobs within the given day range as paid
  // in one go -- a batch update, not one job at a time, since that's how
  // transport actually gets settled (the whole day's total, at once).
  async function handleMarkTransportPaid(member, dayStart, dayEnd) {
    const { error } = await supabase.from('jobs').update({ transport_paid_at: new Date().toISOString() })
      .eq('member_id', member.id)
      .is('transport_paid_at', null)
      .gte('created_at', dayStart.toISOString())
      .lt('created_at', dayEnd.toISOString())
    if (error) { showToast('Failed to mark transport as paid.', 'error'); return }
    showToast(`Marked ${member.fullName}'s transport as paid.`)
    await refreshJobs()
  }

  async function handleAddExpense(formData) {
    const { error } = await supabase.from('expenses').insert({
      ...expenseToDbFields(formData),
      submitted_by: currentUserRef.current.id,
    })
    if (error) { showToast('Failed to submit request.', 'error'); return }
    showToast('Purchase request submitted for approval.')
    await refreshExpenses()
  }

  // Admin-only, per RLS -- the provider isn't SNS staff, so there's no
  // Team Lead check to make here the way there is for a Purchase.
  async function handleAddService(formData) {
    const { error } = await supabase.from('expenses').insert({
      ...serviceToDbFields(formData),
      submitted_by: currentUserRef.current.id,
    })
    if (error) { console.error('Service request failed:', error); showToast('Failed to submit service request.', 'error'); return }
    showToast('Service request submitted for approval.')
    await refreshExpenses()
  }

  // The one thing a submitter can do to their own row: once it's Approved,
  // attach the receipt and move it to Purchased. RLS backs this up with
  // its own narrow rule -- this can't accidentally jump straight to Paid
  // or touch a row that isn't Approved and isn't theirs.
  async function handleAttachReceipt(expense, formData) {
    const filePath = `${currentUserRef.current.id}/${Date.now()}-${formData.receiptFile.name}`
    const { error: uploadError } = await supabase.storage.from('receipts').upload(filePath, formData.receiptFile)
    if (uploadError) { showToast('Failed to upload receipt.', 'error'); return }

    const { error } = await supabase.from('expenses').update({
      amount: Number(formData.amount),
      purchase_date: formData.purchaseDate,
      receipt_path: filePath,
      receipt_uploaded_at: new Date().toISOString(),
      status: 'Purchased',
    }).eq('id', expense.id)
    if (error) { showToast('Failed to save receipt.', 'error'); return }
    showToast('Receipt attached — awaiting payment.')
    await refreshExpenses()
  }

  // payNow reflects the Director's choice between "Approve and Pay" (money
  // moves right away) and "Approve" alone (pay later, once there's proof
  // of purchase). For a Service -- which never goes through the
  // attach-receipt step -- approving with payNow has nothing left to wait
  // for, so it goes straight to Paid instead of sitting at Approved.
  async function handleApproveExpense(expense, payNow) {
    const isServicePaidNow = expense.entryType === 'service' && payNow
    const { error } = await supabase.from('expenses').update({
      status: isServicePaidNow ? 'Paid' : 'Approved',
      reviewed_by: currentUserRef.current.id,
      reviewed_at: new Date().toISOString(),
      admin_notes: null,
      paid_at: payNow ? new Date().toISOString() : null,
    }).eq('id', expense.id)
    if (error) { showToast('Failed to approve expense.', 'error'); return }
    showToast(payNow ? 'Approved and marked as paid.' : 'Approved — pay once purchased.')
    await refreshExpenses()
  }

  async function handleRejectExpense(expense, notes) {
    const { error } = await supabase.from('expenses').update({
      status: 'Rejected', reviewed_by: currentUserRef.current.id, reviewed_at: new Date().toISOString(), admin_notes: notes?.trim() || null,
    }).eq('id', expense.id)
    if (error) { showToast('Failed to reject expense.', 'error'); return }
    showToast('Expense rejected.')
    await refreshExpenses()
  }

  async function handleMarkExpensePaid(expense) {
    const { error } = await supabase.from('expenses').update({ status: 'Paid', paid_at: new Date().toISOString() }).eq('id', expense.id)
    if (error) { showToast('Failed to mark expense as paid.', 'error'); return }
    showToast('Expense marked as paid.')
    await refreshExpenses()
  }

  async function handleDeleteExpense(expense) {
    const { error } = await supabase.from('expenses').delete().eq('id', expense.id)
    if (error) { showToast('Failed to delete expense.', 'error'); return }
    showToast('Expense deleted.')
    await refreshExpenses()
  }

  async function handleAddStockItem(formData) {
    const { error } = await supabase.from('stock_items').insert(stockItemToDbFields(formData))
    if (error) { showToast(error.code === '23505' ? 'That item code is already in use.' : 'Failed to add item.', 'error'); return }
    showToast('Item added to catalog.')
    await refreshStockItems()
  }

  async function handleUpdateStockItem(id, formData) {
    const { error } = await supabase.from('stock_items').update(stockItemToDbFields(formData)).eq('id', id)
    if (error) { showToast(error.code === '23505' ? 'That item code is already in use.' : 'Failed to update item.', 'error'); return }
    showToast('Item updated.')
    await refreshStockItems()
  }

  async function handleDeleteStockItem(item) {
    const { error } = await supabase.from('stock_items').delete().eq('id', item.id)
    if (error) { showToast('Failed to delete — this item has stock history recorded against it.', 'error'); return }
    showToast('Item deleted.')
    await refreshStockItems()
  }

  // ---- field visits (Sales & Marketing) ------------------------------------------------------
  async function handleAddPlace(formData) {
    const { error } = await supabase.from('places').insert({ ...placeToDbFields(formData), created_by: currentUserRef.current.id })
    if (error) { showToast(error.code === '23505' ? 'That place is already on the list.' : 'Failed to add the place.', 'error'); return false }
    showToast('Place added.')
    await refreshPlaces()
    return true
  }

  // A visit can create its place in the same step ("+ Add a new place" in the form).
  async function handleRecordVisit(formData) {
    let placeId = formData.placeId
    if (!placeId && formData.newPlace) {
      const { data, error } = await supabase.from('places').insert({ ...placeToDbFields(formData.newPlace), created_by: currentUserRef.current.id }).select('id').single()
      if (error) { showToast(error.code === '23505' ? 'That place is already on the list. Pick it from the list instead.' : 'Failed to add the place.', 'error'); return false }
      placeId = data.id
    }
    const { error } = await supabase.from('visits').insert({ ...visitToDbFields({ ...formData, placeId }), visited_by: currentUserRef.current.id })
    if (error) { showToast('Failed to save the visit.', 'error'); await refreshPlaces(); return false }
    showToast('Visit recorded.')
    await refreshPlaces()
    await refreshVisits()
    return true
  }

  async function handleDeleteVisit(visit) {
    const { error } = await supabase.from('visits').delete().eq('id', visit.id)
    if (error) { showToast('Failed to delete the visit.', 'error'); return }
    showToast('Visit deleted.')
    await refreshVisits()
  }

  async function handleSetPlaceActive(place, active) {
    const { error } = await supabase.from('places').update({ active }).eq('id', place.id)
    if (error) { showToast('Failed to update the place.', 'error'); return }
    showToast(active ? 'Place restored.' : 'Place archived.')
    await refreshPlaces()
  }

  // ---- update 40: retrieved routers, bank details, leave, pictures, backups, customer ownership ------------------
  // A retrieved router also changes the stock list (the database adds or removes the stock rows), so an admin's stock refreshes with it.
  async function refreshRetrievedRouters(withStock = true) {
    const { data, error } = await supabase.from('retrieved_routers').select('*')
    if (!error) setRetrievedRouters((data || []).map(mapRetrievedRouter))
    if (withStock && currentUserRef.current && currentUserRef.current.role === 'admin') { await refreshStockIn(); await refreshStockOut() }
  }

  async function refreshDeviceItems() {
    const { data, error } = await supabase.rpc('device_items')
    if (!error) setDeviceItems((data || []).map(mapDeviceItem))
  }

  // The bank details of everyone this person may see, as { memberId: details }; null when they could not be read.
  async function fetchBank() {
    const { data, error } = await supabase.from('staff_bank_details').select('*')
    if (error) return null
    const map = {}
    ;(data || []).forEach((row) => { map[row.member_id] = mapBank(row) })
    return map
  }

  async function refreshBank() {
    const map = await fetchBank()
    if (!map) return
    setBankDetails(map)
    setBankLoaded(true)
  }

  async function refreshLeave(profile = currentUserRef.current) {
    if (!profile) return
    const [reqs, adjs, hol, pol, sum] = await Promise.all([
      supabase.from('leave_requests').select('*'),
      supabase.from('leave_adjustments').select('*'),
      supabase.from('non_working_days').select('*').order('day'),
      supabase.rpc('leave_policy'),
      supabase.rpc('leave_summary'),
    ])
    if (!reqs.error) setLeaveRequests((reqs.data || []).map(mapLeaveRequest))
    if (!adjs.error) setLeaveAdjustments((adjs.data || []).map(mapLeaveAdjustment))
    if (!hol.error) setHolidays((hol.data || []).map(mapHoliday))
    if (!pol.error && pol.data) setLeavePolicy(pol.data)
    if (!sum.error && sum.data) setLeaveSummary(sum.data)
    if (profile.role === 'admin') {
      const { data } = await supabase.rpc('leave_overview')
      setLeaveOverview(data || [])
    }
  }

  // The database does the arithmetic and enforces every rule; the screen only asks and shows the answer.
  async function handlePreviewLeave(start, end, memberId) {
    const { data, error } = await supabase.rpc('leave_preview', { p_start: start, p_end: end, p_member: memberId || null })
    if (error || !data) return { ok: false, message: 'Could not check these dates. Please try again.', days: null }
    return data
  }

  async function handleApplyLeave({ startDate, endDate, reason }) {
    const me = currentUserRef.current
    const { error } = await supabase.from('leave_requests').insert({ member_id: me.id, start_date: startDate, end_date: endDate, reason: reason || null })
    if (error) { showToast(error.message || 'Could not send the leave request.', 'error'); return false }
    showToast(me.isDirector ? 'Leave recorded and approved.' : 'Leave request sent to the Director.')
    await refreshLeave()
    return true
  }

  async function handleCancelLeave(request) {
    const { data, error } = await supabase.from('leave_requests').update({ status: 'cancelled' }).eq('id', request.id).select('id')
    if (error || !data || data.length === 0) { showToast((error && error.message) || 'Could not cancel this leave.', 'error'); return }
    showToast('Leave cancelled.')
    await refreshLeave()
  }

  // Row-level security makes a request invisible to anyone but its owner and the Director, so "no rows changed" means "not allowed".
  async function handleDecideLeave(request, status, note) {
    const { data, error } = await supabase.from('leave_requests').update({ status, decision_note: note || null }).eq('id', request.id).select('id')
    if (error) { showToast(error.message || 'Could not save the decision.', 'error'); await refreshLeave(); return }
    if (!data || data.length === 0) { showToast('Only the Director can approve or reject leave.', 'error'); return }
    showToast(status === 'approved' ? 'Leave approved.' : 'Leave rejected.')
    await refreshLeave()
  }

  async function handleRecordLeave({ memberId, startDate, endDate, reason }) {
    const { error } = await supabase.from('leave_requests').insert({ member_id: memberId, start_date: startDate, end_date: endDate, reason: reason || null, status: 'approved' })
    if (error) { showToast(error.message || 'Could not record the leave.', 'error'); return false }
    showToast('Leave recorded.')
    await refreshLeave()
    return true
  }

  // Update 54: the Director records days a member was away without telling the office. The database counts them against the member's leave days
  // and checks every rule (today or the past only, one leave year, no overlap, a person who has leave days); the preview is its answer.
  async function handlePreviewAbsence(start, end, memberId) {
    const { data, error } = await supabase.rpc('leave_absence_preview', { p_member: memberId, p_start: start, p_end: end })
    if (error || !data) return { ok: false, message: 'Could not check these dates. Please try again.', days: null, left_after: null }
    return data
  }

  async function handleRecordAbsence({ memberId, startDate, endDate, reason }) {
    const { error } = await supabase.from('leave_requests').insert({ member_id: memberId, start_date: startDate, end_date: endDate, reason: reason || null, no_notice: true, status: 'approved' })
    if (error) { showToast(error.message || 'Could not record the absence.', 'error'); return false }
    showToast('Absence recorded. The days were taken from their leave.')
    await refreshLeave()
    return true
  }

  async function handleAdjustLeave({ memberId, days, note }) {
    const { error } = await supabase.from('leave_adjustments').insert({ member_id: memberId, leave_year: currentLeaveYear(leavePolicy.year_start_month), days, note })
    if (error) { showToast('Could not save the adjustment.', 'error'); return false }
    showToast('Leave days adjusted.')
    await refreshLeave()
    return true
  }

  async function handleSaveLeavePolicy(values) {
    const { error } = await supabase.from('app_settings').update(values).eq('id', true)
    if (error) { showToast(error.message || 'Could not save the leave policy.', 'error'); return }
    showToast('Leave policy saved.')
    await refreshLeave()
  }

  async function handleAddHoliday({ day, name }) {
    const { error } = await supabase.from('non_working_days').insert({ day, name })
    if (error) { showToast(error.code === '23505' ? 'That date is already on the list.' : 'Could not add the holiday.', 'error'); return }
    showToast('Holiday added.')
    await refreshLeave()
  }

  async function handleRemoveHoliday(holiday) {
    const { error } = await supabase.from('non_working_days').delete().eq('id', holiday.id)
    if (error) { showToast('Could not remove the holiday.', 'error'); return }
    showToast('Holiday removed.')
    await refreshLeave()
  }

  async function handleAddKenyanHolidays(list) {
    const { error } = await supabase.from('non_working_days').upsert(list.map((h) => ({ day: h.day, name: h.name })), { onConflict: 'day', ignoreDuplicates: true })
    if (error) { showToast('Could not add the public holidays.', 'error'); return }
    showToast(`Public holidays added for this leave year.`)
    await refreshLeave()
  }

  async function reloadSelf() {
    const { data } = await supabase.from('profiles').select('*').eq('id', currentUserRef.current.id).single()
    if (data) { const p = mapProfile(data); currentUserRef.current = p; setCurrentUser(p) }
    if (currentUserRef.current.role === 'admin') await refreshUsers()
  }

  async function removeOldAvatars(userId, keepPath) {
    const { data } = await supabase.storage.from('avatars').list(userId)
    const old = (data || []).map((f) => `${userId}/${f.name}`).filter((p) => p !== keepPath)
    if (old.length) await supabase.storage.from('avatars').remove(old)
  }

  async function handleUploadAvatar(file) {
    const me = currentUserRef.current
    try {
      const blob = await processAvatar(file)
      const path = `${me.id}/avatar-${Date.now()}.jpg`
      const { error: uploadError } = await supabase.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
      if (uploadError) { showToast('The picture could not be uploaded. Ask your admin to run the latest database update (update 40).', 'error'); return }
      const { data: pub } = supabase.storage.from('avatars').getPublicUrl(path)
      const { error } = await supabase.from('profiles').update({ avatar_url: pub.publicUrl }).eq('id', me.id)
      if (error) { showToast('The picture was uploaded but could not be saved to your profile.', 'error'); return }
      await removeOldAvatars(me.id, path)
      await reloadSelf()
      showToast('Profile picture updated.')
    } catch (e) { showToast((e && e.message) || 'That picture could not be used.', 'error') }
  }

  async function handleRemoveAvatar(profileId) {
    const id = profileId || currentUserRef.current.id
    const { error } = await supabase.from('profiles').update({ avatar_url: null }).eq('id', id)
    if (error) { showToast('Could not remove the picture.', 'error'); return }
    await removeOldAvatars(id, null)
    if (id === currentUserRef.current.id) await reloadSelf()
    else if (currentUserRef.current.role === 'admin') await refreshUsers()
    showToast('Picture removed.')
  }

  function handleBackupRecorded(at) { setLastBackup({ at: at || new Date().toISOString(), by: currentUserRef.current.id }) }

  async function handleAddRouter(form) {
    const me = currentUserRef.current
    const { error } = await supabase.from('retrieved_routers').insert({ ...retrievedRouterToDbFields(form), retrieved_by: form.retrievedBy || me.id, recorded_by: me.id })
    if (error) { showToast(routerFailure(error, 'Failed to save the record.'), 'error'); return false }
    showToast(!form.stockItemId ? 'Retrieved router recorded. It is not linked to a router item, so it is not counted in the stock.'
      : form.condition === 'working' ? 'Retrieved router recorded and added to the stock list.'
      : 'Retrieved router recorded. It is not working, so it is not counted in the stock.')
    await refreshRetrievedRouters()
    return true
  }

  async function handleUpdateRouter(id, form) {
    const { error } = await supabase.from('retrieved_routers').update(retrievedRouterToDbFields(form)).eq('id', id)
    if (error) { showToast(routerFailure(error, 'Failed to update the record.'), 'error'); return false }
    showToast('Record updated.')
    await refreshRetrievedRouters()
    return true
  }

  async function handleSetRouterStatus(row, status, note) {
    const { error } = await supabase.from('retrieved_routers').update({ status, status_note: note || null }).eq('id', row.id)
    if (error) { showToast(routerFailure(error, 'Failed to update the router.'), 'error'); return }
    showToast('Router updated.')
    await refreshRetrievedRouters()
  }

  async function handleDeleteRouter(row) {
    const { error } = await supabase.from('retrieved_routers').delete().eq('id', row.id)
    if (error) { showToast(routerFailure(error, 'Failed to delete the record.'), 'error'); return }
    showToast('Record deleted.')
    await refreshRetrievedRouters()
  }

  // ---- update 46: only working routers count; a working one can be used again in an installation ----------
  // The database refuses with a plain sentence (written for people); a missing function means update 46 has not been run yet.
  const routerFailure = (error, fallback) => (/schema cache|does not exist|Could not find the function/i.test(error.message || '')
    ? 'This needs update 46 in the database: run supabase/update-46-migration.sql first.' : (error.code === 'P0001' && error.message ? error.message : fallback))

  // Use a retrieved working router in a new installation or a replacement (one step: the Stock Out and the router record)
  async function handleIssueRouter(row, form) {
    const { error } = await supabase.rpc('issue_retrieved_router', issueRouterArgs(row.id, form))
    if (error) { showToast(routerFailure(error, 'Could not issue the router.'), 'error'); return false }
    showToast('Router issued. It has left the stock.')
    await refreshRetrievedRouters()
    return true
  }

  async function handleUndoReissue(row) {
    const { error } = await supabase.rpc('undo_router_reissue', { p_router: row.id })
    if (error) { showToast(routerFailure(error, 'Could not undo the re-issue.'), 'error'); return false }
    showToast('Re-issue undone. The router is back in the store.')
    await refreshRetrievedRouters()
    return true
  }

  // Repaired: working again and in the store, so it counts in the stock
  async function handleMarkRouterWorking(row) {
    const patch = { condition: 'working', status: 'in_store' }
    if (row.status !== 'in_store') patch.status_note = null
    const { error } = await supabase.from('retrieved_routers').update(patch).eq('id', row.id)
    if (error) { showToast(routerFailure(error, 'Could not update the router.'), 'error'); return false }
    showToast(row.stockItemId ? 'Marked as working. It is now counted in the stock.' : 'Marked as working. Link it to a router item so it is counted in the stock.')
    await refreshRetrievedRouters()
    return true
  }

  // Link working routers that were recorded without a stock item: [{ id, stockItemId }]
  async function handleLinkRouters(links) {
    let done = 0, failed = 0
    for (const l of links) {
      const { error } = await supabase.from('retrieved_routers').update({ stock_item_id: l.stockItemId }).eq('id', l.id)
      if (error) failed += 1; else done += 1
    }
    showToast(failed ? `${done} linked, ${failed} could not be linked.` : `${done} router${done === 1 ? '' : 's'} linked and added to the stock.`, failed ? 'error' : undefined)
    await refreshRetrievedRouters()
    return failed === 0
  }

  // Which stock items are routers (the "Field device" tick), changed for several at once
  async function handleSetRouterItems(onIds, offIds) {
    for (const [ids, flag] of [[onIds, true], [offIds, false]]) {
      if (!ids.length) continue
      const { error } = await supabase.from('stock_items').update({ is_device: flag }).in('id', ids)
      if (error) { showToast('Could not update the router items.', 'error'); return false }
    }
    showToast('Router items updated.')
    await refreshStockItems()
    await refreshDeviceItems()
    return true
  }

  // Technicians record routers while the admin has the Stock page open, so the page reloads what it shows
  async function handleRefreshStock() {
    await Promise.all([refreshStockItems(), refreshStockIn(), refreshStockOut(), refreshRetrievedRouters(false)])
  }

  // Contracts: everyone reads their own; admins read all. Only the Director can save one (the database refuses anyone else).
  async function refreshContracts() {
    const [rows, hist] = await Promise.all([supabase.from('staff_contracts').select('*'), supabase.from('staff_contract_history').select('*').order('changed_at', { ascending: false })])
    if (!rows.error) { const map = {}; (rows.data || []).forEach((r) => { map[r.member_id] = mapContract(r) }); setContracts(map) }
    if (!hist.error) setContractHistory((hist.data || []).map(mapContractChange))
  }

  async function handleSaveContract(memberId, form) {
    const { error } = await supabase.from('staff_contracts').upsert(contractToDbFields(memberId, form), { onConflict: 'member_id' })
    if (error) { showToast(/row-level security|permission/i.test(error.message || '') ? 'Only the Director can change a contract.' : 'Could not save the contract.', 'error'); return false }
    showToast('Contract saved.')
    await refreshContracts()
    await refreshLeave()
    return true
  }

  // After an import or restore: reload everything the admin sees.
  async function handleDataChanged() {
    await Promise.all([refreshJobs(), refreshCustomers(), refreshExpenses(), refreshRetrievedRouters(), refreshLeave(), refreshContracts(), refreshBank(), refreshUsers(), refreshStockItems(), refreshStockIn(), refreshStockOut(), refreshPlaces(), refreshVisits(), refreshReceipts(), refreshReceiptMessages(), refreshApHosts(), refreshConduct(), refreshLetters(), refreshCommunications()])
  }

  async function handleAddStockIn(formData) {
    const { error } = await supabase.from('stock_in').insert({ ...stockInToDbFields(formData), recorded_by: currentUserRef.current.id })
    if (error) { showToast('Failed to record purchase.', 'error'); return }
    showToast('Stock in recorded.')
    await refreshStockIn()
  }

  // Saves every row in one insert, so a batch either fully lands or not at
  // all -- no half-recorded baseline. Returns true/false so the caller only
  // clears what the user typed when the save actually worked.
  async function handleAddStockInBatch(entries) {
    const rows = entries.map((e) => ({ ...stockInToDbFields(e), recorded_by: currentUserRef.current.id }))
    const { error } = await supabase.from('stock_in').insert(rows)
    if (error) { showToast('Failed to record purchases.', 'error'); return false }
    showToast(rows.length === 1 ? 'Purchase recorded.' : `${rows.length} purchases recorded.`)
    await refreshStockIn()
    return true
  }

  async function handleAddStockOut(formData) {
    const { error } = await supabase.from('stock_out').insert({ ...stockOutToDbFields(formData), recorded_by: currentUserRef.current.id })
    if (error) { showToast('Failed to record issue.', 'error'); return }
    showToast('Stock out recorded.')
    await refreshStockOut()
  }

  // The receipts bucket is private, so viewing one needs a temporary signed
  // link generated on demand -- not a permanent public URL. Returns the
  // URL rather than opening it; the inline viewer (ExpensesList) displays
  // it directly on the page, not in a new tab.
  async function getReceiptUrl(receiptPath) {
    const { data, error } = await supabase.storage.from('receipts').createSignedUrl(receiptPath, 3600)
    if (error) { showToast('Failed to load receipt.', 'error'); return null }
    return data.signedUrl
  }

  async function handleUpdateJob(id, formData) {
    // Reassign-only sends just { assignedTo } — nothing else about the job
    // changed, so don't run it through the full field mapper (which would
    // otherwise build an update full of undefined values for every other
    // column).
    const isReassignOnly = formData.assignedTo && Object.keys(formData).length === 1
    const updates = isReassignOnly ? {} : jobToDbFields(formData)
    if (formData.assignedTo) {
      updates.member_id = formData.assignedTo
      if (currentUserRef.current.role === 'admin') updates.assigned_by = currentUserRef.current.id
    }
    if (formData.raisedBy) updates.raised_by = formData.raisedBy
    const { error } = await supabase.from('jobs').update(updates).eq('id', id)
    if (error) { showToast('Failed to update job card.', 'error'); return }
    showToast(isReassignOnly ? 'Job reassigned.' : 'Job card updated.')
    await refreshJobs()
  }

  // Gives every team member without one an employee number (SNS001 Director, SNS002 the admin pressing it,
  // the rest random). Numbers already given never change.
  async function handleAssignEmployeeNumbers() {
    const { data, error } = await supabase.rpc('assign_employee_numbers')
    if (error) { showToast('Failed to assign employee numbers.', 'error'); return }
    showToast(data > 0 ? `Employee numbers assigned to ${data} ${data === 1 ? 'person' : 'people'}.` : 'Everyone already has an employee number.')
    await refreshUsers()
  }

  // Returns false when something could not be saved, so the profile window can stay open with what was typed: since Update 50 a member
  // fills in a longer form, and a username that is already taken should not cost them everything they entered.
  async function handleUpdateProfile(profileId, updates, bank) {
    const { error } = await supabase.from('profiles').update(updates).eq('id', profileId)
    if (error) {
      const text = String(error.message || '')
      showToast(error.code === '23505' && text.includes('employee_number') ? 'That employee number is already used by someone else.'
        : error.code === '23505' && text.includes('username') ? 'That username is already taken.'
        : /job title/i.test(text) ? text                // update 57: the database's own words about a job title it will not keep ("too short", "only for the Managing Director", ...)
        : 'Failed to update profile.', 'error')
      return false
    }
    // After a save the profile and the bank details are both read again and then shown TOGETHER (one render), so the "update your
    // profile" banner goes (or changes) in one step instead of flashing a half-saved view: the new profile with the old bank details.
    async function readBack() {
      const bankMap = await fetchBank()
      let updated = null
      if (profileId === currentUserRef.current.id) {
        const { data } = await supabase.from('profiles').select('*').eq('id', profileId).single()
        if (data) updated = mapProfile(data)
      }
      if (bankMap) { setBankDetails(bankMap); setBankLoaded(true) }
      if (updated) { currentUserRef.current = updated; setCurrentUser(updated) }
      if (currentUserRef.current.role === 'admin') await refreshUsers()
    }
    if (bank) {
      const empty = Object.values(bank).every((v) => !String(v || '').trim())
      if (!(empty && !bankDetails[profileId])) {
        const { error: bankError } = await supabase.from('staff_bank_details').upsert(bankToDbFields(profileId, bank), { onConflict: 'member_id' })
        if (bankError) {
          showToast(bankError.code === '23514' ? 'The account number does not look right.' : 'Profile saved, but the bank details could not be saved.', 'error')
          await readBack()          // the rest of the profile was saved
          return false
        }
      }
    }
    showToast('Profile updated.')
    await readBack()
    reloadJobTitles()                       // update 57: a title typed after "Other" is now on the list for the next person
    return true
  }

  async function handleDeleteJob(id) {
    const { error } = await supabase.from('jobs').delete().eq('id', id)
    if (error) { showToast('Failed to delete job card.', 'error'); return }
    showToast('Job card deleted.')
    await refreshJobs()
  }

  async function handlePromote(member) {
    const { error } = await supabase.from('profiles').update({ role: 'admin' }).eq('id', member.id)
    if (error) { showToast('Failed to promote. Please try again.', 'error'); return }
    showToast(`${member.fullName} is now an admin.`)
    await refreshUsers()
  }

  async function handleToggleTeamLead(member) {
    const { error } = await supabase.from('profiles').update({ is_team_lead: !member.isTeamLead }).eq('id', member.id)
    if (error) { showToast('Failed to update team lead status.', 'error'); return }
    showToast(member.isTeamLead ? `${member.fullName} is no longer a team lead.` : `${member.fullName} is now a team lead.`)
    await refreshUsers()
  }

  // Only one Director at a time -- clear whoever currently holds it before
  // setting the new one, so this never leaves two people with the flag.
  async function handleSetDirector(member) {
    const { error: clearError } = await supabase.from('profiles').update({ is_director: false }).eq('is_director', true)
    if (clearError) { showToast('Failed to update director. Please try again.', 'error'); return }
    const { error } = await supabase.from('profiles').update({ is_director: true }).eq('id', member.id)
    if (error) { showToast('Failed to update director. Please try again.', 'error'); return }
    showToast(`${member.fullName} is now the Director.`)
    await refreshUsers()
  }

  async function handleUpdateDepartment(member, department) {
    const { error } = await supabase.from('profiles').update({ department }).eq('id', member.id)
    if (error) { showToast('Failed to update department.', 'error'); return }
    showToast(`${member.fullName}'s department updated.`)
    await refreshUsers()
  }

  if (booting) return <LoadingScreen />

  if (authView === 'reset') {
    return (<>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <ResetPasswordView onResetPassword={handleResetPassword} error={authError} />
    </>)
  }

  if (!currentUser) {
    return (<>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      {authView === 'signup' && (
        <SignupView onSignup={handleSignup} onSwitch={() => { setAuthView('login'); setAuthError(''); setAuthNotice('') }} error={authError} />
      )}
      {authView === 'forgot' && (
        <ForgotPasswordView onRequestReset={handleForgotPassword} onSwitch={() => { setAuthView('login'); setAuthError('') }} error={authError} />
      )}
      {authView === 'login' && (
        <LoginView
          onLogin={handleLogin}
          onSwitch={() => { setAuthView('signup'); setAuthError(''); setAuthNotice('') }}
          onForgot={() => { setAuthView('forgot'); setAuthError('') }}
          error={authError}
          notice={authNotice}
        />
      )}
    </>)
  }

  // Update 55: the letters of the signed-in person (the notice and their profile tab) and, for the Director, every letter
  const todayKey = eatDateKey(new Date())
  const myLetters = letterRows.filter((l) => l.memberId === currentUser.id)
  const myUnopened = unopenedLetters(myLetters, currentUser.id).filter((l) => !l.withdrawnAt)
  // Update 56: what the signed-in person reads in Communications (the papers sent to them, and the ones they sent; the Director every paper) with the
  // warning letters among the official letters; and, for the Director's pages about one member, what was sent to that member
  const feed = feedItems({ communications: commRows, recipients: commRecipients, letters: currentUser.isDirector ? letterRows : myLetters, meId: currentUser.id })
  const communications = {
    feed, people: allUsers, loaded: commLoaded, error: commError, me: currentUser,
    actions: { onIssue: handleIssueCommunication, onViewed: handleViewCommunication, onOpenLetter: handleOpenLetter, onWithdraw: handleWithdrawCommunication, onLoadPhoto: handleLoadCommunicationPhoto },
    forMember: (memberId) => feedItems({ communications: commRows, recipients: commRecipients, letters: [], meId: memberId }).filter((i) => i.toMe),
  }
  const extras = {
    communications,
    myLetters, onOpenLetter: handleOpenLetter,
    letters: currentUser.isDirector ? { rows: letterRows, loaded: lettersLoaded, error: lettersError, today: todayKey, onIssue: handleIssueLetter, onWithdraw: handleWithdrawLetter, onResend: handleResendLetterEmail } : null,
    lastBackup, bankDetails, bankKnown: bankLoaded, onBackupRecorded: handleBackupRecorded,
    onRefreshStaff: () => Promise.all([refreshUsers(), refreshBank()]),      // update 51: the Staff tab reads the staff and their bank details again
    header: {
      bank: bankDetails[currentUser.id], bankKnown: bankLoaded, onUploadAvatar: handleUploadAvatar, onRemoveAvatar: handleRemoveAvatar,
      conduct: <ConductTab profile={currentUser} acceptances={conductRows} disagreements={disagreeRows} loaded={conductLoaded} error={conductError} onSign={handleSignConduct} onDisagree={handleDisagreeConduct} />,
      conductBadge: conductLoaded && !conductError && conductState(currentUser, conductRows) === 'unsigned' ? '1' : undefined,
      letters: myLetters.length > 0 ? <MemberLetters letters={myLetters} member={currentUser} today={todayKey} loaded={lettersLoaded} error={currentUser.isDirector ? lettersError : ''} onOpened={handleOpenLetter} /> : undefined,
      lettersBadge: myUnopened.length > 0 ? String(myUnopened.length) : undefined,
      contract: <ContractCard contract={contracts[currentUser.id]} history={contractHistory.filter((h) => h.memberId === currentUser.id)} policyDays={leavePolicy.annual_days} heading />,
      leave: leaveSummary && leaveSummary.eligible === false ? undefined : (
        <LeavePanel userId={currentUser.id} isDirector={currentUser.isDirector}
          requests={leaveRequests.filter((r) => r.memberId === currentUser.id)} adjustments={leaveAdjustments.filter((a) => a.memberId === currentUser.id)}
          policy={leavePolicy} summary={leaveSummary} onPreview={handlePreviewLeave} onApply={handleApplyLeave} onCancel={handleCancelLeave} />
      ),
    },
    leave: {
      requests: leaveRequests, adjustments: leaveAdjustments, overview: leaveOverview, holidays, policy: leavePolicy, summary: leaveSummary,
      onPreview: handlePreviewLeave, onDecide: handleDecideLeave, onCancelRequest: handleCancelLeave, onRecord: handleRecordLeave, onPreviewAbsence: handlePreviewAbsence, onRecordAbsence: handleRecordAbsence, onAdjust: handleAdjustLeave,
      onSavePolicy: handleSaveLeavePolicy, onAddHoliday: handleAddHoliday, onRemoveHoliday: handleRemoveHoliday, onAddKenyanHolidays: handleAddKenyanHolidays,
    },
    contracts: { byMember: contracts, history: contractHistory, onSave: handleSaveContract },
    apHosts: { rows: apHosts, error: apHostsError, onAdd: handleAddApHost, onUpdate: handleUpdateApHost, onDelete: handleDeleteApHost },
    conduct: { rows: conductRows, disagreements: disagreeRows, loaded: conductLoaded, error: conductError },
    receipts: { rows: receipts, messages: receiptMessages, client: supabase, onRefresh: refreshReceipts, onRefreshMessages: refreshReceiptMessages, notify: showToast },
    routers: { rows: retrievedRouters, deviceItems, onAdd: handleAddRouter, onUpdate: handleUpdateRouter, onSetStatus: handleSetRouterStatus, onDelete: handleDeleteRouter,
      onIssue: handleIssueRouter, onUndoReissue: handleUndoReissue, onMarkWorking: handleMarkRouterWorking, onLink: handleLinkRouters, onSetItems: handleSetRouterItems, onRefresh: handleRefreshStock },
  }

  return (<SignaturesProvider client={supabase} userId={currentUser.id}>
    <LetterSigningProvider meId={currentUser.id} isDirector={currentUser.isDirector} acknowledge={handleAcknowledgeLetter} sign={handleSignLetter}>
    {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    {currentUser.role === 'admin'
      ? <AdminDashboard extras={extras} currentUser={currentUser} users={allUsers} jobs={jobs} customers={customers} expenses={expenses} stockItems={stockItems} stockIn={stockIn} stockOut={stockOut} places={places} visits={visits} onAddPlace={handleAddPlace} onRecordVisit={handleRecordVisit} onDeleteVisit={handleDeleteVisit} onSetPlaceActive={handleSetPlaceActive} onAssignEmployeeNumbers={handleAssignEmployeeNumbers} onDataChanged={handleDataChanged} onLogout={handleLogout} onAddJob={handleAddJob} onUpdateJob={handleUpdateJob} onDeleteJob={handleDeleteJob} onAssignJob={handleAssignJob} onPromote={handlePromote} onUpdateDepartment={handleUpdateDepartment} onUpdateProfile={handleUpdateProfile} accessCode={accessCode} onUpdateAccessCode={handleUpdateAccessCode} commissionRate={commissionRate} onUpdateCommissionRate={handleUpdateCommissionRate} onMarkCommissionPaid={handleMarkCommissionPaid} onUpdateCustomer={handleUpdateCustomer} onDeleteCustomer={handleDeleteCustomer} onMarkTransportPaid={handleMarkTransportPaid} onAddExpense={handleAddExpense} onAddService={handleAddService} onAttachReceipt={handleAttachReceipt} onApproveExpense={handleApproveExpense} onRejectExpense={handleRejectExpense} onMarkExpensePaid={handleMarkExpensePaid} onDeleteExpense={handleDeleteExpense} onViewReceipt={getReceiptUrl} onToggleTeamLead={handleToggleTeamLead} onSetDirector={handleSetDirector} onAddStockItem={handleAddStockItem} onUpdateStockItem={handleUpdateStockItem} onDeleteStockItem={handleDeleteStockItem} onAddStockIn={handleAddStockIn} onAddStockInBatch={handleAddStockInBatch} onAddStockOut={handleAddStockOut} />
      : <MemberDashboard extras={extras} currentUser={currentUser} jobs={jobs.filter((j) => j.memberId === currentUser.id)} customers={customers} customerIdsWithJobs={customerIdsWithJobs} expenses={expenses.filter((e) => e.submittedBy === currentUser.id)} memberNames={memberNames} places={places} visits={visits} onAddPlace={handleAddPlace} onRecordVisit={handleRecordVisit} onDeleteVisit={handleDeleteVisit} onLogout={handleLogout} onAddJob={handleAddJob} onUpdateJob={handleUpdateJob} onDeleteJob={handleDeleteJob} onAddCustomer={handleAddCustomer} onUpdateProfile={handleUpdateProfile} onAddExpense={handleAddExpense} onAttachReceipt={handleAttachReceipt} onDeleteExpense={handleDeleteExpense} onViewReceipt={getReceiptUrl} commissionRate={commissionRate} />}
    </LetterSigningProvider>
  </SignaturesProvider>)
}
