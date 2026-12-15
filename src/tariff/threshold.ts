import { calculateBill } from './engine';
import { TariffCategoryCode, TariffVersion } from './types';

export interface ThresholdStepInfo {
  thresholdUnits: number;
  billAtThreshold: number;
  billOneUnitAbove: number;
  cliffJumpInr: number;
  freeUnitsAtThreshold: number;
  freeUnitsAbove: number;
  unitsRemaining: number;
  maxDailyPaceToStayBelow: number | null;
  isMajorCliff: boolean;
}

export interface ThresholdAnalysisResult {
  currentUnits: number;
  remainingDays: number;
  thresholds: ThresholdStepInfo[];
  nextThreshold: ThresholdStepInfo | null;
  majorCliff: ThresholdStepInfo | null;
}

const CATEGORY_THRESHOLDS: Record<TariffCategoryCode, number[]> = {
  'LT-IA': [200, 400, 500, 600, 800, 1000],
  'LT-V': [100],
  'LT-IIIA-1': [500],
  'LT-IIIA-2': [1000],
};

export function analyzeThresholds(params: {
  currentUnits: number;
  elapsedDays: number;
  totalCycleDays?: number;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  cycleStartDate?: string;
  cycleEndDate?: string;
  customTariffs?: TariffVersion[];
}): ThresholdAnalysisResult {
  const category = params.category ?? 'LT-IA';
  const totalDays = Math.max(1, params.totalCycleDays ?? 60);
  const remainingDays = Math.max(0, totalDays - Math.max(0, params.elapsedDays));
  const candidatePoints = CATEGORY_THRESHOLDS[category] ?? [500];

  const thresholds: ThresholdStepInfo[] = candidatePoints.map((pt) => {
    const atPt = calculateBill({
      totalUnits: pt,
      category,
      connectedLoadKw: params.connectedLoadKw,
      cycleDays: totalDays,
      cycleStartDate: params.cycleStartDate,
      cycleEndDate: params.cycleEndDate,
      customTariffs: params.customTariffs,
    });
    const abovePt = calculateBill({
      totalUnits: pt + 1,
      category,
      connectedLoadKw: params.connectedLoadKw,
      cycleDays: totalDays,
      cycleStartDate: params.cycleStartDate,
      cycleEndDate: params.cycleEndDate,
      customTariffs: params.customTariffs,
    });
    const cliffJumpInr = abovePt.totalPayable - atPt.totalPayable;
    const unitsRemaining = Math.max(0, pt - params.currentUnits);
    const maxDailyPaceToStayBelow =
      remainingDays > 0 && params.currentUnits <= pt
        ? Math.round((unitsRemaining / remainingDays) * 100) / 100
        : null;

    return {
      thresholdUnits: pt,
      billAtThreshold: atPt.totalPayable,
      billOneUnitAbove: abovePt.totalPayable,
      cliffJumpInr,
      freeUnitsAtThreshold: atPt.freeUnitsApplied,
      freeUnitsAbove: abovePt.freeUnitsApplied,
      unitsRemaining,
      maxDailyPaceToStayBelow,
      isMajorCliff:
        abovePt.freeUnitsApplied < atPt.freeUnitsApplied || cliffJumpInr >= 100,
    };
  });

  const nextThreshold =
    thresholds.find((t) => t.thresholdUnits >= params.currentUnits) ?? null;
  const majorCliff =
    thresholds.find((t) => t.isMajorCliff && t.thresholdUnits >= params.currentUnits) ??
    thresholds.find((t) => t.isMajorCliff) ??
    null;

  return {
    currentUnits: params.currentUnits,
    remainingDays,
    thresholds,
    nextThreshold,
    majorCliff,
  };
}
