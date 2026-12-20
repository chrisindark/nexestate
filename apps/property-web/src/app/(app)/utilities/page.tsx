'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Gauge, Plus, Receipt, RefreshCw } from 'lucide-react';
import {
  billUtilityReading,
  createUtilityMeter,
  fetchSpaces,
  fetchUtilityMeters,
  fetchUtilityReadings,
  formatPaise,
  recordUtilityReading,
  rupeesToPaiseExact,
  voidUtilityReading,
} from '@/lib/api';
import {
  UTILITY_METER_TYPES,
  type Space,
  type UtilityMeter,
  type UtilityMeterType,
  type UtilityReading,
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
  useToast,
} from '@/components/ui';

function decimalUnitsToMilli(raw: string): number {
  const cleaned = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,3})\d*)?$/.exec(cleaned);
  if (!match) return Number.NaN;
  const whole = Number.parseInt(match[1], 10);
  const frac = (match[2] ?? '').padEnd(3, '0');
  return whole * 1000 + Number.parseInt(frac || '0', 10);
}

export default function UtilitiesPage() {
  const toast = useToast();
  const [meters, setMeters] = useState<UtilityMeter[]>([]);
  const [readings, setReadings] = useState<UtilityReading[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [loading, setLoading] = useState(true);

  const [meterOpen, setMeterOpen] = useState(false);
  const [meterCode, setMeterCode] = useState('');
  const [meterType, setMeterType] = useState<UtilityMeterType>('electricity');
  const [spaceId, setSpaceId] = useState('');
  const [rateRupees, setRateRupees] = useState('8.00');
  const [fixedRupees, setFixedRupees] = useState('0.00');
  const [initialReading, setInitialReading] = useState('0');
  const [savingMeter, setSavingMeter] = useState(false);

  const [readingOpen, setReadingOpen] = useState(false);
  const [readingMeterId, setReadingMeterId] = useState('');
  const [periodStart, setPeriodStart] = useState(
    new Date(new Date().getFullYear(), new Date().getMonth(), 1)
      .toISOString()
      .slice(0, 10),
  );
  const [periodEnd, setPeriodEnd] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [currentUnits, setCurrentUnits] = useState('');
  const [savingReading, setSavingReading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [mList, rList, spList] = await Promise.all([
        fetchUtilityMeters(),
        fetchUtilityReadings(),
        fetchSpaces().catch(() => []),
      ]);
      setMeters(mList);
      setReadings(rList);
      setSpaces(spList);
      if (!readingMeterId && mList[0]) {
        setReadingMeterId(mList[0].id);
      }
    } catch (err) {
      toast.error(
        'Could not load utility sub-meters',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setLoading(false);
    }
  }, [readingMeterId, toast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateMeter = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMeter(true);
    try {
      const ratePerUnitPaise = rupeesToPaiseExact(rateRupees);
      const fixedChargePaise = rupeesToPaiseExact(fixedRupees || '0');
      const initialReadingMilli = decimalUnitsToMilli(initialReading || '0');
      if (
        Number.isNaN(ratePerUnitPaise) ||
        Number.isNaN(fixedChargePaise) ||
        Number.isNaN(initialReadingMilli)
      ) {
        toast.error('Check rate, fixed charge, and initial reading values.');
        return;
      }
      await createUtilityMeter({
        meterCode: meterCode.trim(),
        meterType,
        targetType: 'space',
        spaceId,
        ratePerUnitPaise,
        fixedChargePaise,
        initialReadingMilli,
      });
      toast.success('Utility meter created');
      setMeterOpen(false);
      setMeterCode('');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not create meter',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingMeter(false);
    }
  };

  const handleRecordReading = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReading(true);
    try {
      const currentReadingMilli = decimalUnitsToMilli(currentUnits);
      if (Number.isNaN(currentReadingMilli)) {
        toast.error('Enter a valid non-negative meter reading (up to 3 decimals).');
        return;
      }
      await recordUtilityReading({
        meterId: readingMeterId,
        periodStart,
        periodEnd,
        currentReadingMilli,
      });
      toast.success('Utility reading recorded');
      setReadingOpen(false);
      setCurrentUnits('');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not record reading',
        err instanceof Error ? err.message : undefined,
      );
    } finally {
      setSavingReading(false);
    }
  };

  const handleBill = async (reading: UtilityReading) => {
    try {
      await billUtilityReading(reading.id);
      toast.success('Utility charge added to tenant/guest ledger');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not bill reading',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  const handleVoid = async (reading: UtilityReading) => {
    try {
      await voidUtilityReading(reading.id);
      toast.success('Reading voided');
      await loadData();
    } catch (err) {
      toast.error(
        'Could not void reading',
        err instanceof Error ? err.message : undefined,
      );
    }
  };

  return (
    <main className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <PageHeader
        title="Utility Sub-Metering"
        description="Track electricity, water, and gas sub-meters in exact integer thousandths and bill consumption straight to rent, lodge, or dorm ledgers."
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void loadData()}>
              <RefreshCw className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Refresh
            </Button>
            {meters.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReadingOpen(true)}
              >
                <Gauge className="w-4 h-4 mr-1.5" aria-hidden="true" />
                Record reading
              </Button>
            )}
            <Button size="sm" onClick={() => setMeterOpen(true)}>
              <Plus className="w-4 h-4 mr-1.5" aria-hidden="true" />
              Add meter
            </Button>
          </div>
        }
      />

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : meters.length === 0 ? (
        <EmptyState
          icon={Gauge}
          title="No sub-meters configured"
          description="Register electricity, water, or gas sub-meters linked to spaces to bill exact unit consumption."
          primaryAction={
            <Button size="sm" onClick={() => setMeterOpen(true)}>
              Add first meter
            </Button>
          }
        />
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-200">Meters</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {meters.map((m) => (
                <Card key={m.id} padding="md" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-100">
                      {m.meterCode}
                    </span>
                    <Badge variant={m.isActive ? 'success' : 'neutral'}>
                      {m.meterType}
                    </Badge>
                  </div>
                  <p className="text-xs text-zinc-400">
                    {m.targetLabel ?? m.targetType}
                  </p>
                  <div className="text-xs text-zinc-300 space-y-0.5">
                    <p>
                      Last reading:{' '}
                      <strong>
                        {(m.lastReadingMilli / 1000).toFixed(3)} {m.unitLabel}
                      </strong>
                    </p>
                    <p>
                      Tariff: {formatPaise(m.ratePerUnitPaise)} / {m.unitLabel}
                      {m.fixedChargePaise > 0
                        ? ` + ${formatPaise(m.fixedChargePaise)} fixed`
                        : ''}
                    </p>
                  </div>
                </Card>
              ))}
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-200">Readings</h2>
            {readings.length === 0 ? (
              <Card padding="md" className="text-xs text-zinc-400">
                No readings recorded yet. Click &ldquo;Record reading&rdquo; to log a billing period.
              </Card>
            ) : (
              <div className="space-y-2">
                {readings.map((r) => (
                  <Card
                    key={r.id}
                    padding="md"
                    className="flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-zinc-200">
                          {r.meterCode}
                        </span>
                        <Badge
                          variant={
                            r.status === 'billed'
                              ? 'success'
                              : r.status === 'void'
                                ? 'neutral'
                                : 'warning'
                          }
                        >
                          {r.status}
                        </Badge>
                        <span className="text-xs text-zinc-400">
                          {r.periodStart} → {r.periodEnd}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300">
                        {(r.previousReadingMilli / 1000).toFixed(3)} →{' '}
                        {(r.currentReadingMilli / 1000).toFixed(3)}{' '}
                        {r.unitLabel} (
                        <strong>
                          {(r.consumptionMilli / 1000).toFixed(3)} {r.unitLabel}
                        </strong>
                        ) &middot;{' '}
                        <strong className="text-emerald-400">
                          {formatPaise(r.amountPaise)}
                        </strong>
                      </p>
                    </div>
                    {r.status === 'recorded' && (
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => void handleBill(r)}>
                          <Receipt className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                          Bill to ledger
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void handleVoid(r)}
                        >
                          Void
                        </Button>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={meterOpen}
        onClose={() => setMeterOpen(false)}
        title="Add utility sub-meter"
      >
        <form onSubmit={handleCreateMeter} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Meter code" required>
              <Input
                required
                value={meterCode}
                onChange={(e) => setMeterCode(e.target.value)}
                placeholder="ELEC-G01"
              />
            </Field>
            <Field label="Type">
              <Select
                value={meterType}
                onChange={(e) =>
                  setMeterType(e.target.value as UtilityMeterType)
                }
              >
                {UTILITY_METER_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Linked space" required>
            <Select
              required
              value={spaceId}
              onChange={(e) => setSpaceId(e.target.value)}
            >
              <option value="">Select space...</option>
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.displayName} ({s.identifier})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Rate / unit (₹)" required>
              <Input
                required
                value={rateRupees}
                onChange={(e) => setRateRupees(e.target.value)}
              />
            </Field>
            <Field label="Fixed fee (₹)">
              <Input
                value={fixedRupees}
                onChange={(e) => setFixedRupees(e.target.value)}
              />
            </Field>
            <Field label="Opening read">
              <Input
                value={initialReading}
                onChange={(e) => setInitialReading(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setMeterOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={savingMeter}>
              Save meter
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={readingOpen}
        onClose={() => setReadingOpen(false)}
        title="Record meter reading"
      >
        <form onSubmit={handleRecordReading} className="space-y-4">
          <Field label="Meter" required>
            <Select
              required
              value={readingMeterId}
              onChange={(e) => setReadingMeterId(e.target.value)}
            >
              {meters.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.meterCode} — last {(m.lastReadingMilli / 1000).toFixed(3)}{' '}
                  {m.unitLabel}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Period start" required>
              <Input
                type="date"
                required
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
              />
            </Field>
            <Field label="Period end" required>
              <Input
                type="date"
                required
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Current reading (units, up to 3 decimals)" required>
            <Input
              required
              value={currentUnits}
              onChange={(e) => setCurrentUnits(e.target.value)}
              placeholder="1250.500"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setReadingOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={savingReading}>
              Save reading
            </Button>
          </div>
        </form>
      </Modal>
    </main>
  );
}
