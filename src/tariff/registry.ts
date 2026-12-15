import { APP_CONFIG } from '../config/app';
import { TariffVersion } from './types';
import to2022 from '../data/tariffs/2022-09-10_tnerc-to7-2022.json';
import cpi2023 from '../data/tariffs/2023-07-01_tnerc-cpi-2023.json';
import cpi2024 from '../data/tariffs/2024-07-01_tnerc-cpi-2024.json';
import cpi2025 from '../data/tariffs/2025-07-01_tnerc-cpi-2025.json';
import go50_2026 from '../data/tariffs/2026-05-10_gotn-go50-2026.json';
import cpi2026 from '../data/tariffs/2026-07-01_tnerc-cpi-2026.json';

export const BUILTIN_TARIFF_VERSIONS: TariffVersion[] = [
  to2022 as TariffVersion,
  cpi2023 as TariffVersion,
  cpi2024 as TariffVersion,
  cpi2025 as TariffVersion,
  go50_2026 as TariffVersion,
  cpi2026 as TariffVersion,
];

export function sortTariffVersions(versions: TariffVersion[]): TariffVersion[] {
  return [...versions].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

export function getLatestTariff(versions: TariffVersion[] = BUILTIN_TARIFF_VERSIONS): TariffVersion {
  const sorted = sortTariffVersions(versions);
  return sorted[sorted.length - 1];
}

export function getTariffById(
  id: string,
  versions: TariffVersion[] = BUILTIN_TARIFF_VERSIONS
): TariffVersion | undefined {
  return versions.find((v) => v.id === id);
}

export function getTariffForDate(
  isoDate: string,
  versions: TariffVersion[] = BUILTIN_TARIFF_VERSIONS
): TariffVersion {
  const day = isoDate.slice(0, 10);
  const sorted = sortTariffVersions(versions);
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const v = sorted[i];
    if (day >= v.effectiveFrom && (!v.effectiveTo || day <= v.effectiveTo)) {
      return v;
    }
  }
  if (day < sorted[0].effectiveFrom) {
    return sorted[0];
  }
  return sorted[sorted.length - 1];
}

export interface TariffPeriodSegment {
  tariff: TariffVersion;
  from: string;
  to: string;
  days: number;
}

export function diffDaysInclusive(startIso: string, endIso: string): number {
  const start = new Date(`${startIso.slice(0, 10)}T00:00:00Z`).getTime();
  const end = new Date(`${endIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

function addDaysIso(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function getTariffsSpanningPeriod(
  startIso: string,
  endIso: string,
  versions: TariffVersion[] = BUILTIN_TARIFF_VERSIONS
): TariffPeriodSegment[] {
  const startDay = startIso.slice(0, 10);
  const endDay = endIso.slice(0, 10);
  if (endDay < startDay) {
    const t = getTariffForDate(endDay, versions);
    return [{ tariff: t, from: startDay, to: startDay, days: 1 }];
  }

  const sorted = sortTariffVersions(versions);
  const segments: TariffPeriodSegment[] = [];
  let cursor = startDay;

  while (cursor <= endDay) {
    const active = getTariffForDate(cursor, sorted);
    let segEnd = endDay;
    if (active.effectiveTo && active.effectiveTo < segEnd) {
      segEnd = active.effectiveTo;
    }
    // Check if a newer tariff begins inside [cursor, segEnd]
    for (const candidate of sorted) {
      if (candidate.effectiveFrom > cursor && candidate.effectiveFrom <= segEnd) {
        const dayBefore = addDaysIso(candidate.effectiveFrom, -1);
        if (dayBefore >= cursor && dayBefore < segEnd) {
          segEnd = dayBefore;
        }
      }
    }
    const days = diffDaysInclusive(cursor, segEnd);
    segments.push({ tariff: active, from: cursor, to: segEnd, days });
    cursor = addDaysIso(segEnd, 1);
  }

  return segments;
}

export function getTariffStaleness(
  tariff: TariffVersion,
  referenceDateIso: string = new Date().toISOString().slice(0, 10),
  limitDays: number = APP_CONFIG.tariffStalenessLimitDays
): { ageDays: number; isStale: boolean; limitDays: number } {
  const retrieved = new Date(`${tariff.retrievalDate.slice(0, 10)}T00:00:00Z`).getTime();
  const ref = new Date(`${referenceDateIso.slice(0, 10)}T00:00:00Z`).getTime();
  const ageDays = Math.max(0, Math.floor((ref - retrieved) / 86_400_000));
  return {
    ageDays,
    isStale: ageDays > limitDays,
    limitDays,
  };
}
