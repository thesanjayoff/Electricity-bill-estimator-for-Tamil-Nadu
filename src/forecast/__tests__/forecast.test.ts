import { describe, it, expect } from 'vitest';
import { forecastCycleBill } from '../forecaster';
import { runForecastBacktest } from '../backtest';

describe('Forecasting engine & 20-history backtesting', () => {
  it('produces median, 80% interval, and calm cliff warning when approaching 500 units', () => {
    const fc = forecastCycleBill({
      unitsUsedSoFar: 325,
      elapsedDays: 38,
      totalCycleDays: 60,
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
      category: 'LT-IA',
    });

    expect(fc.low80Units).toBeLessThanOrEqual(fc.medianUnits);
    expect(fc.medianUnits).toBeLessThanOrEqual(fc.high80Units);
    expect(fc.low80Bill).toBeLessThanOrEqual(fc.medianBill);
    expect(fc.medianBill).toBeLessThanOrEqual(fc.high80Bill);
    expect(fc.cliffThresholdUnits).toBe(500);
    expect(fc.cliffRupeeImpact).toBe(478);
    expect(fc.calmWarningEn).toContain('500 units');
  });

  it('beats naive linear projection across 20 histories and calibrates 80% interval reasonably', () => {
    const summary = runForecastBacktest();
    expect(summary.historiesEvaluated).toBe(20);
    expect(summary.horizons.length).toBe(5);
    expect(summary.modelBeatsNaiveUnits).toBe(true);
    // 80% interval coverage should sit around 65%-95%
    expect(summary.overall80Coverage).toBeGreaterThanOrEqual(65);
    expect(summary.overall80Coverage).toBeLessThanOrEqual(95);
    // Accuracy improves as days progress from day 10 to day 50
    const d10 = summary.horizons[0];
    const d50 = summary.horizons[4];
    expect(d50.modelMaeUnits).toBeLessThan(d10.modelMaeUnits);
    expect(d50.thresholdAccuracy).toBeGreaterThanOrEqual(90);
  });
});
