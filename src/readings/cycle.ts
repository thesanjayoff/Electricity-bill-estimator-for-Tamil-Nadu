export interface MeterReading {
  id: string;
  connectionId: string;
  valueKwh: number;
  timestampIso: string;
  source: 'manual' | 'voice' | 'photo' | 'monitor';
  isMeterReplacement?: boolean;
  isMeterRollover?: boolean;
  /** Rollover modulus e.g. 100000 for 5-digit mechanical meters */
  rolloverMax?: number;
  /** Final reading on old meter before replacement */
  oldMeterFinalKwh?: number;
  photoDataUrl?: string;
  notes?: string;
}

export interface PlausibilityCheckResult {
  ok: boolean;
  warnings: Array<{
    code: 'LOWER_THAN_PREVIOUS' | 'LARGE_JUMP' | 'NEGATIVE_VALUE' | 'FUTURE_DATE';
    messageEn: string;
    messageTa: string;
    suggestedAction?: 'check_typo' | 'mark_rollover' | 'mark_replacement';
  }>;
}

export interface DailyConsumptionPoint {
  date: string;
  kwh: number;
  daysCovered: number;
}

export interface CycleDetectionResult {
  cycleStartDate: string;
  expectedNextReadingDate: string;
  cycleLengthDays: number;
  elapsedDays: number;
  daysRemaining: number;
  unitsUsedInCycle: number;
  startReadingKwh: number;
  latestReadingKwh: number;
  currentDailyPace: number;
  wasManualOverride: boolean;
}

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function daysBetweenIso(startIso: string, endIso: string): number {
  const s = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const e = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((e - s) / 86_400_000));
}

export function sortReadingsChronologically(readings: MeterReading[]): MeterReading[] {
  return [...readings].sort((a, b) => a.timestampIso.localeCompare(b.timestampIso));
}

export function deltaBetweenReadings(prev: MeterReading, next: MeterReading): number {
  if (next.isMeterReplacement) {
    const tailOnOld =
      next.oldMeterFinalKwh !== undefined && next.oldMeterFinalKwh >= prev.valueKwh
        ? next.oldMeterFinalKwh - prev.valueKwh
        : 0;
    return Math.max(0, tailOnOld + next.valueKwh);
  }
  if (next.isMeterRollover || next.valueKwh < prev.valueKwh) {
    if (next.isMeterRollover) {
      const mod = next.rolloverMax ?? 100_000;
      return Math.max(0, mod - prev.valueKwh + next.valueKwh);
    }
    return 0;
  }
  return Math.round((next.valueKwh - prev.valueKwh) * 100) / 100;
}

export function validateReadingPlausibility(
  candidate: Omit<MeterReading, 'id'>,
  existingReadings: MeterReading[],
  nowIso: string = new Date().toISOString()
): PlausibilityCheckResult {
  const warnings: PlausibilityCheckResult['warnings'] = [];

  if (candidate.valueKwh < 0 || Number.isNaN(candidate.valueKwh)) {
    warnings.push({
      code: 'NEGATIVE_VALUE',
      messageEn: 'Meter reading cannot be negative.',
      messageTa: 'மீட்டர் அளவு பூஜ்ஜியத்திற்கும் குறைவாக இருக்க முடியாது.',
      suggestedAction: 'check_typo',
    });
  }

  if (candidate.timestampIso.slice(0, 10) > nowIso.slice(0, 10)) {
    warnings.push({
      code: 'FUTURE_DATE',
      messageEn: 'Reading date is in the future.',
      messageTa: 'மீட்டர் பதிவு தேதி எதிர்காலத்தில் உள்ளது.',
      suggestedAction: 'check_typo',
    });
  }

  const sorted = sortReadingsChronologically(existingReadings).filter(
    (r) => r.timestampIso <= candidate.timestampIso
  );
  const prev = sorted[sorted.length - 1];

  if (prev) {
    if (
      candidate.valueKwh < prev.valueKwh &&
      !candidate.isMeterRollover &&
      !candidate.isMeterReplacement
    ) {
      warnings.push({
        code: 'LOWER_THAN_PREVIOUS',
        messageEn: `Reading (${candidate.valueKwh}) is lower than previous reading (${prev.valueKwh} on ${prev.timestampIso.slice(0, 10)}). Confirm if there was a typo, meter rollover, or meter replacement.`,
        messageTa: `புதிய அளவு (${candidate.valueKwh}) முந்தைய அளவை (${prev.valueKwh}) விடக் குறைவாக உள்ளது. தட்டச்சு பிழையா, மீட்டர் சுழற்சியா அல்லது மீட்டர் மாற்றமா என உறுதிப்படுத்தவும்.`,
        suggestedAction: 'mark_replacement',
      });
    } else {
      const delta = deltaBetweenReadings(prev, { ...candidate, id: 'temp' });
      const days = Math.max(1, daysBetweenIso(prev.timestampIso, candidate.timestampIso));
      const dailyRate = delta / days;
      if (dailyRate > 65) {
        warnings.push({
          code: 'LARGE_JUMP',
          messageEn: `Unusually large jump of ${delta.toFixed(1)} kWh over ${days} day(s) (${dailyRate.toFixed(1)} kWh/day). Please verify the digits.`,
          messageTa: `${days} நாட்களில் ${delta.toFixed(1)} யூனிட் (${dailyRate.toFixed(1)} kWh/நாள்) மிக அதிக உயர்வு தெரிகிறது. எண்களைச் சரிபார்க்கவும்.`,
          suggestedAction: 'check_typo',
        });
      }
    }
  }

  return {
    ok: warnings.length === 0,
    warnings,
  };
}

export function computeDailyConsumption(
  readings: MeterReading[]
): DailyConsumptionPoint[] {
  const sorted = sortReadingsChronologically(readings);
  if (sorted.length < 2) return [];

  const dailyMap = new Map<string, number>();

  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const delta = deltaBetweenReadings(prev, curr);
    const spanDays = Math.max(1, daysBetweenIso(prev.timestampIso, curr.timestampIso));
    const perDay = delta / spanDays;

    for (let d = 1; d <= spanDays; d += 1) {
      const dayIso = addDaysIso(prev.timestampIso.slice(0, 10), d);
      dailyMap.set(dayIso, (dailyMap.get(dayIso) ?? 0) + perDay);
    }
  }

  return Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, kwh]) => ({
      date,
      kwh: Math.round(kwh * 100) / 100,
      daysCovered: 1,
    }));
}

export function detectBillingCycle(params: {
  readings: MeterReading[];
  lastBillDate?: string;
  typicalCycleDays?: number;
  manualNextReadingDate?: string;
  referenceDateIso?: string;
}): CycleDetectionResult {
  const sorted = sortReadingsChronologically(params.readings);
  const typicalDays = params.typicalCycleDays ?? 60;
  const refDay = (params.referenceDateIso ?? new Date().toISOString()).slice(0, 10);

  if (sorted.length === 0) {
    const start = params.lastBillDate?.slice(0, 10) ?? refDay;
    const next = params.manualNextReadingDate?.slice(0, 10) ?? addDaysIso(start, typicalDays);
    const len = Math.max(1, daysBetweenIso(start, next));
    return {
      cycleStartDate: start,
      expectedNextReadingDate: next,
      cycleLengthDays: len,
      elapsedDays: Math.max(0, daysBetweenIso(start, refDay)),
      daysRemaining: Math.max(0, daysBetweenIso(refDay, next)),
      unitsUsedInCycle: 0,
      startReadingKwh: 0,
      latestReadingKwh: 0,
      currentDailyPace: 0,
      wasManualOverride: Boolean(params.manualNextReadingDate),
    };
  }

  let cycleStartDate = params.lastBillDate?.slice(0, 10);
  if (!cycleStartDate) {
    // Infer cycle start by stepping backward in ~typicalDays intervals from latest reading
    const latestDay = sorted[sorted.length - 1].timestampIso.slice(0, 10);
    const earliestDay = sorted[0].timestampIso.slice(0, 10);
    const totalSpan = daysBetweenIso(earliestDay, latestDay);
    const completedCycles = Math.floor(totalSpan / typicalDays);
    cycleStartDate = addDaysIso(earliestDay, completedCycles * typicalDays);
  }

  const expectedNextReadingDate =
    params.manualNextReadingDate?.slice(0, 10) ?? addDaysIso(cycleStartDate, typicalDays);
  const cycleLengthDays = Math.max(1, daysBetweenIso(cycleStartDate, expectedNextReadingDate));

  // Find reading closest to cycleStartDate (at or just before/after)
  let anchorReading = sorted[0];
  for (const r of sorted) {
    if (r.timestampIso.slice(0, 10) <= cycleStartDate) {
      anchorReading = r;
    }
  }
  // If anchor is older than cycleStartDate and there is a reading on/after cycleStartDate, interpolate
  const afterStart = sorted.find((r) => r.timestampIso.slice(0, 10) > cycleStartDate);
  let startReadingKwh = anchorReading.valueKwh;
  if (
    afterStart &&
    anchorReading.timestampIso.slice(0, 10) < cycleStartDate &&
    !afterStart.isMeterReplacement &&
    !afterStart.isMeterRollover
  ) {
    const gap = Math.max(1, daysBetweenIso(anchorReading.timestampIso, afterStart.timestampIso));
    const offset = daysBetweenIso(anchorReading.timestampIso, cycleStartDate);
    startReadingKwh =
      anchorReading.valueKwh +
      ((afterStart.valueKwh - anchorReading.valueKwh) * offset) / gap;
  }

  const latest = sorted[sorted.length - 1];
  let unitsUsedInCycle = 0;
  if (latest.timestampIso.slice(0, 10) > cycleStartDate) {
    const inCycleReadings = [
      { ...anchorReading, valueKwh: startReadingKwh, timestampIso: `${cycleStartDate}T00:00:00Z` },
      ...sorted.filter((r) => r.timestampIso.slice(0, 10) > cycleStartDate),
    ];
    for (let i = 1; i < inCycleReadings.length; i += 1) {
      unitsUsedInCycle += deltaBetweenReadings(inCycleReadings[i - 1], inCycleReadings[i]);
    }
  }

  unitsUsedInCycle = Math.max(0, Math.round(unitsUsedInCycle * 10) / 10);
  const elapsedDays = Math.max(1, daysBetweenIso(cycleStartDate, latest.timestampIso));
  const daysRemaining = Math.max(0, daysBetweenIso(latest.timestampIso, expectedNextReadingDate));
  const currentDailyPace = Math.round((unitsUsedInCycle / elapsedDays) * 100) / 100;

  return {
    cycleStartDate,
    expectedNextReadingDate,
    cycleLengthDays,
    elapsedDays,
    daysRemaining,
    unitsUsedInCycle,
    startReadingKwh: Math.round(startReadingKwh * 10) / 10,
    latestReadingKwh: latest.valueKwh,
    currentDailyPace,
    wasManualOverride: Boolean(params.manualNextReadingDate),
  };
}
