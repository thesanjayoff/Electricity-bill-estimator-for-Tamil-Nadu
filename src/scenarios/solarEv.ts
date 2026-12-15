import { calculateBill } from '../tariff/engine';
import { TariffCategoryCode, TariffVersion } from '../tariff/types';

export const SOLAR_POLICY_DATA = {
  versionId: 'tn-solar-pmsuryaghar-2026',
  orderNumber: 'MNRE PM Surya Ghar CFA & TNERC Solar Net Metering Regulations',
  sourceUrl: 'https://www.tnerc.gov.in/',
  retrievalDate: '2026-12-15',
  /** Central Financial Assistance (INR) for residential grid-connected rooftop solar */
  pmSuryaGharSubsidyInr: {
    kw1: 30_000,
    kw2: 60_000,
    kw3PlusCap: 78_000,
  },
  /** Concessional domestic net-metering network charge (~20% of baseline per exported/settled kWh) */
  domesticNetworkChargePerKwh: 0.25,
  /** Approximate commercial net feed-in credit INR/kWh */
  commercialFeedInRateInr: 3.10,
  benchmarkInstalledCostPerKwInr: 55_000,
} as const;

export type TamilNaduDistrict =
  | 'Chennai'
  | 'Coimbatore'
  | 'Madurai'
  | 'Tiruchirappalli'
  | 'Salem'
  | 'Tirunelveli';

/** Annual kWh per kWp for unshaded south-facing crystalline PV in Tamil Nadu */
const DISTRICT_ANNUAL_YIELD_KWH_PER_KWP: Record<TamilNaduDistrict, number> = {
  Chennai: 1480,
  Coimbatore: 1560,
  Madurai: 1610,
  Tiruchirappalli: 1580,
  Salem: 1540,
  Tirunelveli: 1630,
};

export type RoofOrientation = 'south' | 'flat' | 'east_west' | 'north';

const ORIENTATION_FACTOR: Record<RoofOrientation, number> = {
  south: 1.0,
  flat: 0.96,
  east_west: 0.89,
  north: 0.78,
};

export interface SolarScenarioResult {
  estimatedBiMonthlyGenerationKwh: number;
  estimatedAnnualGenerationKwh: number;
  baselineBillBiMonthly: number;
  netBillBiMonthly: number;
  networkChargesInr: number;
  biMonthlySavingsInr: number;
  annualSavingsInr: number;
  estimatedGrossCostInr: number;
  pmSuryaGharSubsidyInr: number;
  estimatedNetCostInr: number;
  simplePaybackYears: number | null;
  policySourceOrder: string;
  policyRetrievalDate: string;
  disclaimerEn: string;
  disclaimerTa: string;
}

export function computePmSuryaGharSubsidy(
  capacityKw: number,
  category: TariffCategoryCode
): number {
  if (category !== 'LT-IA' || capacityKw <= 0) return 0;
  if (capacityKw <= 1) return Math.round(capacityKw * 30_000);
  if (capacityKw <= 2) return Math.round(30_000 + (capacityKw - 1) * 30_000);
  if (capacityKw <= 3) return Math.round(60_000 + (capacityKw - 2) * 18_000);
  return SOLAR_POLICY_DATA.pmSuryaGharSubsidyInr.kw3PlusCap;
}

export function estimateRooftopSolarScenario(params: {
  capacityKw: number;
  district: TamilNaduDistrict;
  orientation: RoofOrientation;
  shadingLossPct?: number;
  baselineBiMonthlyUnits: number;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  customTariffs?: TariffVersion[];
}): SolarScenarioResult {
  const category = params.category ?? 'LT-IA';
  const yieldPerKwp = DISTRICT_ANNUAL_YIELD_KWH_PER_KWP[params.district] ?? 1520;
  const orientFactor = ORIENTATION_FACTOR[params.orientation] ?? 1.0;
  const shadingFactor = Math.max(0.4, 1 - (params.shadingLossPct ?? 5) / 100);

  const estimatedAnnualGenerationKwh = Math.round(
    params.capacityKw * yieldPerKwp * orientFactor * shadingFactor
  );
  const estimatedBiMonthlyGenerationKwh = Math.round(estimatedAnnualGenerationKwh / 6);

  const baselineBill = calculateBill({
    totalUnits: params.baselineBiMonthlyUnits,
    category,
    connectedLoadKw: params.connectedLoadKw,
    customTariffs: params.customTariffs,
  }).totalPayable;

  let netBillBiMonthly = baselineBill;
  let networkChargesInr = 0;

  if (category === 'LT-IA') {
    const netUnits = Math.max(0, params.baselineBiMonthlyUnits - estimatedBiMonthlyGenerationKwh);
    const billOnNet = calculateBill({
      totalUnits: netUnits,
      category,
      connectedLoadKw: params.connectedLoadKw,
      customTariffs: params.customTariffs,
    }).totalPayable;
    networkChargesInr = Math.round(
      estimatedBiMonthlyGenerationKwh * SOLAR_POLICY_DATA.domesticNetworkChargePerKwh
    );
    netBillBiMonthly = billOnNet + networkChargesInr;
  } else {
    // Non-domestic net feed-in credit approximation
    const feedInCredit = Math.round(
      estimatedBiMonthlyGenerationKwh * SOLAR_POLICY_DATA.commercialFeedInRateInr
    );
    netBillBiMonthly = Math.max(0, baselineBill - feedInCredit);
  }

  const biMonthlySavingsInr = Math.max(0, baselineBill - netBillBiMonthly);
  const annualSavingsInr = biMonthlySavingsInr * 6;
  const estimatedGrossCostInr = Math.round(
    params.capacityKw * SOLAR_POLICY_DATA.benchmarkInstalledCostPerKwInr
  );
  const pmSuryaGharSubsidyInr = computePmSuryaGharSubsidy(params.capacityKw, category);
  const estimatedNetCostInr = Math.max(0, estimatedGrossCostInr - pmSuryaGharSubsidyInr);
  const simplePaybackYears =
    annualSavingsInr > 0
      ? Math.round((estimatedNetCostInr / annualSavingsInr) * 10) / 10
      : null;

  return {
    estimatedBiMonthlyGenerationKwh,
    estimatedAnnualGenerationKwh,
    baselineBillBiMonthly: baselineBill,
    netBillBiMonthly,
    networkChargesInr,
    biMonthlySavingsInr,
    annualSavingsInr,
    estimatedGrossCostInr,
    pmSuryaGharSubsidyInr,
    estimatedNetCostInr,
    simplePaybackYears,
    policySourceOrder: SOLAR_POLICY_DATA.orderNumber,
    policyRetrievalDate: SOLAR_POLICY_DATA.retrievalDate,
    disclaimerEn:
      'Estimate only based on typical Tamil Nadu solar irradiance and current PM Surya Ghar / TNERC net-metering rules. Policies and feeder limits change; obtain a formal quote from a TNPDCL/MNRE empanelled vendor.',
    disclaimerTa:
      'இது தமிழ்நாடு சூரிய ஒளி மதிப்பீடு மற்றும் தற்போதைய PM Surya Ghar / TNERC விதிகளின் அடிப்படையிலான கணிப்பு மட்டுமே. விதிகள் மாறக்கூடியவை; அங்கீகரிக்கப்பட்ட விற்பனையாளரிடம் நேரடி மதிப்பீடு பெறவும்.',
  };
}

export interface EvInverterImpactResult {
  evBiMonthlyKwh: number;
  inverterLossBiMonthlyKwh: number;
  totalAddedKwh: number;
  baselineBillInr: number;
  newBillInr: number;
  marginalBillIncreaseInr: number;
  crossedThreshold: boolean;
}

export function estimateEvAndInverterImpact(params: {
  baselineBiMonthlyUnits: number;
  evDailyKm: number;
  evWhPerKm?: number;
  chargerEfficiency?: number;
  inverterContinuousLossWatts?: number;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  customTariffs?: TariffVersion[];
}): EvInverterImpactResult {
  const whPerKm = params.evWhPerKm ?? 35; // e.g., ~35 Wh/km for e-scooter, ~150 Wh/km for EV car
  const eff = Math.max(0.7, Math.min(0.98, params.chargerEfficiency ?? 0.88));
  const evBiMonthlyKwh = Math.round(((params.evDailyKm * whPerKm) / eff / 1000) * 60 * 10) / 10;

  const invWatts = Math.max(0, params.inverterContinuousLossWatts ?? 0);
  const inverterLossBiMonthlyKwh = Math.round(((invWatts * 24) / 1000) * 60 * 10) / 10;

  const totalAddedKwh = Math.round((evBiMonthlyKwh + inverterLossBiMonthlyKwh) * 10) / 10;
  const cat = params.category ?? 'LT-IA';

  const base = calculateBill({
    totalUnits: params.baselineBiMonthlyUnits,
    category: cat,
    connectedLoadKw: params.connectedLoadKw,
    customTariffs: params.customTariffs,
  });
  const after = calculateBill({
    totalUnits: Math.round(params.baselineBiMonthlyUnits + totalAddedKwh),
    category: cat,
    connectedLoadKw: params.connectedLoadKw,
    customTariffs: params.customTariffs,
  });

  return {
    evBiMonthlyKwh,
    inverterLossBiMonthlyKwh,
    totalAddedKwh,
    baselineBillInr: base.totalPayable,
    newBillInr: after.totalPayable,
    marginalBillIncreaseInr: Math.max(0, after.totalPayable - base.totalPayable),
    crossedThreshold: after.freeUnitsApplied < base.freeUnitsApplied,
  };
}
