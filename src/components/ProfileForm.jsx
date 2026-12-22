import { useRef, useState } from 'react'
import { Camera, Lock, Trash2, X } from 'lucide-react'
import { FormField } from './shared'
import Avatar from './Avatar'
import JobTitleField, { useJobTitles } from './JobTitleField'
import { ACCOUNT_NUMBER_FORMAT, BANKS } from '../lib/helpers'
import { validateAvatarFile } from '../lib/image'
import { missingInForm } from '../lib/profileComplete'
import { RESERVED_JOB_TITLES, tidyTitle, titleProblem } from '../lib/jobTitles'

const NUMBER_FORMAT = /^SNS\d{3,}$/i
// Update 57: the title only the Director may hold ("Managing Director") is offered to the Director (and to employee number SNS001) and to nobody else
const mayHoldReserved = (profile) => Boolean(profile) && (profile.isDirector === true || String(profile.employeeNumber || '').trim().toUpperCase() === 'SNS001')

// problem : the words to show when a picture is still needed (Update 50)
function AvatarPicker({ profile, canUpload, onUpload, onRemove, problem }) {
  const input = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function pick(e) {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!file) return
    const problem = validateAvatarFile(file)
    if (problem) { setError(problem); return }
    setError(''); setBusy(true)
    try { await onUpload(file) } finally { setBusy(false) }
  }
  async function remove() { setBusy(true); try { await onRemove(profile.id) } finally { setBusy(false) } }
  return (
    <div className="flex items-center gap-4">
      <Avatar name={profile.fullName} url={profile.avatarUrl} size={76} />
      <div>
        <p style={{ fontWeight: 600, fontSize: '0.88rem' }}>Profile picture</p>
        <p className="sns-text-faint" style={{ fontSize: '0.78rem', marginBottom: '0.5rem' }}>A clear photo of your face. JPG, PNG or WebP.</p>
        <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
          {canUpload && onUpload && (
            <>
              <button type="button" className="sns-btn-secondary" style={{ fontSize: '0.8rem' }} disabled={busy} onClick={() => input.current && input.current.click()}>
                <Camera size={14} /> {busy ? 'Working…' : profile.avatarUrl ? 'Change picture' : 'Add picture'}
              </button>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} style={{ display: 'none' }} aria-label="Choose a profile picture" />
            </>
          )}
          {profile.avatarUrl && onRemove && <button type="button" className="sns-btn-secondary" style={{ fontSize: '0.8rem' }} disabled={busy} onClick={remove}><Trash2 size={14} /> Remove</button>}
        </div>
        {error && <p role="alert" style={{ color: 'var(--overdue)', fontSize: '0.78rem', marginTop: '0.4rem' }}>{error}</p>}
        {!error && problem && <p data-field-error="true" style={{ color: 'var(--danger)', fontSize: '0.72rem', marginTop: '0.4rem' }}>{problem}</p>}
      </div>
    </div>
  )
}

// What the form starts with: the profile and the bank details as they are now.
function startingForm(profile, bank) {
  return {
    fullName: profile.fullName, username: profile.username, contact: profile.contact, title: profile.title || '',
    gender: profile.gender || '', dateOfBirth: profile.dateOfBirth || '',
    idNumber: profile.idNumber || '', kraPin: profile.kraPin || '', shaNumber: profile.shaNumber || '',
    employeeNumber: profile.employeeNumber || '',
    bankName: (bank && bank.bankName) || '', branch: (bank && bank.branch) || '', accountNumber: (bank && bank.accountNumber) || '', accountName: (bank && bank.accountName) || '',
  }
}

function ProfileFields({ profile, bank, contract, canEditNumber, isSelf, onClose, onSave, onUploadAvatar, onRemoveAvatar }) {
  // Update 50: a member filling in their OWN profile must fill in every field (they may leave out the SHA number; the employee number is
  // given by the admin). An admin, and an admin editing someone else's profile, are not held to it.
  // Update 57: the job title is required of everybody who fills in their OWN profile (an admin too), and is only checked, not required, when an
  // admin edits somebody else's. It is chosen from the shared list; "Other" adds a new title to the list.
  const requireAll = Boolean(isSelf) && profile.role !== 'admin'
  const { titles } = useJobTitles()
  const extraTitles = mayHoldReserved(profile) ? RESERVED_JOB_TITLES : undefined
  const formRef = useRef(null)
  const [form, setForm] = useState(() => startingForm(profile, bank))
  // What is empty when the window opens is marked straight away, so the member can see what is left to do.
  const [errors, setErrors] = useState(() => (requireAll ? missingInForm(startingForm(profile, bank), profile.avatarUrl) : {}))
  const [submitting, setSubmitting] = useState(false)
  const [tried, setTried] = useState(false)       // Save was pressed and something was still wrong

  function update(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  function validate() {
    const e = {}
    if (!form.fullName.trim()) e.fullName = 'Required'
    if (!form.username.trim()) e.username = 'Required'
    else if (!/^[a-zA-Z0-9_.]{3,20}$/.test(form.username.trim())) e.username = '3–20 characters: letters, numbers, underscore, dot.'
    if (!form.contact.trim()) e.contact = 'Required'
    if (isSelf || tidyTitle(form.title) !== '') { const problem = titleProblem(form.title, titles, extraTitles); if (problem) e.title = problem }
    if (canEditNumber && form.employeeNumber.trim() && !NUMBER_FORMAT.test(form.employeeNumber.trim())) e.employeeNumber = 'Use the format SNS001'
    const acct = form.accountNumber.trim(), bankName = form.bankName.trim()
    if (acct && !ACCOUNT_NUMBER_FORMAT.test(acct)) e.accountNumber = 'Use 4–30 letters, numbers, spaces or dashes.'
    if (acct && !bankName) e.bankName = 'Add the bank name'
    if (bankName && !acct) e.accountNumber = 'Add the account number'
    if (requireAll) {
      const empty = missingInForm(form, profile.avatarUrl)
      for (const key of Object.keys(empty)) if (!e[key]) e[key] = empty[key]
    }
    setErrors(e)
    return Object.keys(e).length === 0
  }

  // The picture is saved the moment it is chosen (not with the form), so its note goes as soon as there is a picture.
  const pictureProblem = profile.avatarUrl ? undefined : errors.avatarUrl
  const hasProblems = Object.keys(errors).some((k) => errors[k] && !(k === 'avatarUrl' && profile.avatarUrl))

  async function handleSubmit(ev) {
    ev.preventDefault()
    if (!validate()) {
      setTried(true)
      // The form is long: take the member to the first thing that needs filling in.
      setTimeout(() => {
        const first = formRef.current && formRef.current.querySelector('[data-field-error]')
        if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 0)
      return
    }
    setSubmitting(true)
    await onSave({
      full_name: form.fullName.trim(), username: form.username.trim(), contact: form.contact.trim(), title: tidyTitle(form.title) || null,
      gender: form.gender || null, date_of_birth: form.dateOfBirth || null,
      id_number: form.idNumber.trim() || null, kra_pin: form.kraPin.trim() || null, sha_number: form.shaNumber.trim() || null,
      // only an admin editing someone else sends this, so nobody's own save ever touches their number
      ...(canEditNumber ? { employee_number: form.employeeNumber.trim().toUpperCase() || null } : {}),
    }, { bankName: form.bankName, branch: form.branch, accountNumber: form.accountNumber, accountName: form.accountName })
    setSubmitting(false)
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} style={{ padding: '1.4rem' }} className="space-y-4">
      {requireAll && <p className="sns-text-soft" style={{ fontSize: '0.82rem' }}>All fields are required, except SHA number. Your employee number is given to you by the admin.</p>}
      <AvatarPicker profile={profile} canUpload={isSelf} onUpload={onUploadAvatar} onRemove={onRemoveAvatar} problem={pictureProblem} />
      <FormField label="Full name" error={errors.fullName}>
        <input className="sns-input" value={form.fullName} onChange={(e) => update('fullName', e.target.value)} />
      </FormField>
      <FormField label="Username" error={errors.username} hint="Shown on job cards as who filed them.">
        <input className="sns-input" value={form.username} onChange={(e) => update('username', e.target.value)} />
      </FormField>
      <FormField label="Contact number" error={errors.contact}>
        <input className="sns-input" value={form.contact} onChange={(e) => update('contact', e.target.value)} />
      </FormField>
      <JobTitleField id="profile-job-title" value={form.title} onChange={(t) => update('title', t)} error={errors.title} extra={extraTitles}
        hint={isSelf ? 'Choose from the list. If yours is not there, choose Other and type it: it is then offered to the next person who signs up.' : 'Choose from the list, or choose Other and type a new title.'} />
      {canEditNumber ? (
        <FormField label="Employee number" error={errors.employeeNumber} hint="Unique for each person, in the form SNS001. Use the Staff tab to give numbers to everyone at once.">
          <input className="sns-input sns-mono" value={form.employeeNumber} onChange={(e) => update('employeeNumber', e.target.value)} placeholder="e.g. SNS005" />
        </FormField>
      ) : (
        <FormField label="Employee number" hint="Given by the admin. It cannot be changed here.">
          <div className="flex items-center gap-2">
            <input className="sns-input sns-mono" value={profile.employeeNumber || 'Not assigned yet'} readOnly aria-readonly="true" style={{ flex: 1, opacity: 0.85 }} />
            <Lock size={16} className="sns-text-faint" aria-hidden="true" />
          </div>
        </FormField>
      )}

      {isSelf && contract ? <div className="sns-border-t sns-border-b" style={{ padding: '1rem 0' }}>{contract}</div> : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label="Gender" error={errors.gender}>
          <select className="sns-input" value={form.gender} onChange={(e) => update('gender', e.target.value)}>
            {requireAll ? <option value="" disabled>Select</option> : <option value="">Not specified</option>}
            <option value="Male">Male</option><option value="Female">Female</option>
          </select>
        </FormField>
        <FormField label="Date of birth" error={errors.dateOfBirth}>
          <input type="date" className="sns-input" value={form.dateOfBirth} onChange={(e) => update('dateOfBirth', e.target.value)} />
        </FormField>
      </div>
      <FormField label="National ID number" error={errors.idNumber}><input className="sns-input" value={form.idNumber} onChange={(e) => update('idNumber', e.target.value)} placeholder="e.g. 12345678" /></FormField>
      <FormField label="KRA PIN" error={errors.kraPin}><input className="sns-input" value={form.kraPin} onChange={(e) => update('kraPin', e.target.value)} placeholder="e.g. A012345678Z" /></FormField>
      <FormField label={requireAll ? 'SHA number (optional)' : 'SHA number'} error={errors.shaNumber}><input className="sns-input" value={form.shaNumber} onChange={(e) => update('shaNumber', e.target.value)} /></FormField>

      <div className="sns-border-t" style={{ paddingTop: '1rem' }}>
        <h4 className="sns-display" style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: '0.2rem' }}>Bank details</h4>
        <p className="sns-text-faint" style={{ fontSize: '0.78rem', marginBottom: '0.8rem' }}>For salary and payments. Only you and the admins can see these.</p>
        <div className="space-y-4">
          <FormField label="Bank name" error={errors.bankName}>
            <input className="sns-input" list="sns-bank-list" value={form.bankName} onChange={(e) => update('bankName', e.target.value)} placeholder="e.g. Equity Bank" />
            <datalist id="sns-bank-list">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
          </FormField>
          <FormField label="Account number" error={errors.accountNumber}>
            <input className="sns-input sns-mono" inputMode="text" value={form.accountNumber} onChange={(e) => update('accountNumber', e.target.value)} placeholder="e.g. 0123456789012" />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label={requireAll ? 'Account name' : 'Account name (optional)'} error={errors.accountName}><input className="sns-input" value={form.accountName} onChange={(e) => update('accountName', e.target.value)} placeholder="Name on the account" /></FormField>
            <FormField label={requireAll ? 'Branch' : 'Branch (optional)'} error={errors.branch}><input className="sns-input" value={form.branch} onChange={(e) => update('branch', e.target.value)} placeholder="e.g. Ukunda" /></FormField>
          </div>
        </div>
      </div>

      {requireAll && tried && hasProblems && <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.82rem', fontWeight: 600 }}>Some fields need attention. Fill in or correct the ones marked, then save.</p>}
      <div className="flex gap-3" style={{ paddingTop: '0.4rem', marginBottom: '2rem' }}>
        <button type="button" onClick={onClose} className="sns-btn-secondary" style={{ flex: 1 }}>Cancel</button>
        <button type="submit" disabled={submitting} className="sns-btn-primary" style={{ flex: 1 }}>{submitting ? 'Saving…' : 'Save changes'}</button>
      </div>
    </form>
  )
}

// "My profile": picture, details, bank details, and (for yourself) Leave. An admin also gets Settings.
// layer is the window's z-index: the header opens it at 55 so it sits above a job form that is open behind it (Update 50).
export default function ProfileFormModal({ profile, isSelf, canEditNumber, settings, leave, leaveBadge, conduct, conductBadge, letters, lettersBadge, data, contract, initialTab, bank, layer = 50, onClose, onSave, onUploadAvatar, onRemoveAvatar }) {
  const tabs = [{ key: 'profile', label: isSelf ? 'My profile' : 'Profile' }]
  if (leave) tabs.push({ key: 'leave', label: 'Leave', badge: leaveBadge })
  if (conduct) tabs.push({ key: 'conduct', label: 'Code of Conduct', badge: conductBadge, badgeClass: 'sns-badge-progress' })        // Update 54
  if (letters) tabs.push({ key: 'letters', label: 'Warning letters', badge: lettersBadge, badgeClass: 'sns-badge-overdue' })        // Update 55: only for a person who has been given one
  if (data) tabs.push({ key: 'data', label: 'Data & Backup' })
  if (settings) tabs.push({ key: 'settings', label: 'Settings' })
  const [tab, setTab] = useState(tabs.some((t) => t.key === initialTab) ? initialTab : 'profile')
  const title = settings ? 'Profile & settings' : isSelf ? 'My profile' : `Edit ${profile.fullName}`
  return (
    <div className="no-print flex items-center justify-center p-4" style={{ position: 'fixed', inset: 0, background: 'rgba(27,36,48,0.55)', zIndex: layer }}>
      <div className="sns-card sns-fade-in" role="dialog" aria-label={title} style={{ width: '100%', maxWidth: tab === 'data' ? '62rem' : tabs.length > 1 ? '40rem' : '30rem', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '1.1rem 1.4rem', position: 'sticky', top: 0, zIndex: 1, borderRadius: '14px 14px 0 0' }}>
          <h3 className="sns-display" style={{ fontWeight: 700 }}>{title}</h3>
          <button onClick={onClose} className="sns-icon-btn" title="Close" aria-label="Close"><X size={18} /></button>
        </div>
        {tabs.length > 1 && (
          <div className="flex gap-1 sns-border-b sns-tabbar" style={{ padding: '0 1.4rem' }} role="tablist">
            {tabs.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`sns-tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>
                {t.label}{t.badge ? <span className={`sns-badge ${t.badgeClass || 'sns-badge-overdue'}`} style={{ marginLeft: '0.4rem' }}>{t.badge}</span> : null}
              </button>
            ))}
          </div>
        )}
        {tab === 'settings' && settings ? <div style={{ padding: '1.4rem' }}>{settings}</div>
          : tab === 'leave' && leave ? <div style={{ padding: '1.4rem' }}>{leave}</div>
          : tab === 'conduct' && conduct ? <div style={{ padding: '1.4rem' }}>{conduct}</div>
          : tab === 'letters' && letters ? <div style={{ padding: '1.4rem' }}>{letters}</div>
          : tab === 'data' && data ? <div style={{ padding: '1.4rem' }}>{data}</div>
          : <ProfileFields profile={profile} bank={bank} contract={contract} canEditNumber={canEditNumber} isSelf={isSelf} onClose={onClose} onSave={onSave} onUploadAvatar={onUploadAvatar} onRemoveAvatar={onRemoveAvatar} />}
      </div>
    </div>
  )
}
