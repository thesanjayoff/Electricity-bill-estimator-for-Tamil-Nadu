import { DailyConsumptionPoint } from '../readings/cycle';
import { calculateBill } from '../tariff/engine';
import { forecastCycleBill, TN_MONTHLY_SEASONALITY } from './forecaster';

export interface BacktestHorizonReport {
  dayIntoCycle: number;
  sampleCount: number;
  modelMaeUnits: number;
  naiveMaeUnits: number;
  modelMaeBillInr: number;
  naiveMaeBillInr: number;
  interval80Coverage: number;
  thresholdAccuracy: number;
  falseAlarms: number;
  missedCrossings: number;
}

export interface BacktestSummary {
  historiesEvaluated: number;
  cyclesEvaluated: number;
  horizons: BacktestHorizonReport[];
  overall80Coverage: number;
  modelBeatsNaiveUnits: boolean;
}

export interface SyntheticHouseholdHistory {
  id: string;
  baseDailyKwh: number;
  dailyPoints: DailyConsumptionPoint[];
  cycles: Array<{
    startDate: string;
    endDate: string;
    daily: DailyConsumptionPoint[];
    actualTotalUnits: number;
    actualBillInr: number;
  }>;
}

/** Deterministic PRNG for reproducible 20-household backtest benchmarks */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function addDays(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function generateSyntheticHistories(count = 20): SyntheticHouseholdHistory[] {
  const rng = makeRng(20260510);
  const profiles = [
    3.2, 4.1, 5.0, 5.8, 6.4, 7.0, 7.3, 7.6, 8.0, 8.3,
    8.6, 9.0, 9.5, 10.2, 11.4, 12.8, 14.5, 6.8, 7.9, 8.4,
  ];
  const out: SyntheticHouseholdHistory[] = [];

  for (let h = 0; h < count; h += 1) {
    const baseDailyKwh = profiles[h % profiles.length];
    const startOrigin = '2025-05-01';
    const allDaily: DailyConsumptionPoint[] = [];

    // 8 bi-monthly cycles = 480 days
    for (let d = 0; d < 480; d += 1) {
      const date = addDays(startOrigin, d);
      const month = Number(date.slice(5, 7));
      const season = TN_MONTHLY_SEASONALITY[month] ?? 1.0;
      const noise = (rng() + rng() - 1) * (baseDailyKwh * 0.24);
      const kwh = Math.max(0.5, Math.round((baseDailyKwh * season + noise) * 100) / 100);
      allDaily.push({ date, kwh, daysCovered: 1 });
    }

    const cycles: SyntheticHouseholdHistory['cycles'] = [];
    for (let c = 0; c < 8; c += 1) {
      const slice = allDaily.slice(c * 60, (c + 1) * 60);
      const startDate = slice[0].date;
      const endDate = slice[slice.length - 1].date;
      const actualTotalUnits = Math.round(slice.reduce((acc, p) => acc + p.kwh, 0));
      const actualBillInr = calculateBill({
        totalUnits: actualTotalUnits,
        category: 'LT-IA',
        cycleStartDate: startDate,
        cycleEndDate: endDate,
      }).totalPayable;
      cycles.push({
        startDate,
        endDate,
        daily: slice,
        actualTotalUnits,
        actualBillInr,
      });
    }

    out.push({
      id: `hh-${h + 1}`,
      baseDailyKwh,
      dailyPoints: allDaily,
      cycles,
    });
  }

  return out;
}

export function runForecastBacktest(
  histories: SyntheticHouseholdHistory[] = generateSyntheticHistories(20),
  horizons: number[] = [10, 20, 30, 40, 50]
): BacktestSummary {
  const reports: BacktestHorizonReport[] = [];
  let totalCycles = 0;

  for (const day of horizons) {
    let modelErrUnits = 0;
    let naiveErrUnits = 0;
    let modelErrBill = 0;
    let naiveErrBill = 0;
    let covered = 0;
    let thresholdMatches = 0;
    let falseAlarms = 0;
    let missedCrossings = 0;
    let n = 0;

    for (const hh of histories) {
      // Evaluate cycles 2..7 so at least 2 prior cycles exist as history
      for (let cIdx = 2; cIdx < hh.cycles.length; cIdx += 1) {
        const cycle = hh.cycles[cIdx];
        const prefixHistory = hh.dailyPoints.slice(0, cIdx * 60 + day);
        const usedSoFar = cycle.daily
          .slice(0, day)
          .reduce((acc, p) => acc + p.kwh, 0);

        const fc = forecastCycleBill({
          unitsUsedSoFar: usedSoFar,
          elapsedDays: day,
          totalCycleDays: 60,
          cycleStartDate: cycle.startDate,
          cycleEndDate: cycle.endDate,
          category: 'LT-IA',
          dailyHistory: prefixHistory,
        });

        const naiveBill = calculateBill({
          totalUnits: fc.naiveLinearUnits,
          category: 'LT-IA',
          cycleStartDate: cycle.startDate,
          cycleEndDate: cycle.endDate,
        }).totalPayable;

        modelErrUnits += Math.abs(fc.medianUnits - cycle.actualTotalUnits);
        naiveErrUnits += Math.abs(fc.naiveLinearUnits - cycle.actualTotalUnits);
        modelErrBill += Math.abs(fc.medianBill - cycle.actualBillInr);
        naiveErrBill += Math.abs(naiveBill - cycle.actualBillInr);

        if (
          cycle.actualTotalUnits >= fc.low80Units &&
          cycle.actualTotalUnits <= fc.high80Units
        ) {
          covered += 1;
        }

        const actualCrossed = cycle.actualTotalUnits > 500;
        const predCrossed = fc.cliffCrossingProbability >= 0.5;
        if (actualCrossed === predCrossed) {
          thresholdMatches += 1;
        } else if (predCrossed && !actualCrossed) {
          falseAlarms += 1;
        } else if (!predCrossed && actualCrossed) {
          missedCrossings += 1;
        }

        n += 1;
      }
    }

    totalCycles = n;
    reports.push({
      dayIntoCycle: day,
      sampleCount: n,
      modelMaeUnits: Math.round((modelErrUnits / n) * 10) / 10,
      naiveMaeUnits: Math.round((naiveErrUnits / n) * 10) / 10,
      modelMaeBillInr: Math.round(modelErrBill / n),
      naiveMaeBillInr: Math.round(naiveErrBill / n),
      interval80Coverage: Math.round((covered / n) * 1000) / 10,
      thresholdAccuracy: Math.round((thresholdMatches / n) * 1000) / 10,
      falseAlarms,
      missedCrossings,
    });
  }

  const overall80Coverage =
    Math.round(
      (reports.reduce((a, r) => a + r.interval80Coverage, 0) / reports.length) * 10
    ) / 10;
  const avgModelMae =
    reports.reduce((a, r) => a + r.modelMaeUnits, 0) / reports.length;
  const avgNaiveMae =
    reports.reduce((a, r) => a + r.naiveMaeUnits, 0) / reports.length;

  return {
    historiesEvaluated: histories.length,
    cyclesEvaluated: totalCycles,
    horizons: reports,
    overall80Coverage,
    modelBeatsNaiveUnits: avgModelMae < avgNaiveMae,
  };
}
