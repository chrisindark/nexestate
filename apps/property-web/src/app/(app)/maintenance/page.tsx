'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Receipt, RefreshCw, Wrench } from 'lucide-react';
import {
  createMaintenanceTicket,
  fetchFinanceAccounts,
  fetchMaintenanceTickets,
  fetchProperties,
  fetchSpaces,
  formatPaise,
  postMaintenanceExpense,
  rupeesToPaiseExact,
  updateMaintenanceTicket,
} from '@/lib/api';
import {
  MAINTENANCE_CATEGORIES,
  MAINTENANCE_PRIORITIES,
  MAINTENANCE_STATUSES,
  type FinanceAccount,
  type MaintenanceCategory,
  type MaintenancePriority,
  type MaintenanceStatus,
  type MaintenanceTicket,
  type Property,
  type Space,
} from '@/types';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';

function statusBadgeVariant(status: MaintenanceStatus) {
  if (status === 'resolved' || status === 'closed') return 'success';
  if (status === 'in_progress' || status === 'assigned') return 'accent';
  if (status === 'cancelled') return 'neutral';
  return 'warning';
}

function priorityBadgeVariant(priority: MaintenancePriority) {
  if (priority === 'urgent') return 'danger';
  if (priority === 'high') return 'warning';
  return 'neutral';
}

export default function MaintenancePage() {
  const toast = useToast();
  const [tickets, setTickets] = useState<MaintenanceTicket[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [accounts, setAccounts] = useState<FinanceAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<MaintenanceCategory>('general');
  const [priority, setPriority] = useState<MaintenancePriority>('medium');
  const [propertyId, setPropertyId] = useState('');
  const [spaceId, setSpaceId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [vendorPhone, setVendorPhone] = useState('');
  const [estCost, setEstCost] = useState('');
  const [markClean, setMarkClean] = useState(false);
  const [creating, setCreating] = useState(false);

  const [expenseTicket, setExpenseTicket] = useState<MaintenanceTicket | null>(null);
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [postingExpense, setPostingExpense] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [list, props, spList, accList] = await Promise.all([
        fetchMaintenanceTickets({
          status: (statusFilter || undefined) as MaintenanceStatus | undefined,
          search: search.trim() || undefined,
        }),
        fetchProperties().catch(() => []),
        fetchSpaces().catch(() => []),
        fetchFinanceAccounts().catch(() => []),
      ]);
      setTickets(list);
      setProperties(props);
      setSpaces(spList);
      setAccounts(accList.filter((a) => a.status === 'active'));
    } catch (err) {
      toast.error(
        'Could not load maintenance tickets',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const estimatedCostPaise = estCost.trim() ? rupeesToPaiseExact(estCost) : 0;
      if (Number.isNaN(estimatedCostPaise) || estimatedCostPaise < 0) {
        toast.error('Enter a valid non-negative estimated cost.');
        return;
      }
      await createMaintenanceTicket({
        title: title.trim(),
        description: description.trim() || undefined,
        category,
        priority,
        propertyId: propertyId || undefined,
        spaceId: spaceId || undefined,
        vendorName: vendorName.trim() || undefined,
        vendorPhone: vendorPhone.trim() || undefined,
        estimatedCostPaise,
        markCleanOnResolve: markClean,
      });
      toast.success('Maintenance ticket created');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setVendorName('');
      setVendorPhone('');
      setEstCost('');
      setMarkClean(false);
      await loadData();
    } catch (err) {
      toast.error(
        'Could not create ticket',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setCreating(false);
    }
  };

  const handleStatusChange = async (
    ticket: MaintenanceTicket,
    nextStatus: MaintenanceStatus,
  ) => {
    try {
      await updateMaintenanceTicket(ticket.id, { status: nextStatus });
      toast.success(`Ticket moved to ${nextStatus.replace('_', ' ')}`);
      await loadData();
    } catch (err) {
      toast.error(
        'Could not update ticket status',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handlePostExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expenseTicket) return;
    setPostingExpense(true);
    try {
      const amountPaise = rupeesToPaiseExact(expenseAmount);
      if (Number.isNaN(amountPaise) || amountPaise <= 0) {
        toast.error('Enter a valid expense amount greater than zero.');
        return;
      }
      await postMaintenanceExpense(expenseTicket.id, {
        financeAccountId: expenseAccountId,
        amountPaise,
        paymentMethod: 'UPI',
      });
      toast.success('Repair expense posted to Finance');
      setExpenseTicket(null);
      await loadData();
    } catch (err) {
      toast.error(
        'Could not post expense',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setPostingExpense(false);
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Maintenance & Housekeeping"
        description="Track repair and cleaning tickets across properties, spaces, lodge rooms, and dorm beds, and post repair costs directly to Finance."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void loadData()}>
              <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
              New ticket
            </Button>
          </div>
        }
      />

      <Card padding="md" className="flex flex-wrap items-end gap-3">
        <div className="w-48">
          <Field label="Status">
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              {MAINTENANCE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.replace('_', ' ')}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="flex-1 min-w-[200px]">
          <Field label="Search">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ticket #, title, or vendor"
            />
          </Field>
        </div>
      </Card>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="No maintenance tickets yet"
          description="Log a repair or cleaning task, or let tenants and guests submit tickets from their self-service portal."
          primaryAction={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create first ticket
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <Card key={t.id} padding="md" className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-zinc-400">
                      {t.ticketNumber}
                    </span>
                    <Badge variant={statusBadgeVariant(t.status)}>
                      {t.status.replace('_', ' ')}
                    </Badge>
                    <Badge variant={priorityBadgeVariant(t.priority)}>
                      {t.priority}
                    </Badge>
                    <Badge variant="neutral">{t.category.replace('_', ' ')}</Badge>
                    {t.reportedByType !== 'staff' && (
                      <Badge variant="accent">
                        From {t.reportedByType.replace('_', ' ')}
                      </Badge>
                    )}
                  </div>
                  <h3 className="text-sm font-semibold text-zinc-100">{t.title}</h3>
                  {t.description && (
                    <p className="text-xs text-zinc-400">{t.description}</p>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
                    {t.propertyName && <span>Property: {t.propertyName}</span>}
                    {t.spaceLabel && <span>Space: {t.spaceLabel}</span>}
                    {t.vendorName && (
                      <span>
                        Vendor: {t.vendorName}
                        {t.vendorPhone ? ` (${t.vendorPhone})` : ''}
                      </span>
                    )}
                    {t.actualCostPaise > 0 && (
                      <span className="text-zinc-300">
                        Cost: {formatPaise(t.actualCostPaise)}
                      </span>
                    )}
                    {t.estimatedCostPaise > 0 && t.actualCostPaise === 0 && (
                      <span>Est: {formatPaise(t.estimatedCostPaise)}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {t.status !== 'closed' && (
                    <Select
                      aria-label={`Change status for ${t.ticketNumber}`}
                      value={t.status}
                      onChange={(e) =>
                        void handleStatusChange(
                          t,
                          e.target.value as MaintenanceStatus,
                        )
                      }
                      className="w-36"
                    >
                      {MAINTENANCE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s.replace('_', ' ')}
                        </option>
                      ))}
                    </Select>
                  )}
                  {!t.financeTransactionId && accounts.length > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setExpenseTicket(t);
                        setExpenseAccountId(accounts[0]?.id ?? '');
                        setExpenseAmount(
                          t.actualCostPaise > 0
                            ? (t.actualCostPaise / 100).toFixed(2)
                            : t.estimatedCostPaise > 0
                              ? (t.estimatedCostPaise / 100).toFixed(2)
                              : '',
                        );
                      }}
                    >
                      <Receipt className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                      Post expense
                    </Button>
                  )}
                  {t.financeTransactionId && (
                    <Badge variant="success">Expense posted</Badge>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New maintenance ticket"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Field label="Title" required>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Leaking sink pipe in Room 204"
            />
          </Field>
          <Field label="Description">
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <Select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as MaintenanceCategory)
                }
              >
                {MAINTENANCE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Priority">
              <Select
                value={priority}
                onChange={(e) =>
                  setPriority(e.target.value as MaintenancePriority)
                }
              >
                {MAINTENANCE_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Property">
              <Select
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
              >
                <option value="">None</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Space">
              <Select
                value={spaceId}
                onChange={(e) => setSpaceId(e.target.value)}
              >
                <option value="">None</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName} ({s.identifier})
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vendor name">
              <Input
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
              />
            </Field>
            <Field label="Vendor phone">
              <Input
                value={vendorPhone}
                onChange={(e) => setVendorPhone(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Estimated cost (₹)">
            <Input
              value={estCost}
              onChange={(e) => setEstCost(e.target.value)}
              placeholder="0.00"
            />
          </Field>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={markClean}
              onChange={(e) => setMarkClean(e.target.checked)}
            />
            Mark linked lodge room / dorm bed clean when resolved
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={creating}>
              Create ticket
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(expenseTicket)}
        onClose={() => setExpenseTicket(null)}
        title="Post repair expense to Finance"
      >
        <form onSubmit={handlePostExpense} className="space-y-4">
          <p className="text-xs text-zinc-400">
            Creates one idempotent expense entry in Finance under Maintenance &amp; Repairs.
          </p>
          <Field label="Finance account" required>
            <Select
              value={expenseAccountId}
              onChange={(e) => setExpenseAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.accountType})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Actual amount (₹)" required>
            <Input
              required
              value={expenseAmount}
              onChange={(e) => setExpenseAmount(e.target.value)}
              placeholder="500.00"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setExpenseTicket(null)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={postingExpense}>
              Post expense
            </Button>
          </div>
        </form>
      </Modal>
    </main>
  );
}
