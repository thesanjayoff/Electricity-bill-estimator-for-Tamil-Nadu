import { DailyConsumptionPoint } from '../readings/cycle';

export interface SamePeriodComparison {
  currentUnits: number;
  lastYearUnits: number;
  percentChange: number | null;
  anomalyAlertEn: string | null;
  anomalyAlertTa: string | null;
}

function shiftYearIso(iso: string, deltaYears: number): string {
  const year = Number(iso.slice(0, 4)) + deltaYears;
  return `${year}${iso.slice(4, 10)}`;
}

export function compareSamePeriodLastYear(
  dailyPoints: DailyConsumptionPoint[],
  currentStartIso: string,
  currentEndIso: string
): SamePeriodComparison {
  const curStart = currentStartIso.slice(0, 10);
  const curEnd = currentEndIso.slice(0, 10);
  const prevStart = shiftYearIso(curStart, -1);
  const prevEnd = shiftYearIso(curEnd, -1);

  let currentUnits = 0;
  let lastYearUnits = 0;

  for (const pt of dailyPoints) {
    if (pt.date >= curStart && pt.date <= curEnd) {
      currentUnits += pt.kwh;
    } else if (pt.date >= prevStart && pt.date <= prevEnd) {
      lastYearUnits += pt.kwh;
    }
  }

  currentUnits = Math.round(currentUnits * 10) / 10;
  lastYearUnits = Math.round(lastYearUnits * 10) / 10;

  if (lastYearUnits <= 0) {
    return {
      currentUnits,
      lastYearUnits: 0,
      percentChange: null,
      anomalyAlertEn: null,
      anomalyAlertTa: null,
    };
  }

  const pct = Math.round(((currentUnits - lastYearUnits) / lastYearUnits) * 100);
  const anomalyAlertEn =
    pct >= 20
      ? `This cycle is ${pct}% higher than the same period last year (${currentUnits} vs ${lastYearUnits} kWh).`
      : null;
  const anomalyAlertTa =
    pct >= 20
      ? `இந்த சுழற்சி கடந்த ஆண்டின் இதே காலத்தை விட ${pct}% அதிகமாக உள்ளது (${currentUnits} vs ${lastYearUnits} kWh).`
      : null;

  return {
    currentUnits,
    lastYearUnits,
    percentChange: pct,
    anomalyAlertEn,
    anomalyAlertTa,
  };
}

export interface HeatmapCell {
  date: string;
  kwh: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export function buildUsageHeatmap(
  dailyPoints: DailyConsumptionPoint[],
  maxCells = 84
): HeatmapCell[] {
  const slice = dailyPoints.slice(-maxCells);
  if (slice.length === 0) return [];
  const maxVal = Math.max(1, ...slice.map((p) => p.kwh));

  return slice.map((pt) => {
    const ratio = pt.kwh / maxVal;
    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (pt.kwh > 0) {
      if (ratio >= 0.8) level = 4;
      else if (ratio >= 0.55) level = 3;
      else if (ratio >= 0.3) level = 2;
      else level = 1;
    }
    return { date: pt.date, kwh: pt.kwh, level };
  });
}
