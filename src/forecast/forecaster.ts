import { DailyConsumptionPoint } from '../readings/cycle';
import { calculateBill } from '../tariff/engine';
import { analyzeThresholds } from '../tariff/threshold';
import { TariffCategoryCode, TariffVersion } from '../tariff/types';

/**
 * Tamil Nadu residential seasonal demand multipliers by month (1=Jan .. 12=Dec).
 * Reflects hotter summer AC/fan load in Apr-Jun and cooler northeast monsoon in Nov-Dec.
 */
export const TN_MONTHLY_SEASONALITY: Record<number, number> = {
  1: 0.90,
  2: 0.94,
  3: 1.04,
  4: 1.22,
  5: 1.30,
  6: 1.18,
  7: 1.06,
  8: 1.05,
  9: 1.02,
  10: 0.95,
  11: 0.88,
  12: 0.87,
};

export interface ForecastInput {
  unitsUsedSoFar: number;
  elapsedDays: number;
  totalCycleDays: number;
  cycleStartDate: string;
  cycleEndDate: string;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  dailyHistory?: DailyConsumptionPoint[];
  /** Optional scheduled appliance delta (e.g. +3.5 kWh/day for planned summer AC) */
  scheduledDailyDeltaKwh?: number;
  customTariffs?: TariffVersion[];
}

export interface ForecastResult {
  medianUnits: number;
  low80Units: number;
  high80Units: number;
  naiveLinearUnits: number;
  medianBill: number;
  low80Bill: number;
  high80Bill: number;
  sigmaUnits: number;
  /** Probability (0..1) of crossing the primary tariff cliff (e.g., 500 units for LT-IA) */
  cliffThresholdUnits: number | null;
  cliffCrossingProbability: number;
  cliffRupeeImpact: number;
  dailyCutToStayUnder: number | null;
  calmWarningEn: string | null;
  calmWarningTa: string | null;
}

function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const prob =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - prob : prob;
}

function monthSeasonalityForDate(isoDate: string): number {
  const month = Number(isoDate.slice(5, 7)) || 1;
  return TN_MONTHLY_SEASONALITY[month] ?? 1.0;
}

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function averageSeasonalityOverSpan(startIso: string, days: number): number {
  if (days <= 0) return monthSeasonalityForDate(startIso);
  let sum = 0;
  for (let d = 0; d < days; d += 1) {
    sum += monthSeasonalityForDate(addDaysIso(startIso, d));
  }
  return sum / days;
}

export function forecastCycleBill(input: ForecastInput): ForecastResult {
  const category = input.category ?? 'LT-IA';
  const connectedLoadKw = input.connectedLoadKw ?? 2;
  const elapsed = Math.max(1, input.elapsedDays);
  const totalDays = Math.max(elapsed, input.totalCycleDays);
  const remainingDays = Math.max(0, totalDays - elapsed);

  const inCyclePace = Math.max(0, input.unitsUsedSoFar) / elapsed;
  const naiveLinearUnits = Math.round(inCyclePace * totalDays);

  // Estimate deseasonalized baseline & daily volatility from history if available
  const history = input.dailyHistory ?? [];
  let histDeseasonalizedDaily = inCyclePace / Math.max(0.5, averageSeasonalityOverSpan(input.cycleStartDate, elapsed));
  let dailyStd = Math.max(0.8, inCyclePace * 0.24);

  if (history.length >= 14) {
    const recent = history.slice(-180);
    const deseasonalized = recent.map(
      (pt) => pt.kwh / Math.max(0.5, monthSeasonalityForDate(pt.date))
    );
    const mean = deseasonalized.reduce((a, b) => a + b, 0) / deseasonalized.length;
    const variance =
      deseasonalized.reduce((a, b) => a + (b - mean) ** 2, 0) / deseasonalized.length;
    histDeseasonalizedDaily = mean;
    dailyStd = Math.max(0.65, Math.sqrt(variance));
  }

  const elapsedSeason = averageSeasonalityOverSpan(input.cycleStartDate, elapsed);
  const remainingStart = addDaysIso(input.cycleStartDate, elapsed);
  const remainingSeason =
    remainingDays > 0
      ? averageSeasonalityOverSpan(remainingStart, remainingDays)
      : elapsedSeason;

  const inCycleDeseasonalized = inCyclePace / Math.max(0.5, elapsedSeason);
  // Shrink early-cycle pace toward historical baseline; by day 40+, in-cycle pace dominates
  const inCycleWeight = elapsed / (elapsed + 12);
  const blendedBaseDaily =
    inCycleWeight * inCycleDeseasonalized + (1 - inCycleWeight) * histDeseasonalizedDaily;

  const expectedRemainingPace =
    blendedBaseDaily * remainingSeason + (input.scheduledDailyDeltaKwh ?? 0);
  const expectedRemainingUnits = Math.max(0, expectedRemainingPace * remainingDays);
  const medianUnits = Math.round(input.unitsUsedSoFar + expectedRemainingUnits);

  // Uncertainty combines remaining-day variance + pace estimation error
  const sigmaRemaining =
    remainingDays > 0
      ? Math.sqrt(
          remainingDays * dailyStd * dailyStd +
            (remainingDays * dailyStd * 0.35) ** 2 / Math.max(1, elapsed / 7)
        )
      : 0;
  const sigmaUnits = Math.round(sigmaRemaining * 10) / 10;

  // 80% prediction interval -> z = 1.2816
  const z80 = 1.2816;
  const low80Units = Math.max(
    Math.round(input.unitsUsedSoFar),
    Math.round(medianUnits - z80 * sigmaUnits)
  );
  const high80Units = Math.max(
    medianUnits,
    Math.round(medianUnits + z80 * sigmaUnits)
  );

  const calc = (u: number) =>
    calculateBill({
      totalUnits: u,
      category,
      connectedLoadKw,
      cycleDays: totalDays,
      cycleStartDate: input.cycleStartDate,
      cycleEndDate: input.cycleEndDate,
      customTariffs: input.customTariffs,
    }).totalPayable;

  const low80Bill = calc(low80Units);
  const medianBill = calc(medianUnits);
  const high80Bill = calc(high80Units);

  const thresholds = analyzeThresholds({
    currentUnits: input.unitsUsedSoFar,
    elapsedDays: elapsed,
    totalCycleDays: totalDays,
    category,
    connectedLoadKw,
    cycleStartDate: input.cycleStartDate,
    cycleEndDate: input.cycleEndDate,
    customTariffs: input.customTariffs,
  });

  const cliff = thresholds.majorCliff;
  let cliffCrossingProbability = 0;
  let cliffRupeeImpact = 0;
  let dailyCutToStayUnder: number | null = null;
  let calmWarningEn: string | null = null;
  let calmWarningTa: string | null = null;

  if (cliff) {
    cliffRupeeImpact = cliff.cliffJumpInr;
    if (input.unitsUsedSoFar > cliff.thresholdUnits) {
      cliffCrossingProbability = 1;
    } else if (sigmaUnits <= 0.1) {
      cliffCrossingProbability = medianUnits > cliff.thresholdUnits ? 1 : 0;
    } else {
      const z = (cliff.thresholdUnits + 0.5 - medianUnits) / sigmaUnits;
      cliffCrossingProbability = Math.round((1 - normalCdf(z)) * 1000) / 1000;
    }

    if (remainingDays > 0 && input.unitsUsedSoFar <= cliff.thresholdUnits) {
      const maxRemainingPace = (cliff.thresholdUnits - input.unitsUsedSoFar) / remainingDays;
      const cut = Math.max(0, expectedRemainingPace - maxRemainingPace);
      dailyCutToStayUnder = Math.round(cut * 100) / 100;
    }

    if (cliffCrossingProbability >= 0.25 && input.unitsUsedSoFar <= cliff.thresholdUnits) {
      const pct = Math.round(cliffCrossingProbability * 100);
      const cutStr = dailyCutToStayUnder !== null ? dailyCutToStayUnder.toFixed(1) : '0.5';
      calmWarningEn = `At your recent pace (${expectedRemainingPace.toFixed(1)} kWh/day), there is a ${pct}% chance of crossing ${cliff.thresholdUnits} units, adding about ₹${cliffRupeeImpact} to the bill. Trimming ~${cutStr} kWh/day keeps you below ${cliff.thresholdUnits} units.`;
      calmWarningTa = `தற்போதைய வேகத்தில் (${expectedRemainingPace.toFixed(1)} kWh/நாள்), ${cliff.thresholdUnits} யூனிட்டைத் தாண்டும் வாய்ப்பு ${pct}% உள்ளது (+₹${cliffRupeeImpact}). தினமும் ~${cutStr} kWh குறைத்தால் ${cliff.thresholdUnits} யூனிட்டுக்குள் இருக்கலாம்.`;
    }
  }

  return {
    medianUnits,
    low80Units,
    high80Units,
    naiveLinearUnits,
    medianBill,
    low80Bill,
    high80Bill,
    sigmaUnits,
    cliffThresholdUnits: cliff ? cliff.thresholdUnits : null,
    cliffCrossingProbability,
    cliffRupeeImpact,
    dailyCutToStayUnder,
    calmWarningEn,
    calmWarningTa,
  };
}
