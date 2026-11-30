import type { FinanceTransaction } from '../common/types.js';
import { paiseToRupees } from '../common/money.util.js';

export interface AccountLedgerDeltaInput {
  transactionType: FinanceTransaction['transactionType'];
  accountId: string;
  transferAccountId?: string | null;
  amountPaise: number;
  status: FinanceTransaction['status'];
}

/**
 * Computes the net balance of a financial account from its opening balance
 * and posted ledger movements (income, expense, refund, outgoing/incoming transfers).
 * Reversed transactions are excluded.
 */
export function computeAccountBalancePaise(
  openingBalancePaise: number,
  accountId: string,
  transactions: AccountLedgerDeltaInput[],
): number {
  let balance = openingBalancePaise;
  for (const tx of transactions) {
    if (tx.status !== 'posted') continue;
    if (tx.transactionType === 'income' && tx.accountId === accountId) {
      balance += tx.amountPaise;
    } else if (
      (tx.transactionType === 'expense' || tx.transactionType === 'refund') &&
      tx.accountId === accountId
    ) {
      balance -= tx.amountPaise;
    } else if (tx.transactionType === 'transfer') {
      if (tx.accountId === accountId) {
        balance -= tx.amountPaise;
      }
      if (tx.transferAccountId === accountId) {
        balance += tx.amountPaise;
      }
    }
  }
  return balance;
}

export interface CashFlowInputs {
  directIncomePaise: number;
  refundsPaise: number;
  postedRentPaymentsPaise: number;
  completedPosSalesPaise: number;
  postedLodgePaymentsPaise?: number;
  postedDormPaymentsPaise?: number;
  directExpensePaise: number;
  shopExpensesPaise: number;
}

export function computeCashFlowTotals(input: CashFlowInputs): {
  netDirectIncomePaise: number;
  totalIncomePaise: number;
  totalExpensePaise: number;
  netCashFlowPaise: number;
} {
  const netDirectIncomePaise = input.directIncomePaise - input.refundsPaise;
  const totalIncomePaise =
    netDirectIncomePaise +
    input.postedRentPaymentsPaise +
    input.completedPosSalesPaise +
    (input.postedLodgePaymentsPaise ?? 0) +
    (input.postedDormPaymentsPaise ?? 0);
  const totalExpensePaise = input.directExpensePaise + input.shopExpensesPaise;
  return {
    netDirectIncomePaise,
    totalIncomePaise,
    totalExpensePaise,
    netCashFlowPaise: totalIncomePaise - totalExpensePaise,
  };
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const value = raw === null || raw === undefined ? '' : String(raw);
  // Mitigate spreadsheet formula injection when opened in Excel/Sheets
  const safeValue = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

export function buildFinanceTransactionsCsv(transactions: FinanceTransaction[]): string {
  const headers = [
    'Transaction No',
    'Date (IST)',
    'Type',
    'Status',
    'Account',
    'Transfer To',
    'Category',
    'Amount (INR)',
    'Payment Method',
    'Counterparty',
    'Property',
    'Business',
    'Lease',
    'Source',
    'Reference',
    'Attachment',
    'Notes',
  ];

  const rows = transactions.map((tx) => [
    tx.transactionNumber,
    tx.transactionDate,
    tx.transactionType,
    tx.status,
    tx.accountName ?? tx.accountId,
    tx.transferAccountName ?? '',
    tx.categoryName ?? '',
    paiseToRupees(tx.amountPaise),
    tx.paymentMethod,
    tx.counterparty ?? '',
    tx.propertyName ?? '',
    tx.businessName ?? '',
    tx.leaseNumber ?? '',
    tx.sourceType,
    tx.referenceNumber ?? '',
    tx.attachmentName || tx.attachmentUrl || '',
    tx.notes ?? '',
  ]);

  return [headers, ...rows]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
    .join('\n');
}
