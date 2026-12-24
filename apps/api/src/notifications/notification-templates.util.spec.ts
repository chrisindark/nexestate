import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppUrl,
  formatDateForMessage,
  formatMoneyFromPaise,
  normalizeWhatsAppDigits,
  renderCreditReminderMessage,
  renderDormStayEndReminderMessage,
  renderLodgeCheckoutReminderMessage,
  renderRentDueMessage,
  renderRentReceiptMessage,
} from './notification-templates.util.js';

describe('notification-templates.util', () => {
  it('normalizes phone numbers for wa.me links', () => {
    expect(normalizeWhatsAppDigits('9876543210')).toBe('919876543210');
    expect(normalizeWhatsAppDigits('098765-43210')).toBe('919876543210');
    expect(normalizeWhatsAppDigits('+91 98765 43210')).toBe('919876543210');
    expect(normalizeWhatsAppDigits('+1 415 555 2671')).toBe('14155552671');
    expect(normalizeWhatsAppDigits('123')).toBeNull();

    const url = buildWhatsAppUrl('9876543210', 'Hello ₹500');
    expect(url).not.toBeNull();
    expect(url ?? '').toContain('https://wa.me/919876543210?text=');
    expect(decodeURIComponent((url ?? '').split('?text=')[1] ?? '')).toBe(
      'Hello ₹500',
    );

    const fallback = buildWhatsAppUrl(null, 'Hello');
    expect(fallback).toBeNull();
  });

  it('formats currency amounts and dates cleanly across templates', () => {
    expect(formatMoneyFromPaise(1250000)).toContain('12,500.00');
    expect(formatDateForMessage('2026-12-05')).toContain('2026');

    const overdue = renderRentDueMessage({
      orgName: 'Greenview',
      tenantName: 'Arjun',
      chargeNumber: 'CHG-1',
      dueDate: '2026-12-01',
      balancePaise: 2500000,
      leaseNumber: 'LSE-1',
      isOverdue: true,
      overdueDays: 4,
    });
    expect(overdue.subject).toContain('Overdue Rent Reminder');
    expect(overdue.text).toContain('4 days overdue');
    expect(overdue.text).toContain('25,000.00');

    const receipt = renderRentReceiptMessage({
      orgName: 'Greenview',
      tenantName: 'Arjun',
      receiptNumber: 'RCP-1',
      paymentDate: '2026-12-05',
      amountPaise: 2500000,
      paymentMethod: 'UPI',
      referenceNumber: 'UTR999',
    });
    expect(receipt.subject).toContain('RCP-1');
    expect(receipt.text).toContain('UTR999');

    const credit = renderCreditReminderMessage({
      orgName: 'Greenview',
      businessName: 'Corner Mart',
      customerName: 'Ramesh',
      outstandingCreditPaise: 45000,
    });
    expect(credit.subject).toContain('Corner Mart');
    expect(credit.text).toContain('450.00');
  });

  it('renders lodge checkout and dorm stay-end reminders including overstay copy', () => {
    const lodge = renderLodgeCheckoutReminderMessage({
      orgName: 'Greenview',
      guestName: 'Arjun',
      reservationNumber: 'RES-1',
      roomLabel: '101',
      checkOutDate: '2026-12-20',
      isOverdue: false,
    });
    expect(lodge.subject).toContain('Check-out Reminder');
    expect(lodge.text).toContain('extend your stay');

    const lodgeOverdue = renderLodgeCheckoutReminderMessage({
      orgName: 'Greenview',
      guestName: 'Arjun',
      reservationNumber: 'RES-1',
      roomLabel: '101',
      checkOutDate: '2026-12-20',
      isOverdue: true,
      overdueDays: 3,
    });
    expect(lodgeOverdue.subject).toContain('Overdue Check-out');
    expect(lodgeOverdue.text).toContain('3 days overdue');

    const dorm = renderDormStayEndReminderMessage({
      orgName: 'Greenview',
      residentName: 'Meera',
      allocationNumber: 'DALL-1',
      bedLabel: 'B-01',
      endDate: '2026-12-20',
      isOverdue: true,
      overdueDays: 2,
    });
    expect(dorm.subject).toContain('Dormitory Stay Overdue');
    expect(dorm.text).toContain('2 days overdue');
  });
});
