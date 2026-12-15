import { describe, it, expect } from 'vitest';
import {
  computeDailyConsumption,
  deltaBetweenReadings,
  detectBillingCycle,
  MeterReading,
  validateReadingPlausibility,
} from '../cycle';
import { analyzeThresholds } from '../../tariff/threshold';

describe('Meter readings, plausibility & billing cycle detection', () => {
  const sampleReadings: MeterReading[] = [
    { id: 'r1', connectionId: 'c1', valueKwh: 12000, timestampIso: '2026-08-01T09:00:00Z', source: 'manual' },
    { id: 'r2', connectionId: 'c1', valueKwh: 12140, timestampIso: '2026-08-21T09:00:00Z', source: 'manual' },
    { id: 'r3', connectionId: 'c1', valueKwh: 12310, timestampIso: '2026-09-10T09:00:00Z', source: 'manual' },
  ];

  it('flags lower reading and huge jump unless rollover/replacement is marked', () => {
    const lower = validateReadingPlausibility(
      { connectionId: 'c1', valueKwh: 12200, timestampIso: '2026-09-20T09:00:00Z', source: 'manual' },
      sampleReadings,
      '2026-09-20T12:00:00Z'
    );
    expect(lower.ok).toBe(false);
    expect(lower.warnings[0].code).toBe('LOWER_THAN_PREVIOUS');

    const jump = validateReadingPlausibility(
      { connectionId: 'c1', valueKwh: 13500, timestampIso: '2026-09-12T09:00:00Z', source: 'manual' },
      sampleReadings,
      '2026-09-20T12:00:00Z'
    );
    expect(jump.ok).toBe(false);
    expect(jump.warnings[0].code).toBe('LARGE_JUMP');
  });

  it('handles 5-digit meter rollover and meter replacement deltas accurately', () => {
    const prev: MeterReading = {
      id: 'p',
      connectionId: 'c1',
      valueKwh: 99920,
      timestampIso: '2026-08-01T00:00:00Z',
      source: 'manual',
    };
    const rollover: MeterReading = {
      id: 'n1',
      connectionId: 'c1',
      valueKwh: 45,
      timestampIso: '2026-08-15T00:00:00Z',
      source: 'manual',
      isMeterRollover: true,
      rolloverMax: 100000,
    };
    expect(deltaBetweenReadings(prev, rollover)).toBe(125);

    const replacement: MeterReading = {
      id: 'n2',
      connectionId: 'c1',
      valueKwh: 60,
      timestampIso: '2026-08-15T00:00:00Z',
      source: 'manual',
      isMeterReplacement: true,
      oldMeterFinalKwh: 99980,
    };
    expect(deltaBetweenReadings(prev, replacement)).toBe(120);
  });

  it('auto-detects cycle and computes daily series & threshold cliff metrics', () => {
    const cycle = detectBillingCycle({
      readings: sampleReadings,
      lastBillDate: '2026-08-01',
      typicalCycleDays: 60,
    });
    expect(cycle.unitsUsedInCycle).toBe(310);
    expect(cycle.elapsedDays).toBe(40);
    expect(cycle.daysRemaining).toBe(20);
    expect(cycle.expectedNextReadingDate).toBe('2026-09-30');

    const daily = computeDailyConsumption(sampleReadings);
    expect(daily.length).toBe(40);

    const analysis = analyzeThresholds({
      currentUnits: cycle.unitsUsedInCycle,
      elapsedDays: cycle.elapsedDays,
      totalCycleDays: cycle.cycleLengthDays,
      category: 'LT-IA',
      cycleStartDate: cycle.cycleStartDate,
      cycleEndDate: cycle.expectedNextReadingDate,
    });
    expect(analysis.majorCliff?.thresholdUnits).toBe(500);
    expect(analysis.majorCliff?.cliffJumpInr).toBe(478);
    expect(analysis.majorCliff?.unitsRemaining).toBe(190);
    expect(analysis.majorCliff?.maxDailyPaceToStayBelow).toBe(9.5);
  });
});
