import { useMemo, useState } from 'react'
import { Pencil, Plus, Trash2, Wifi, X } from 'lucide-react'
import { ConfirmDialog, EmptyState, ErrorBanner, FormField, SearchInput } from './shared'
import { customerLabel, formatDateTime } from '../lib/helpers'
import {
  AP_HOST_LOCATION_SUGGESTIONS, AP_HOST_NEEDS_UPDATE, applyCustomer, customerPlainName, emptyApHostForm, filterApHosts, formFromApHost, sortApHosts, validateApHost,
} from '../lib/apHosts'

// Customers > AP Hosts (Update 54): the people who host one of our access points. Only admins reach this screen (the database allows nobody else).
//   rows : the hosts      customers : every customer (a host can be one of them)      userMap : who added each host
//   loadError : why the list could not be read (for example update 54 has not been run yet), or ''
//   onAdd(clean) / onUpdate(id, clean) : save, answering { ok, message }      onDelete(host) : remove, answering { ok, message }
export default function ApHosts({ rows = [], customers = [], userMap = {}, loadError = '', onAdd, onUpdate, onDelete }) {
  const [search, setSearch] = useState('')
  const [form, setForm] = useState(null)               // null | 'new' | the host being edited
  const [confirmDelete, setConfirmDelete] = useState(null)
  const customersById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers])
  const sorted = useMemo(() => sortApHosts(rows), [rows])
  const shown = useMemo(() => filterApHosts(sorted, customersById, search), [sorted, customersById, search])
  const needsUpdate = loadError === AP_HOST_NEEDS_UPDATE

  return (
    <div>
      <p className="sns-text-soft" style={{ fontSize: '0.84rem', marginBottom: '0.8rem' }}>
        The people who host one of our access points (APs). Only admins see and change this list. A host can also be one of our customers.
      </p>
      {loadError && <ErrorBanner message={loadError} />}
      {!needsUpdate && (
        <>
          <div className="no-print flex flex-col sm:flex-row gap-2" style={{ marginBottom: '1rem' }}>
            <SearchInput value={search} onChange={setSearch} placeholder="Search by name, contact, location, AP name or serial number…" />
            <button type="button" className="sns-btn-primary" onClick={() => setForm('new')}><Plus size={16} /> Add AP host</button>
          </div>
          {shown.length === 0 ? (
            <EmptyState message={rows.length === 0 ? 'No AP hosts have been added yet.' : 'No AP hosts match.'} />
          ) : (
            <div className="sns-card" style={{ overflow: 'hidden' }}>
              <div className="sns-scroll-x">
                <table className="sns-table" aria-label="AP hosts" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>
                    <th>No.</th><th>Full name</th><th>Contact</th><th>Location</th><th>AP name</th><th>Serial number</th><th>Added</th><th style={{ textAlign: 'right' }}>Actions</th>
                  </tr></thead>
                  <tbody>
                    {shown.map((h, idx) => {
                      const linked = h.customerId != null ? customersById.get(h.customerId) : null
                      return (
                        <tr key={h.id}>
                          <td className="sns-mono sns-text-faint">{idx + 1}</td>
                          <td style={{ fontWeight: 600 }}>
                            {h.fullName}
                            {h.customerId != null && (
                              <span className="sns-badge sns-badge-role" style={{ marginLeft: '0.5rem' }} title={linked ? `Customer: ${customerPlainName(linked)}` : 'One of our customers'}>Customer</span>
                            )}
                          </td>
                          <td className="sns-text-soft">{h.contact}</td>
                          <td className="sns-text-soft">{h.location}</td>
                          <td className="sns-text-soft">{h.apName}</td>
                          <td className="sns-mono">{h.serialNumber}</td>
                          <td className="sns-text-soft" title={h.createdBy && userMap[h.createdBy] ? `Added by ${userMap[h.createdBy].fullName}` : undefined}>{formatDateTime(h.createdAt)}</td>
                          <td>
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => setForm(h)} title="Edit" aria-label={`Edit ${h.fullName}`} className="sns-icon-btn"><Pencil size={15} /></button>
                              <button type="button" onClick={() => setConfirmDelete(h)} title="Delete" aria-label={`Delete ${h.fullName}`} className="sns-icon-btn danger"><Trash2 size={15} /></button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {form && (
        <ApHostForm
          initial={form === 'new' ? null : form}
          hosts={rows}
          customers={customers}
          onClose={() => setForm(null)}
          onSave={async (clean) => {
            const result = form === 'new' ? await onAdd(clean) : await onUpdate(form.id, clean)
            if (result && result.ok) setForm(null)
            return result
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          danger
          title="Remove this AP host?"
          message={`${confirmDelete.fullName} (${confirmDelete.apName}, serial number ${confirmDelete.serialNumber}) will be removed from the list. This cannot be undone.`}
          onCancel={() => setConfirmDelete(null)}
          onConfirm={async () => { const h = confirmDelete; setConfirmDelete(null); await onDelete(h) }}
        />
      )}
    </div>
  )
}

// The add / edit window. The first box chooses one of our customers (or "Not a customer"): choosing one fills in the name, contact and
// location, and everything stays editable. Nothing is saved until every one of the five boxes is filled in.
function ApHostForm({ initial, hosts, customers, onClose, onSave }) {
  const [f, setF] = useState(initial ? formFromApHost(initial) : emptyApHostForm())
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const sortedCustomers = useMemo(() => [...customers].sort((a, b) => customerLabel(a).localeCompare(customerLabel(b))), [customers])
  // The host is linked to a customer that has since been deleted from the system: say so rather than showing an empty choice.
  const linkedGone = Boolean(f.customerId) && !customers.some((c) => String(c.id) === f.customerId)

  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); setFailure('') }
  const pickCustomer = (id) => {
    setF((x) => applyCustomer(x, customers.find((c) => String(c.id) === String(id)) || null))
    setErrors({}); setFailure('')
  }

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const result = validateApHost(f, hosts, initial ? initial.id : null)
    setErrors(result.errors)
    if (!result.ok) return
    setBusy(true); setFailure('')
    let answer
    try { answer = await onSave(result.clean) } catch { answer = { ok: false, message: 'Could not save the host. Please try again.' } }
    setBusy(false)
    if (answer && !answer.ok) setFailure(answer.message || 'Could not save the host. Please try again.')
  }

  return (
    <div className="no-print flex items-center justify-center p-4" style={{ position: 'fixed', inset: 0, background: 'rgba(27,36,48,0.55)', zIndex: 50 }}>
      <div className="sns-card sns-fade-in" role="dialog" aria-label={initial ? 'Edit AP host' : 'Add AP host'} style={{ width: '100%', maxWidth: '30rem', maxHeight: '92vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between sns-border-b sns-bg-card" style={{ padding: '1.1rem 1.4rem', position: 'sticky', top: 0, zIndex: 1, borderRadius: '14px 14px 0 0' }}>
          <h3 className="sns-display flex items-center gap-2" style={{ fontWeight: 700 }}><Wifi size={17} aria-hidden="true" /> {initial ? 'Edit AP host' : 'Add AP host'}</h3>
          <button type="button" onClick={onClose} className="sns-icon-btn" aria-label="Close"><X size={18} /></button>
        </div>
        <form onSubmit={submit} noValidate style={{ padding: '1.4rem' }} className="space-y-4">
          {failure && <ErrorBanner message={failure} />}
          <FormField label="Is the host one of our customers?" htmlFor="aph-customer" hint="Choose the customer to fill in their name, contact and location. You can still change them.">
            <select id="aph-customer" className="sns-input" value={f.customerId} onChange={(e) => pickCustomer(e.target.value)}>
              <option value="">Not a customer</option>
              {linkedGone && <option value={f.customerId}>A customer who is no longer in the system</option>}
              {sortedCustomers.map((c) => <option key={c.id} value={String(c.id)}>{customerLabel(c)}</option>)}
            </select>
          </FormField>
          <FormField label="Full name" htmlFor="aph-name" error={errors.fullName}>
            <input id="aph-name" className="sns-input" autoComplete="off" value={f.fullName} onChange={(e) => set('fullName', e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Contact" htmlFor="aph-contact" error={errors.contact}>
              <input id="aph-contact" className="sns-input" autoComplete="off" inputMode="tel" value={f.contact} onChange={(e) => set('contact', e.target.value)} placeholder="e.g. 0712 345 678" />
            </FormField>
            <FormField label="Location" htmlFor="aph-location" error={errors.location}>
              <input id="aph-location" className="sns-input" autoComplete="off" list="aph-location-list" value={f.location} onChange={(e) => set('location', e.target.value)} placeholder="Where the AP is" />
              <datalist id="aph-location-list">{AP_HOST_LOCATION_SUGGESTIONS.map((l) => <option key={l} value={l} />)}</datalist>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="AP name" htmlFor="aph-ap" error={errors.apName}>
              <input id="aph-ap" className="sns-input" autoComplete="off" value={f.apName} onChange={(e) => set('apName', e.target.value)} />
            </FormField>
            <FormField label="Serial number" htmlFor="aph-serial" error={errors.serialNumber}>
              <input id="aph-serial" className="sns-input sns-mono" autoComplete="off" spellCheck={false} value={f.serialNumber} onChange={(e) => set('serialNumber', e.target.value)} />
            </FormField>
          </div>
          <div className="flex gap-3" style={{ paddingTop: '0.4rem', marginBottom: '1rem' }}>
            <button type="button" onClick={onClose} className="sns-btn-secondary" style={{ flex: 1 }}>Cancel</button>
            <button type="submit" disabled={busy} className="sns-btn-primary" style={{ flex: 1 }}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Add host'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
