/**
 * Formats integer minor units as INR currency (`₹12,500.00`).
 */
export function formatMoneyFromPaise(paise: number): string {
  const rupees = Number(paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Formats a `YYYY-MM-DD` date string in the workspace display timezone.
 */
export function formatDateForMessage(ymd: string | null | undefined): string {
  if (!ymd) return '—';
  const clean = ymd.slice(0, 10);
  const parsed = new Date(`${clean}T00:00:00+05:30`);
  if (Number.isNaN(parsed.getTime())) return clean;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

/**
 * Normalizes a local or international phone number into digits suitable
 * for `https://wa.me/<digits>`. Returns `null` when no usable number exists.
 */
export function normalizeWhatsAppDigits(
  rawPhone: string | null | undefined,
): string | null {
  if (!rawPhone) return null;
  const trimmed = rawPhone.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) {
    return digits.length >= 8 && digits.length <= 15 ? digits : null;
  }

  // Standard 10-digit mobile number (defaults to country code 91 when unprefixed)
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  // Leading 0 + 10-digit mobile
  if (
    digits.length === 11 &&
    digits.startsWith('0') &&
    /^0[6-9]\d{9}$/.test(digits)
  ) {
    return `91${digits.slice(1)}`;
  }
  // Already prefixed with country code or international digits
  if (digits.length >= 10 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function buildWhatsAppUrl(
  rawPhone: string | null | undefined,
  message: string,
): string | null {
  const digits = normalizeWhatsAppDigits(rawPhone);
  if (!digits) return null;
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${digits}?text=${encoded}`;
}

export interface RenderedMessage {
  subject: string;
  text: string;
}

export function renderRentDueMessage(input: {
  orgName: string;
  tenantName: string;
  chargeNumber: string;
  dueDate: string;
  balancePaise: number;
  leaseNumber?: string | null;
  isOverdue: boolean;
  overdueDays?: number;
}): RenderedMessage {
  const amount = formatMoneyFromPaise(input.balancePaise);
  const due = formatDateForMessage(input.dueDate);
  const leaseSuffix = input.leaseNumber ? ` (Lease ${input.leaseNumber})` : '';

  if (input.isOverdue) {
    const overdueText =
      input.overdueDays && input.overdueDays > 0
        ? ` (${input.overdueDays} day${input.overdueDays === 1 ? '' : 's'} overdue)`
        : '';
    const subject = `Overdue Rent Reminder: ${amount} due for ${input.chargeNumber}`;
    const text = [
      `Hi ${input.tenantName},`,
      '',
      `This is a gentle reminder from ${input.orgName} that rent bill ${input.chargeNumber}${leaseSuffix} for ${amount} was due on ${due}${overdueText}.`,
      '',
      'Please arrange payment at your earliest convenience and share the reference once completed.',
      '',
      `— ${input.orgName}`,
    ].join('\n');
    return { subject, text };
  }

  const subject = `Rent Due Reminder: ${amount} due on ${due} (${input.chargeNumber})`;
  const text = [
    `Hi ${input.tenantName},`,
    '',
    `Your rent bill ${input.chargeNumber}${leaseSuffix} from ${input.orgName} for ${amount} is due on ${due}.`,
    '',
    'Thank you for your timely payment.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderRentReceiptMessage(input: {
  orgName: string;
  tenantName: string;
  receiptNumber: string;
  paymentDate: string;
  amountPaise: number;
  paymentMethod: string;
  referenceNumber?: string | null;
}): RenderedMessage {
  const amount = formatMoneyFromPaise(input.amountPaise);
  const paidOn = formatDateForMessage(input.paymentDate);
  const refLine = input.referenceNumber
    ? `Reference: ${input.referenceNumber}`
    : null;

  const subject = `Rent Payment Receipt ${input.receiptNumber} — ${amount}`;
  const text = [
    `Hi ${input.tenantName},`,
    '',
    `Thank you! ${input.orgName} has received your payment of ${amount} on ${paidOn}.`,
    `Receipt #: ${input.receiptNumber}`,
    `Method: ${input.paymentMethod}`,
    ...(refLine ? [refLine] : []),
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderLeaseExpiryMessage(input: {
  orgName: string;
  tenantName: string;
  leaseNumber: string;
  endDate: string;
  spaceSummary?: string | null;
}): RenderedMessage {
  const end = formatDateForMessage(input.endDate);
  const unitText = input.spaceSummary ? ` for ${input.spaceSummary}` : '';
  const subject = `Lease Expiry Notice: ${input.leaseNumber} ends on ${end}`;
  const text = [
    `Hi ${input.tenantName},`,
    '',
    `Your lease ${input.leaseNumber}${unitText} with ${input.orgName} is scheduled to end on ${end}.`,
    '',
    'Please let us know if you would like to renew or discuss move-out arrangements.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderLodgeConfirmationMessage(input: {
  orgName: string;
  guestName: string;
  reservationNumber: string;
  roomLabel: string;
  checkInDate: string;
  checkOutDate: string;
  nightlyRatePaise: number;
  status: string;
}): RenderedMessage {
  const checkIn = formatDateForMessage(input.checkInDate);
  const checkOut = formatDateForMessage(input.checkOutDate);
  const rate = formatMoneyFromPaise(input.nightlyRatePaise);
  const subject = `Booking Confirmation ${input.reservationNumber} — ${input.orgName}`;
  const text = [
    `Hi ${input.guestName},`,
    '',
    `Your stay at ${input.orgName} (${input.status.replaceAll('_', ' ')}) is recorded with the following details:`,
    `Booking #: ${input.reservationNumber}`,
    `Room: ${input.roomLabel}`,
    `Check-in: ${checkIn} · Check-out: ${checkOut}`,
    `Tariff: ${rate} / night`,
    '',
    'We look forward to hosting you.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderDormFeeReminderMessage(input: {
  orgName: string;
  residentName: string;
  chargeNumber: string;
  dueDate: string;
  balancePaise: number;
  bedLabel?: string | null;
}): RenderedMessage {
  const amount = formatMoneyFromPaise(input.balancePaise);
  const due = formatDateForMessage(input.dueDate);
  const bedText = input.bedLabel ? ` (Bed ${input.bedLabel})` : '';
  const subject = `Dormitory Fee Reminder: ${amount} due ${due} (${input.chargeNumber})`;
  const text = [
    `Hi ${input.residentName},`,
    '',
    `Your dormitory fee ${input.chargeNumber}${bedText} at ${input.orgName} for ${amount} is due on ${due}.`,
    '',
    'Please settle the balance at the office or via UPI.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderLodgeCheckoutReminderMessage(input: {
  orgName: string;
  guestName: string;
  reservationNumber: string;
  roomLabel: string;
  checkOutDate: string;
  isOverdue: boolean;
  overdueDays?: number;
}): RenderedMessage {
  const checkout = formatDateForMessage(input.checkOutDate);
  if (input.isOverdue) {
    const overdueDays =
      input.overdueDays && input.overdueDays > 0 ? input.overdueDays : 1;
    const subject = `Overdue Check-out: ${input.reservationNumber} — ${input.orgName}`;
    const text = [
      `Hi ${input.guestName},`,
      '',
      `Your stay at ${input.orgName} (${input.reservationNumber}, room ${input.roomLabel}) was scheduled to check out on ${checkout} and is now ${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue.`,
      '',
      'Please check out or contact us to extend your stay.',
      '',
      `— ${input.orgName}`,
    ].join('\n');
    return { subject, text };
  }
  const subject = `Check-out Reminder: ${input.reservationNumber} — ${input.orgName}`;
  const text = [
    `Hi ${input.guestName},`,
    '',
    `This is a reminder that your stay at ${input.orgName} (${input.reservationNumber}, room ${input.roomLabel}) is scheduled to check out on ${checkout}.`,
    '',
    'Please check out on time or contact us to extend your stay.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderDormStayEndReminderMessage(input: {
  orgName: string;
  residentName: string;
  allocationNumber: string;
  bedLabel?: string | null;
  endDate: string;
  isOverdue: boolean;
  overdueDays?: number;
}): RenderedMessage {
  const end = formatDateForMessage(input.endDate);
  const bedText = input.bedLabel ? ` (bed ${input.bedLabel})` : '';
  if (input.isOverdue) {
    const overdueDays =
      input.overdueDays && input.overdueDays > 0 ? input.overdueDays : 1;
    const subject = `Dormitory Stay Overdue: ${input.allocationNumber} — ${input.orgName}`;
    const text = [
      `Hi ${input.residentName},`,
      '',
      `Your dormitory stay ${input.allocationNumber}${bedText} at ${input.orgName} was scheduled to end on ${end} and is now ${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue.`,
      '',
      'Please move out or contact us to extend your stay.',
      '',
      `— ${input.orgName}`,
    ].join('\n');
    return { subject, text };
  }
  const subject = `Dormitory Stay End Reminder: ${input.allocationNumber} — ${input.orgName}`;
  const text = [
    `Hi ${input.residentName},`,
    '',
    `This is a reminder that your dormitory stay ${input.allocationNumber}${bedText} at ${input.orgName} is scheduled to end on ${end}.`,
    '',
    'Please move out on time or contact us to extend your stay.',
    '',
    `— ${input.orgName}`,
  ].join('\n');
  return { subject, text };
}

export function renderCreditReminderMessage(input: {
  orgName: string;
  businessName: string;
  customerName: string;
  outstandingCreditPaise: number;
}): RenderedMessage {
  const amount = formatMoneyFromPaise(input.outstandingCreditPaise);
  const subject = `Payment Reminder from ${input.businessName}: ${amount} pending`;
  const text = [
    `Hi ${input.customerName},`,
    '',
    `This is a polite reminder from ${input.businessName} (${input.orgName}) regarding your pending credit balance of ${amount}.`,
    '',
    'Please let us know when you would like to settle this balance.',
    '',
    `— ${input.businessName}`,
  ].join('\n');
  return { subject, text };
}
