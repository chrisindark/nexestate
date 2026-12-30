import { describe, expect, it } from 'vitest';
import {
  formatChargeTaxSummary,
  formatHospitalityAuditDiffs,
} from '@/lib/hospitality-display';

describe('hospitality-display helpers', () => {
  it('formats before/after audit diffs for rate, tax, guest counts, and lookups', () => {
    const diffs = formatHospitalityAuditDiffs(
      {
        roomId: { before: 'r-1', after: 'r-2' },
        adultsCount: { before: 1, after: 2 },
        childrenCount: { before: 0, after: 1 },
        nightlyRatePaise: { before: 200000, after: 250000 },
        gstRateBps: { before: 0, after: 1200 },
        taxInclusive: { before: false, after: true },
        tariffAdjustment: { oldTariffTotalPaise: 200000, newTariffTotalPaise: 250000 },
        previousCheckedInAt: '2026-12-01T10:00:00.000Z',
      },
      {
        room: (id) => (id === 'r-1' ? '101' : '204'),
      },
    );

    expect(diffs).toHaveLength(6);
    expect(diffs.find((d) => d.key === 'roomId')).toMatchObject({
      label: 'Room',
      before: '101',
      after: '204',
    });
    expect(diffs.find((d) => d.key === 'adultsCount')).toMatchObject({
      label: 'Adults',
      before: '1',
      after: '2',
    });
    expect(diffs.find((d) => d.key === 'childrenCount')).toMatchObject({
      label: 'Children',
      before: '0',
      after: '1',
    });
    expect(diffs.find((d) => d.key === 'gstRateBps')).toMatchObject({
      label: 'GST rate',
      before: '0%',
      after: '12%',
    });
    expect(diffs.find((d) => d.key === 'taxInclusive')).toMatchObject({
      label: 'Rate includes tax',
      before: 'No',
      after: 'Yes',
    });
    expect(diffs.find((d) => d.key === 'nightlyRatePaise')?.label).toBe(
      'Nightly rate',
    );
  });

  it('formats SAC and GST split breakdown cleanly', () => {
    const intra = formatChargeTaxSummary({
      sacCode: '996311',
      gstRateBps: 1200,
      taxInclusive: false,
      taxablePaise: 200000,
      cgstPaise: 12000,
      sgstPaise: 12000,
      igstPaise: 0,
      taxPaise: 24000,
    });
    expect(intra).toContain('SAC 996311');
    expect(intra).toContain('GST 12% (excl.)');
    expect(intra).toContain('CGST');
    expect(intra).toContain('SGST');

    const noGst = formatChargeTaxSummary({
      sacCode: '996311',
      gstRateBps: 0,
      taxPaise: 0,
    });
    expect(noGst).toBe('SAC 996311 · No GST');

    expect(formatChargeTaxSummary({})).toBeNull();
  });
});
