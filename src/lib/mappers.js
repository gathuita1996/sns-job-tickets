// Supabase rows are snake_case; the app's components use the same camelCase
// field names as the original artifact (jobId, jobType, requestedBy, ...).
// Keeping that mapping in one place means the rest of the app barely
// changed when the storage layer moved from window.storage to Postgres.
import { eatDateKey } from './eat.js'

export function mapProfile(row) {
  return {
    id: row.id,
    username: row.username,
    employeeNumber: row.employee_number || '',
    fullName: row.full_name,
    contact: row.contact,
    email: row.email || '',
    role: row.role,
    title: row.title || '',
    department: row.department || 'technical',
    isTeamLead: Boolean(row.is_team_lead),
    isDirector: Boolean(row.is_director),
    gender: row.gender || '',
    dateOfBirth: row.date_of_birth || '',
    idNumber: row.id_number || '',
    kraPin: row.kra_pin || '',
    shaNumber: row.sha_number || '',
    avatarUrl: row.avatar_url || '',
    createdAt: row.created_at,
  }
}

export function mapCustomer(row) {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    fullName: `${row.first_name} ${row.last_name}`,
    contact: row.contact,
    location: row.location,
    interestedPackage: row.interested_package || '',
    notes: row.notes || '',
    status: row.status || 'New',
    desiredDate: row.desired_date || '',
    commissionPaidAt: row.commission_paid_at,
    commissionExempt: Boolean(row.commission_exempt),
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  }
}

export function customerToDbFields(data) {
  return {
    first_name: data.firstName,
    last_name: data.lastName,
    contact: data.contact,
    location: data.location,
    interested_package: data.interestedPackage || null,
    notes: data.notes || null,
    desired_date: data.desiredDate || null,
  }
}

export function mapJob(row) {
  return {
    id: row.id,
    jobId: row.job_code,
    jobType: row.job_type,
    jobTypeOther: row.job_type_other || '',
    location: row.location,
    requestedBy: row.requested_by || '',
    requesterContact: row.requester_contact || '',
    visitDate: row.visit_date,
    transportFrom: row.transport_from || '',
    transportTo: row.transport_to || [],
    transportAmount: Number(row.transport_amount) || 0,
    status: row.status,
    priority: row.priority || 'Normal',
    notes: row.notes || '',
    reportedFault: row.reported_fault || '',      // Update 52: what the customer reported, and how it was solved
    resolution: row.resolution || '',
    overdueReason: row.overdue_reason || '',
    memberId: row.member_id,
    assignedBy: row.assigned_by || null,
    raisedBy: row.raised_by || null,
    customerId: row.customer_id || null,
    coTechnicians: row.co_technicians || [],
    transportPaidAt: row.transport_paid_at || null,
    gpsLat: row.gps_lat == null ? null : Number(row.gps_lat),
    gpsLng: row.gps_lng == null ? null : Number(row.gps_lng),
    gpsAccuracy: row.gps_accuracy == null ? null : Number(row.gps_accuracy),
    gpsRecordedAt: row.gps_recorded_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// Text as it is saved: the spaces around it trimmed off, and nothing at all (null) when there is nothing else.
const cleanText = (value) => {
  const s = String(value == null ? '' : value).trim()
  return s === '' ? null : s
}

export function jobToDbFields(data) {
  return {
    job_type: data.jobType,
    job_type_other: data.jobType === 'Other' ? (data.jobTypeOther || null) : null,
    location: data.location,
    requested_by: data.requestedBy?.trim() || null,
    requester_contact: data.requesterContact || null,
    visit_date: data.visitDate,
    transport_from: data.transportFrom,
    transport_to: data.transportTo,
    transport_amount: data.transportAmount,
    status: data.status,
    priority: data.priority || 'Normal',
    // The job's text (Update 52). Like the GPS below, a field is only touched when the caller says something about it:
    //   * "Job details" (notes) is saved when it is given. A job that asks for the reported fault and how it was solved leaves
    //     it out, so details written earlier (an older job, or an admin's guidance) stay exactly as they are;
    //   * the two fault fields are saved when either is given (text, or null to clear). Only the form for a job that asks for them
    //     gives them; every other form (a type that keeps "Job details", the admin's guidance form) leaves them out, so a fault
    //     report that was written is never wiped, whatever the job's type becomes (Update 53).
    ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
    ...(data.reportedFault !== undefined || data.resolution !== undefined ? {
      reported_fault: cleanText(data.reportedFault),
      resolution: cleanText(data.resolution),
    } : {}),
    overdue_reason: data.overdueReason || null,
    customer_id: data.customerId || null,
    co_technicians: data.coTechnicians && data.coTechnicians.length ? data.coTechnicians : null,
    // GPS is only touched when the caller says something about it: null clears it, "not mentioned" leaves
    // whatever is saved alone, so no other kind of update can ever wipe a recorded location.
    ...(data.gps !== undefined ? {
      gps_lat: data.gps ? data.gps.lat : null,
      gps_lng: data.gps ? data.gps.lng : null,
      gps_accuracy: data.gps && data.gps.accuracy != null ? data.gps.accuracy : null,
      gps_recorded_at: data.gps ? data.gps.recordedAt : null,
    } : {}),
  }
}

export function mapExpense(row) {
  return {
    id: row.id,
    description: row.description,
    amount: Number(row.amount) || 0,
    category: row.category,
    entryType: row.entry_type || 'purchase',
    providerName: row.provider_name || '',
    providerContact: row.provider_contact || '',
    purchaseDate: row.purchase_date || null,
    receiptPath: row.receipt_path || null,
    receiptUploadedAt: row.receipt_uploaded_at || null,
    status: row.status,
    adminNotes: row.admin_notes || '',
    submittedBy: row.submitted_by,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    paidAt: row.paid_at || null,
    createdAt: row.created_at,
  }
}

// Only the request-stage fields -- attaching a receipt later goes through
// its own update, not this mapper, since it's a different action on an
// existing row rather than a new insert.
export function expenseToDbFields(data) {
  return {
    description: data.description,
    amount: Number(data.amount),
    category: data.category,
    entry_type: 'purchase',
  }
}

// A Service is known in full at submission time (who did it, when, for how
// much) -- unlike a Purchase, there's no later "attach receipt" step, so
// purchase_date is set right away here, not left for a later action.
export function serviceToDbFields(data) {
  return {
    description: data.description,
    amount: Number(data.amount),
    entry_type: 'service',
    category: 'Service',     // the expenses table requires one; a service has no purchase category of its own
    provider_name: data.providerName,
    provider_contact: data.providerContact,
    purchase_date: data.serviceDate,
  }
}

export function mapStockItem(row) {
  return {
    isDevice: Boolean(row.is_device),
    id: row.id,
    itemCode: row.item_code,
    itemName: row.item_name,
    category: row.category || '',
    unit: row.unit,
    reorderLevel: Number(row.reorder_level) || 0,
    unitCost: Number(row.unit_cost) || 0,
    supplier: row.supplier || '',
    notes: row.notes || '',
    createdAt: row.created_at,
  }
}

export function stockItemToDbFields(data) {
  return {
    is_device: Boolean(data.isDevice),
    item_code: data.itemCode.trim(),
    item_name: data.itemName.trim(),
    category: data.category || null,
    unit: data.unit,
    reorder_level: Number(data.reorderLevel) || 0,
    unit_cost: Number(data.unitCost) || 0,
    supplier: data.supplier.trim() || null,
    notes: data.notes.trim() || null,
  }
}

export function mapStockIn(row) {
  return {
    id: row.id,
    itemId: row.item_id,
    purchaseDate: row.purchase_date,
    quantity: Number(row.quantity) || 0,
    unitCost: Number(row.unit_cost) || 0,
    supplier: row.supplier || '',
    invoiceNo: row.invoice_no || '',
    receivedBy: row.received_by || '',
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  }
}

export function stockInToDbFields(data) {
  return {
    item_id: Number(data.itemId),
    purchase_date: data.purchaseDate,
    quantity: Number(data.quantity),
    unit_cost: Number(data.unitCost),
    supplier: data.supplier.trim() || null,
    invoice_no: data.invoiceNo.trim() || null,
    received_by: data.receivedBy.trim() || null,
  }
}

export function mapStockOut(row) {
  return {
    installType: row.install_type || '',
    customerId: row.customer_id ?? null,
    deviceSerial: row.device_serial || '',
    id: row.id,
    itemId: row.item_id,
    issueDate: row.issue_date,
    quantity: Number(row.quantity) || 0,
    issuedTo: row.issued_to || '',
    purpose: row.purpose || '',
    referenceNo: row.reference_no || '',
    issuedBy: row.issued_by || '',
    recordedBy: row.recorded_by,
    createdAt: row.created_at,
  }
}

export function stockOutToDbFields(data) {
  return {
    install_type: data.installType || null,
    customer_id: data.customerId ? Number(data.customerId) : null,
    device_serial: (data.deviceSerial || '').trim() || null,
    item_id: Number(data.itemId),
    issue_date: data.issueDate,
    quantity: Number(data.quantity),
    issued_to: data.issuedTo.trim() || null,
    purpose: data.purpose.trim() || null,
    reference_no: data.referenceNo.trim() || null,
    issued_by: data.issuedBy.trim() || null,
  }
}

export function mapPlace(row) {
  return { id: row.id, name: row.name, area: row.area || '', category: row.category || 'other', notes: row.notes || '', active: row.active !== false, createdBy: row.created_by, createdAt: row.created_at }
}
export function placeToDbFields(data) {
  return { name: data.name.trim(), area: (data.area || '').trim() || null, category: data.category || 'other', notes: (data.notes || '').trim() || null }
}
export function mapVisit(row) {
  return {
    id: row.id, placeId: row.place_id, visitDate: row.visit_date, purpose: row.purpose, outcome: row.outcome,
    leads: Number(row.leads) || 0, followUpDate: row.follow_up_date || null, notes: row.notes || '', visitedBy: row.visited_by, createdAt: row.created_at,
  }
}
export function visitToDbFields(data) {
  return {
    place_id: Number(data.placeId), visit_date: data.visitDate, purpose: data.purpose, outcome: data.outcome,
    leads: Number(data.leads) || 0, follow_up_date: data.followUpDate || null, notes: (data.notes || '').trim() || null,
  }
}

const trimmed = (s) => (String(s || '').trim() || null)

export function mapBank(row) {
  return { memberId: row.member_id, bankName: row.bank_name || '', branch: row.branch || '', accountNumber: row.account_number || '', accountName: row.account_name || '' }
}
export function bankToDbFields(memberId, f) {
  return { member_id: memberId, bank_name: trimmed(f.bankName), branch: trimmed(f.branch), account_number: trimmed(f.accountNumber), account_name: trimmed(f.accountName) }
}

export function mapRetrievedRouter(row) {
  return {
    id: row.id, retrievedDate: row.retrieved_date, customerId: row.customer_id, customerName: row.customer_name,
    customerContact: row.customer_contact || '', location: row.location || '', routerModel: row.router_model,
    serialNumber: row.serial_number || '', reason: row.reason, reasonNotes: row.reason_notes || '',
    amountOwed: row.amount_owed == null ? '' : Number(row.amount_owed), condition: row.condition,
    accessories: row.accessories || '', status: row.status, statusNote: row.status_note || '',
    statusUpdatedAt: row.status_updated_at, statusUpdatedBy: row.status_updated_by,
    retrievedBy: row.retrieved_by, recordedBy: row.recorded_by, createdAt: row.created_at,
    stockItemId: row.stock_item_id == null ? null : row.stock_item_id, stockInId: row.stock_in_id == null ? null : row.stock_in_id,
    writeoffStockOutId: row.writeoff_stock_out_id == null ? null : row.writeoff_stock_out_id,   // the Stock Out that wrote it off
    reissueStockOutId: row.reissue_stock_out_id == null ? null : row.reissue_stock_out_id,      // the Stock Out that used it again
  }
}
export function retrievedRouterToDbFields(f) {
  return {
    retrieved_date: f.retrievedDate, customer_id: f.customerId || null, customer_name: String(f.customerName || '').trim(),
    customer_contact: trimmed(f.customerContact), location: trimmed(f.location), router_model: String(f.routerModel || '').trim(),
    serial_number: trimmed(f.serialNumber), reason: f.reason, reason_notes: trimmed(f.reasonNotes),
    amount_owed: f.reason === 'failed_to_pay' && f.amountOwed !== '' && f.amountOwed != null ? Number(f.amountOwed) : null,
    condition: f.condition, accessories: trimmed(f.accessories), retrieved_by: f.retrievedBy || null,
    stock_item_id: f.stockItemId || null,    // the router item it is added to in the stock list
  }
}

// What the database function that issues a retrieved router (issue_retrieved_router) needs.
export function issueRouterArgs(routerId, f) {
  return {
    p_router: routerId, p_issue_date: f.issueDate, p_install_type: f.installType, p_customer: f.customerId ? Number(f.customerId) : null,
    p_issued_to: trimmed(f.issuedTo), p_purpose: trimmed(f.purpose), p_reference: trimmed(f.referenceNo), p_issued_by: trimmed(f.issuedBy),
  }
}

export function mapLeaveRequest(row) {
  return {
    id: row.id, memberId: row.member_id, startDate: row.start_date, endDate: row.end_date, days: row.days, leaveYear: row.leave_year,
    reason: row.reason || '', status: row.status, requestedAt: row.requested_at, decidedBy: row.decided_by, decidedAt: row.decided_at,
    decisionNote: row.decision_note || '', cancelledBy: row.cancelled_by, cancelledAt: row.cancelled_at,
    noNotice: Boolean(row.no_notice),      // Update 54: an absence the Director charged against the leave days (the person did not tell the office)
  }
}
export function mapLeaveAdjustment(row) {
  return { id: row.id, memberId: row.member_id, leaveYear: row.leave_year, days: row.days, note: row.note || '', createdBy: row.created_by, createdAt: row.created_at }
}
export function mapHoliday(row) { return { id: row.id, day: row.day, name: row.name } }

// A host of one of our access points (Update 54). customerId is set when the host is also one of our customers; the name, contact and
// location are then the host's own copy, written when the host was added (changing the customer later does not change them).
export function mapApHost(row) {
  return {
    id: row.id, fullName: row.full_name, contact: row.contact, location: row.location, apName: row.ap_name, serialNumber: row.serial_number,
    customerId: row.customer_id == null ? null : row.customer_id, createdBy: row.created_by || null, createdAt: row.created_at,
  }
}
export function apHostToDbFields(data) {
  return {
    full_name: String(data.fullName || '').trim(), contact: String(data.contact || '').trim(), location: String(data.location || '').trim(),
    ap_name: String(data.apName || '').trim(), serial_number: String(data.serialNumber || '').trim(),
    customer_id: data.customerId ? Number(data.customerId) : null,
  }
}

// A signed Code of Conduct (Update 54). It is written once and never changed: there is no "to db" mapper beyond the four things the
// person types. The department and the moment of signing are put there by the database, from the person's own profile and the clock.
export function mapConductAcceptance(row) {
  return {
    id: row.id, userId: row.user_id, codeVersion: row.code_version, fullName: row.full_name, idNumber: row.id_number, phone: row.phone,
    department: row.department, acceptedAt: row.accepted_at,
  }
}
export function conductAcceptanceToDbFields(userId, codeVersion, f) {
  return { user_id: userId, code_version: codeVersion, full_name: String(f.fullName || '').trim(), id_number: String(f.idNumber || '').trim(), phone: String(f.phone || '').trim() }
}

// A recorded "Disagree" (Update 55). Like a signed copy it is written once and never changed. The reason is optional; the department and the
// moment are put there by the database.
export function mapConductDisagreement(row) {
  return { id: row.id, userId: row.user_id, codeVersion: row.code_version, reason: row.reason || '', department: row.department, disagreedAt: row.disagreed_at }
}
export function conductDisagreementToDbFields(userId, codeVersion, reason) {
  const clean = String(reason == null ? '' : reason).replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')
  return { user_id: userId, code_version: codeVersion, reason: clean === '' ? null : clean }
}

// A warning letter (Update 55). Written once by the Director and never changed; the only things that move afterwards are when the member
// opened it, whether it was withdrawn, and what happened to the email. The words are in `content`; the reference number, the date, the name
// and the department are put there by the database.
export function mapWarningLetter(row) {
  return {
    id: row.id, memberId: row.member_id || null, refYear: row.ref_year, refNo: row.ref_no,
    level: Number(row.level), nature: row.nature, months: Number(row.months), letterDate: row.letter_date, validUntil: row.valid_until || '',
    memberName: row.member_name || '', memberDepartment: row.member_department || '', memberNumber: row.member_number || '',
    content: row.content && typeof row.content === 'object' ? row.content : {},
    issuedBy: row.issued_by || null, issuedAt: row.issued_at, viewedAt: row.viewed_at || null,
    withdrawnAt: row.withdrawn_at || null, withdrawnBy: row.withdrawn_by || null, withdrawReason: row.withdraw_reason || '',
    emailedAt: row.emailed_at || null, emailTo: row.email_to || '', emailError: row.email_error || '', emailAttempts: Number(row.email_attempts) || 0,
    // Update 59: the two signatures (the strokes the person drew: src/lib/signature.js) and the two dates
    directorSignature: isSignatureObject(row.director_signature) ? row.director_signature : null, directorSignedAt: row.director_signed_at || null, directorSignedBy: row.director_signed_by || null,
    receivedOn: row.received_on || null,
    memberSignature: isSignatureObject(row.member_signature) ? row.member_signature : null, acknowledgedOn: row.acknowledged_on || null, acknowledgedAt: row.acknowledged_at || null,
  }
}
const isSignatureObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
// a signature a person keeps for later letters (Update 59). The name may be empty (the person gave none); then the day it was saved names it.
export function mapSavedSignature(row) {
  return { id: row.id, label: typeof row.label === 'string' ? row.label : '', signature: isSignatureObject(row.signature) ? row.signature : null, createdAt: row.created_at || null }
}
// what the Director's form sends: only the choices, the words and his signature (the database writes the rest, and who signed and when)
export function warningLetterToDbFields(memberId, { level, nature, months, content, signature }) {
  return { member_id: memberId, level, nature, months, content, director_signature: signature || null }
}

// A paper sent through Communications (Update 56), and the row that says a person it was sent to has opened it.
export function mapCommunication(row) {
  return {
    id: row.id, kind: row.kind, title: row.title || '', body: row.body || '', audience: row.audience, department: row.department || '', addressee: row.addressee || '',
    refYear: row.ref_year == null ? null : Number(row.ref_year), refNo: row.ref_no == null ? null : Number(row.ref_no), letterDate: row.letter_date,
    signName: row.sign_name || '', signTitle: row.sign_title || '',
    issuedBy: row.issued_by || null, issuedByName: row.issued_by_name || '', issuedAt: row.issued_at, recipientCount: Number(row.recipient_count) || 0,
    withdrawnAt: row.withdrawn_at || null, withdrawnBy: row.withdrawn_by || null, withdrawReason: row.withdraw_reason || '',
    hasPhoto: row.has_photo === true,      // Update 57: the news has a photo (the picture itself is read only when the news is opened)
  }
}
export function mapCommunicationRecipient(row) {
  return { communicationId: row.communication_id, memberId: row.member_id, memberName: row.member_name || '', viewedAt: row.viewed_at || null }
}

export function mapDeviceItem(row) { return { id: row.id, name: row.item_name } }

export function mapContract(row) {
  return { id: row.id, memberId: row.member_id, contractType: row.contract_type, startDate: row.start_date, termMonths: row.term_months, renewsOnCompletion: Boolean(row.renews_on_completion), notes: row.notes || '', updatedBy: row.updated_by, updatedAt: row.updated_at }
}
export function contractToDbFields(memberId, f) {
  return { member_id: memberId, contract_type: f.contractType, start_date: f.startDate, term_months: Number(f.termMonths), renews_on_completion: Boolean(f.renewsOnCompletion), notes: String(f.notes || '').trim() || null }
}
export function mapContractChange(row) {
  return { id: row.id, memberId: row.member_id, changedAt: row.changed_at, changedBy: row.changed_by, action: row.action, previousType: row.previous_type, contractType: row.contract_type, startDate: row.start_date, termMonths: row.term_months, renewsOnCompletion: Boolean(row.renews_on_completion), notes: row.notes || '' }
}

// A receipt that was sent to a customer. Receipts are never edited afterwards, so there is no "to db" mapper:
// the row is built in one place, when the receipt is made (receipts.js).
export function mapReceipt(row) {
  return {
    id: row.id,
    customerId: row.customer_id == null ? null : row.customer_id,
    customerName: row.customer_name || '',
    customerContact: row.customer_contact || '',
    receiptNo: row.receipt_no,
    mpesaCode: row.mpesa_code,
    amount: Number(row.amount) || 0,
    paidAt: row.paid_at,
    validUntil: row.valid_until,
    // the Kenya date the subscription runs through ("2026-12-21"); a row that has none yet gets it from the end moment
    expiresOn: row.expires_on ? String(row.expires_on).slice(0, 10) : (row.valid_until ? eatDateKey(new Date(new Date(row.valid_until).getTime() - 1)) : null),
    daysCovered: Number(row.days_covered) || 30,
    // Update 57: the admin said the customer's subscription had expired when they paid, so the receipt told them to restart their router
    accountExpired: row.account_expired === true,
    payerName: row.payer_name || '',
    accountRef: row.account_ref || '',
    mpesaMessage: row.mpesa_message || '',
    filePath: row.file_path || null,
    sentVia: row.sent_via || 'whatsapp',
    sentBy: row.sent_by || null,
    sentAt: row.sent_at,
  }
}

// One message the server handed to WhatsApp for a receipt (a row of the log kept in receipt_messages).
export function mapReceiptMessage(row) {
  return {
    id: row.id,
    receiptId: row.receipt_id,
    channel: row.channel || 'whatsapp',
    recipient: row.recipient || '',
    template: row.template || null,
    waMessageId: row.wa_message_id || null,
    status: row.status || 'queued',
    errorCode: row.error_code == null ? null : Number(row.error_code),
    errorText: row.error_text || '',
    createdBy: row.created_by || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sentAt: row.sent_at || null,
    deliveredAt: row.delivered_at || null,
    readAt: row.read_at || null,
    failedAt: row.failed_at || null,
  }
}
