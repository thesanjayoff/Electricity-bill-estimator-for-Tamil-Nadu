import { describe, it, expect } from 'vitest';
import { calculateBill } from '../engine';
import { BUILTIN_TARIFF_VERSIONS, getTariffStaleness } from '../registry';
import { diffTariffVersions, validateTariffVersion } from '../validator';
import realBills30 from '../../data/evaluation/realBills30.json';
import { TariffCategoryCode } from '../types';

describe('Tariff data validation and diffing', () => {
  it('validates all built-in TNERC/GoTN tariff versions cleanly', () => {
    for (const v of BUILTIN_TARIFF_VERSIONS) {
      const res = validateTariffVersion(v);
      expect(res.errors).toEqual([]);
      expect(res.valid).toBe(true);
    }
  });

  it('rejects non-contiguous slabs and detects changes in diff', () => {
    const broken = structuredClone(BUILTIN_TARIFF_VERSIONS[5]);
    broken.categories['LT-IA'].schedules[0].consumerSlabs[1].fromUnit = 205;
    const res = validateTariffVersion(broken);
    expect(res.valid).toBe(false);
    expect(res.errors.some((e) => e.includes('contiguous'))).toBe(true);

    const diff = diffTariffVersions(
      BUILTIN_TARIFF_VERSIONS[3], // Jul 2025
      BUILTIN_TARIFF_VERSIONS[4]  // May 2026 GoTN 50
    );
    expect(diff.some((d) => d.field.includes('freeUnits') && d.after === '200 units')).toBe(true);
  });

  it('computes staleness warning based on configurable threshold', () => {
    const latest = BUILTIN_TARIFF_VERSIONS[5];
    expect(getTariffStaleness(latest, '2026-12-15', 90).isStale).toBe(false);
    expect(getTariffStaleness(latest, '2027-06-01', 90).isStale).toBe(true);
  });
});

describe('Tariff engine & 2026 policy replay', () => {
  it('models the May 2026 500-unit cliff accurately (500 vs 501 units)', () => {
    const at500 = calculateBill({
      totalUnits: 500,
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
    });
    const at501 = calculateBill({
      totalUnits: 501,
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
    });

    expect(at500.freeUnitsApplied).toBe(200);
    expect(at500.totalPayable).toBe(1570);
    expect(at501.freeUnitsApplied).toBe(100);
    expect(at501.totalPayable).toBe(2048);
    expect(at501.totalPayable - at500.totalPayable).toBe(478);
  });

  it('separates regulator-approved rates from GoTN subsidy absorption in July 2026 CPI revision', () => {
    const beforeCpi = calculateBill({
      totalUnits: 350,
      forceTariffVersionId: 'gotn-go50-2026',
    });
    const afterCpi = calculateBill({
      totalUnits: 350,
      forceTariffVersionId: 'tnerc-cpi-2026',
    });

    expect(afterCpi.totalPayable).toBe(beforeCpi.totalPayable);
    expect(afterCpi.approvedEnergyCharge).toBeGreaterThan(beforeCpi.approvedEnergyCharge);
    expect(afterCpi.subsidyAbsorbed).toBeGreaterThan(beforeCpi.subsidyAbsorbed);
  });

  it('splits a billing cycle spanning May 10, 2026 policy change proportionally', () => {
    const split = calculateBill({
      totalUnits: 360,
      cycleStartDate: '2026-04-10',
      cycleEndDate: '2026-06-08',
    });
    expect(split.wasSplitAcrossPolicyChange).toBe(true);
    expect(split.segments.length).toBe(2);
    expect(split.segments[0].tariffVersionId).toBe('tnerc-cpi-2025');
    expect(split.segments[1].tariffVersionId).toBe('gotn-go50-2026');
  });

  it('reconstructs all 30 anonymized Tamil Nadu bills accurately', () => {
    for (const bill of realBills30) {
      const result = calculateBill({
        totalUnits: bill.units,
        category: bill.category as TariffCategoryCode,
        connectedLoadKw: bill.loadKw,
        cycleStartDate: bill.startDate,
        cycleEndDate: bill.endDate,
      });
      expect(result.totalPayable).toBe(bill.expectedPayable);
    }
  });
});
