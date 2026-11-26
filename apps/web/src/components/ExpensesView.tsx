'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Business, ShopExpense, DayEndReconciliation, ExpenseCategory } from '../types';
import { fetchExpenses, createExpense, fetchDayEndReconciliation, formatPaise } from '../lib/api';

interface ExpensesViewProps {
  business: Business;
}

export function ExpensesView({ business }: ExpensesViewProps) {
  const today = new Date().toISOString().split('T')[0];
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [expenses, setExpenses] = useState<ShopExpense[]>([]);
  const [reconciliation, setReconciliation] = useState<DayEndReconciliation | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Form State
  const [category, setCategory] = useState<ExpenseCategory>('PACKAGING');
  const [amountRupees, setAmountRupees] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI'>('CASH');
  const [payee, setPayee] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Actual Cash Count State
  const [actualCashRupees, setActualCashRupees] = useState<string>('');

  const loadData = useCallback(async () => {
    try {
      const [expList, recon] = await Promise.all([
        fetchExpenses(business.id, selectedDate),
        fetchDayEndReconciliation(business.id, selectedDate),
      ]);
      setExpenses(expList);
      setReconciliation(recon);
    } catch (err: unknown) {
      console.error('Error loading expenses:', err);
    } finally {
      setIsLoading(false);
    }
  }, [business.id, selectedDate]);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchExpenses(business.id, selectedDate),
      fetchDayEndReconciliation(business.id, selectedDate),
    ])
      .then(([expList, recon]) => {
        if (!active) return;
        setExpenses(expList);
        setReconciliation(recon);
        setIsLoading(false);
      })
      .catch((err) => {
        console.error('Error loading expenses:', err);
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [business.id, selectedDate]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = parseFloat(amountRupees);
    if (isNaN(parsedAmt) || parsedAmt <= 0) {
      alert('Please enter a valid amount');
      return;
    }

    setIsSubmitting(true);
    try {
      await createExpense(business.id, {
        expenseDate: selectedDate,
        category,
        amountPaise: Math.round(parsedAmt * 100),
        paymentMode,
        payee,
        notes: notes.trim() || undefined,
      });

      setAmountRupees('');
      setPayee('');
      setNotes('');
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save expense';
      alert(`Error: ${msg}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  const actualCashPaise = Math.round((parseFloat(actualCashRupees) || 0) * 100);
  const cashDifferencePaise = reconciliation
    ? actualCashPaise - reconciliation.expectedCashInDrawerPaise
    : 0;

  return (
    <div className="space-y-6">
      {/* Date Filter & Overview Banner */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-xl border border-zinc-800 bg-zinc-900/40">
        <div>
          <h3 className="font-bold text-sm text-white">Daily Digital Expense Ledger &amp; Day-End Cash</h3>
          <p className="text-xs text-zinc-400">
            Replaces the hand-written paper diary for {business.name} ({business.spaceName})
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-400">Date:</span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500 font-mono"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Quick Expense Entry Form */}
        <div className="lg:col-span-5 space-y-4">
          <form
            onSubmit={handleAddExpense}
            className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/50 backdrop-blur space-y-3.5 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-indigo-400">
                Log New Expense
              </span>
              <span className="text-[10px] text-zinc-500 font-mono">Date: {selectedDate}</span>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300">Expense Category *</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-white"
              >
                <option value="PACKAGING">Packaging (Pouches, boxes, carry bags)</option>
                <option value="RAW_INGREDIENTS">Raw Ingredients (Veggies, meat, spices, milk)</option>
                <option value="SUPPLIES">Supplies (Ice, cleaning materials, soap)</option>
                <option value="TRANSPORT">Transport &amp; Cartage (Auto, porter, freight)</option>
                <option value="UTILITIES">Utilities (Gas cylinder, electricity bill)</option>
                <option value="MAINTENANCE">Maintenance &amp; Repairs</option>
                <option value="OTHER">Other Miscellaneous</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-300">Amount (₹) *</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-zinc-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="150.00"
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-6 pr-3 py-1.5 text-xs text-white font-mono font-bold"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-zinc-300">Paid Via *</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPaymentMode('CASH')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      paymentMode === 'CASH'
                        ? 'bg-amber-600 text-white shadow-sm'
                        : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                    }`}
                  >
                    Cash
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMode('UPI')}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      paymentMode === 'UPI'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-zinc-950 text-zinc-400 border border-zinc-800'
                    }`}
                  >
                    UPI
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300">Paid To (Vendor / Payee) *</label>
              <input
                type="text"
                required
                placeholder="e.g. Balaji Packaging / Vegetable Vendor"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-zinc-300">Notes / Details (Optional)</label>
              <input
                type="text"
                placeholder="e.g. 10 bundles carry bags"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
            >
              {isSubmitting ? 'Recording...' : '+ Record Expense'}
            </button>
          </form>

          {/* Day-End Cash Balancing Box */}
          {reconciliation && (
            <div className="p-5 rounded-xl border border-zinc-800 bg-zinc-900/60 backdrop-blur space-y-3 shadow-lg">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                  Day-End Cash Balancing (Z-Report)
                </span>
                <span className="text-[10px] font-mono text-zinc-500">{reconciliation.date}</span>
              </div>

              <div className="space-y-2 text-xs divide-y divide-zinc-800/60">
                <div className="flex justify-between items-center pt-1 text-zinc-400">
                  <span>Opening Cash Float:</span>
                  <span className="font-mono text-white">
                    {reconciliation.summaryFormatted.openingCash}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 text-zinc-400">
                  <span>(+) Total Cash Sales ({reconciliation.totalSalesCount} bills):</span>
                  <span className="font-mono text-emerald-400 font-bold">
                    {reconciliation.summaryFormatted.cashSales}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 text-zinc-400">
                  <span>(-) Total Cash Expenses ({reconciliation.totalExpenseCount} paid):</span>
                  <span className="font-mono text-rose-400 font-bold">
                    -{reconciliation.summaryFormatted.cashExpenses}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-2 font-bold text-white text-sm bg-zinc-950/80 p-2.5 rounded-lg border border-zinc-800">
                  <span>= Expected Cash in Drawer:</span>
                  <span className="font-mono text-emerald-400">
                    {reconciliation.summaryFormatted.expectedCashInDrawer}
                  </span>
                </div>
              </div>

              {/* Physical Cash Verification */}
              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <label className="text-[11px] font-medium text-zinc-300">
                  Physical Cash Counted in Drawer (₹):
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-zinc-400 font-bold text-xs">₹</span>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Enter counted cash..."
                    value={actualCashRupees}
                    onChange={(e) => setActualCashRupees(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-6 pr-3 py-1.5 text-xs text-white font-mono"
                  />
                </div>

                {actualCashRupees && (
                  <div
                    className={`p-2 rounded-lg text-xs font-semibold flex justify-between items-center ${
                      cashDifferencePaise === 0
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : cashDifferencePaise > 0
                        ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    <span>
                      {cashDifferencePaise === 0
                        ? '✓ Exact Balance! Zero discrepancy.'
                        : cashDifferencePaise > 0
                        ? 'Cash Surplus:'
                        : 'Cash Shortage:'}
                    </span>
                    <span className="font-mono">
                      {cashDifferencePaise === 0
                        ? '₹0.00'
                        : formatPaise(Math.abs(cashDifferencePaise))}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Expense History Ledger Table */}
        <div className="lg:col-span-7 rounded-xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
            <div>
              <h4 className="font-bold text-sm text-white">Expenses Recorded for {selectedDate}</h4>
              <p className="text-xs text-zinc-500">
                Total Expenses Today: {expenses.length} entry/entries
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs text-zinc-400">Total Spent: </span>
              <span className="font-mono font-bold text-rose-400">
                {formatPaise(expenses.reduce((sum, e) => sum + e.amountPaise, 0))}
              </span>
            </div>
          </div>

          {isLoading ? (
            <div className="py-12 text-center text-xs text-zinc-500">Loading ledger...</div>
          ) : expenses.length === 0 ? (
            <div className="py-16 text-center text-zinc-500 text-xs">
              No expenses recorded for this date yet. Use the form on the left to add one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-900/80 text-zinc-400 border-b border-zinc-800 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-2.5 px-3">Category</th>
                    <th className="py-2.5 px-3">Payee / Vendor</th>
                    <th className="py-2.5 px-3">Notes</th>
                    <th className="py-2.5 px-3">Mode</th>
                    <th className="py-2.5 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 text-zinc-300">
                  {expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-zinc-800/20">
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 font-mono text-[10px]">
                          {exp.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-white">{exp.payee}</td>
                      <td className="py-2.5 px-3 text-zinc-400">{exp.notes || '—'}</td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            exp.paymentMode === 'CASH'
                              ? 'bg-amber-500/10 text-amber-400'
                              : 'bg-indigo-500/10 text-indigo-400'
                          }`}
                        >
                          {exp.paymentMode}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-400">
                        -{formatPaise(exp.amountPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
