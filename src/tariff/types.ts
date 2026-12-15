export type TariffCategoryCode = 'LT-IA' | 'LT-V' | 'LT-IIIA-1' | 'LT-IIIA-2';

export type VerificationStatus = 'verified' | 'provisional' | 'unverified';

export interface TariffSlab {
  /** Inclusive lower unit bound (e.g. 1, 101, 201, 401...) */
  fromUnit: number;
  /** Inclusive upper unit bound, or null for unbounded top slab */
  toUnit: number | null;
  /** Rate in INR per unit (kWh) */
  ratePerUnit: number;
  /** Human-readable order clause reference */
  clauseRef?: string;
}

export interface TariffTierSchedule {
  /** Condition on total cycle consumption (e.g. <= 500 vs > 500) */
  maxUnitsInclusive: number | null;
  minUnitsExclusive?: number;
  label: string;
  tamilLabel: string;
  freeUnits: number;
  /** Regulator-approved slabs before GoTN subsidy */
  approvedSlabs: TariffSlab[];
  /** Consumer-payable slabs after GoTN subsidy */
  consumerSlabs: TariffSlab[];
}

export interface FixedChargeBand {
  minKw: number;
  maxKw: number | null;
  /** Bi-monthly fixed charge per kW in INR (0 for LT-IA domestic) */
  ratePerKwBiMonthly: number;
  /** Optional flat bi-monthly charge per service in INR */
  flatBiMonthly?: number;
  clauseRef?: string;
}

export interface OtherChargeRule {
  id: string;
  name: string;
  tamilName: string;
  type: 'per_unit' | 'percent_of_energy' | 'flat_bimonthly';
  value: number;
  clauseRef?: string;
}

export interface CategoryTariffRule {
  code: TariffCategoryCode;
  name: string;
  tamilName: string;
  description: string;
  tamilDescription: string;
  billingCycleDays: number;
  /** Schedules evaluated by total cycle consumption (pro-rated when cycle days differ) */
  schedules: TariffTierSchedule[];
  fixedChargeBands: FixedChargeBand[];
  otherCharges: OtherChargeRule[];
  rounding: 'nearest_rupee' | 'paise';
  prorateThresholdsWithDays: boolean;
  notes: string[];
}

export interface TariffVersion {
  id: string;
  versionLabel: string;
  orderNumber: string;
  orderDate: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  /** If an order was issued later and applied retrospectively from effectiveFrom */
  retrospectiveIssuedDate?: string;
  sourceUrl: string;
  retrievalDate: string;
  verificationStatus: VerificationStatus;
  conflictNotes?: string;
  changelogSummary: string;
  tamilChangelogSummary: string;
  categories: Record<TariffCategoryCode, CategoryTariffRule>;
}

export interface SlabLineItem {
  fromUnit: number;
  toUnit: number;
  unitsInSlab: number;
  approvedRate: number;
  consumerRate: number;
  approvedAmount: number;
  consumerAmount: number;
  subsidyAmount: number;
  isFreeSlab: boolean;
}

export interface BillSegmentResult {
  tariffVersionId: string;
  orderNumber: string;
  segmentFrom: string;
  segmentTo: string;
  days: number;
  proratedUnits: number;
  scheduleLabel: string;
  tamilScheduleLabel: string;
  freeUnitsApplied: number;
  slabLines: SlabLineItem[];
  approvedEnergyCharge: number;
  consumerEnergyCharge: number;
  subsidyAbsorbed: number;
  fixedCharge: number;
  otherChargesTotal: number;
  subtotalUnrounded: number;
  roundingAdjustment: number;
  totalPayable: number;
}

export interface BillCalculationResult {
  category: TariffCategoryCode;
  totalUnits: number;
  connectedLoadKw: number;
  cycleDays: number;
  cycleStartDate?: string;
  cycleEndDate?: string;
  wasSplitAcrossPolicyChange: boolean;
  segments: BillSegmentResult[];
  /** Aggregated totals */
  freeUnitsApplied: number;
  approvedEnergyCharge: number;
  consumerEnergyCharge: number;
  subsidyAbsorbed: number;
  fixedCharge: number;
  otherChargesTotal: number;
  roundingAdjustment: number;
  totalPayable: number;
  /** Provenance from primary / latest segment tariff */
  primaryTariff: {
    id: string;
    orderNumber: string;
    orderDate: string;
    retrievalDate: string;
    verificationStatus: VerificationStatus;
    sourceUrl: string;
    conflictNotes?: string;
  };
  explanationSteps: string[];
  tamilExplanationSteps: string[];
}
