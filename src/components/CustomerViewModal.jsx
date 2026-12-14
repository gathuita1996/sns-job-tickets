import { Printer, X } from 'lucide-react'
import { StatusBadge } from './shared'
import { SubscriptionBadge } from './CustomerReceipts'
import { describeSubscription } from '../lib/subscription'
import { formatDate, formatDateTime } from '../lib/helpers'

// One customer's details, to read. Nothing here can be edited, so the same window serves an admin and a member looking at the customers
// they recorded (Update 54). What it shows depends on what it is given:
//   displayStatus : the status of the customer's job (the admin's)          subscription : Active / Inactive (the admin's)
//   commission    : 'paid' | 'unpaid' | 'none' (the member's own commission for this customer)
//   showRecordedBy : false for a member looking at their own customers      onPrint : the admin's Print button (a member has none)
export default function CustomerViewModal({ customer, recordedByName, showRecordedBy = true, displayStatus, subscription, commission, onClose, onPrint }) {
  const row = (label, value) => (
    <div className="flex items-center justify-between" style={{ fontSize: '0.85rem', gap: '1rem' }}>
      <span className="sns-text-faint">{label}</span><span style={{ fontWeight: 600, textAlign: 'right', overflowWrap: 'anywhere' }}>{value}</span>
    </div>
  )
  return (
    <div className="no-print flex items-center justify-center p-4" style={{ position: 'fixed', inset: 0, background: 'rgba(27,36,48,0.55)', zIndex: 50 }}>
      <div className="sns-card sns-fade-in" role="dialog" aria-label={`Customer: ${customer.fullName}`} style={{ width: '100%', maxWidth: '26rem', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between sns-border-b" style={{ padding: '1.1rem 1.4rem' }}>
          <h3 className="sns-display" style={{ fontWeight: 700 }}>{customer.fullName}</h3>
          <button type="button" onClick={onClose} className="sns-icon-btn" title="Close window" aria-label="Close window"><X size={18} /></button>
        </div>
        <div style={{ padding: '1.4rem' }} className="space-y-3">
          {row('Contact', customer.contact)}
          {row('Location', customer.location)}
          {row('Package installed', customer.interestedPackage || '—')}
          {row('Wants service on', customer.desiredDate ? formatDate(customer.desiredDate) : '—')}
          {showRecordedBy && row('Recorded by', recordedByName || '—')}
          {row('Recorded', formatDateTime(customer.createdAt))}
          {displayStatus && (
            <div className="flex items-center justify-between" style={{ fontSize: '0.85rem' }}>
              <span className="sns-text-faint">Status</span><StatusBadge status={displayStatus} />
            </div>
          )}
          {commission && (
            <div className="flex items-center justify-between" style={{ fontSize: '0.85rem' }}>
              <span className="sns-text-faint">Commission</span>
              {commission === 'paid' ? <span className="sns-badge sns-badge-done">Paid</span>
                : commission === 'unpaid' ? <span className="sns-badge" style={{ background: 'var(--stamp-pale)', color: 'var(--stamp-deep)' }}>Unpaid</span>
                : <span className="sns-text-faint" title="No commission applies to this customer">—</span>}
            </div>
          )}
          {subscription && (
            <div className="flex items-center justify-between" style={{ fontSize: '0.85rem', gap: '1rem' }}>
              <span className="sns-text-faint">Subscription</span>
              <span style={{ textAlign: 'right' }}><SubscriptionBadge sub={subscription} /><span className="sns-text-faint" style={{ display: 'block', fontSize: '0.74rem', marginTop: '0.2rem' }}>{describeSubscription(subscription, new Date())}</span></span>
            </div>
          )}
          {customer.notes && (
            <div>
              <p className="sns-text-faint" style={{ fontSize: '0.85rem', marginBottom: '0.25rem' }}>Notes</p>
              <p style={{ fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{customer.notes}</p>
            </div>
          )}
          <div className="flex gap-3" style={{ paddingTop: '0.6rem' }}>
            <button type="button" onClick={onClose} className="sns-btn-secondary" style={{ flex: 1 }}>Close</button>
            {onPrint && <button type="button" onClick={onPrint} className="sns-btn-primary" style={{ flex: 1 }}><Printer size={15} /> Print</button>}
          </div>
        </div>
      </div>
    </div>
  )
}
