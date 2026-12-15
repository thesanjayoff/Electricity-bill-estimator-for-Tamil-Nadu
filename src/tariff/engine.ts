import {
  BUILTIN_TARIFF_VERSIONS,
  getLatestTariff,
  getTariffById,
  getTariffsSpanningPeriod,
} from './registry';
import {
  BillCalculationResult,
  BillSegmentResult,
  CategoryTariffRule,
  SlabLineItem,
  TariffCategoryCode,
  TariffSlab,
  TariffTierSchedule,
  TariffVersion,
} from './types';

export interface CalculateBillInput {
  totalUnits: number;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  cycleDays?: number;
  cycleStartDate?: string;
  cycleEndDate?: string;
  forceTariffVersionId?: string;
  customTariffs?: TariffVersion[];
  /**
   * 'auto' (default): pro-rate thresholds when cycleDays differs from billingCycleDays by > 5 days
   * or when splitting across a mid-cycle policy change.
   */
  prorateMode?: 'auto' | 'always' | 'never';
}

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

function scaleSlab(slab: TariffSlab, factor: number): TariffSlab {
  if (Math.abs(factor - 1) < 1e-6) return slab;
  const fromUnit = slab.fromUnit === 1 ? 1 : Math.round((slab.fromUnit - 1) * factor) + 1;
  const toUnit = slab.toUnit === null ? null : Math.max(fromUnit, Math.round(slab.toUnit * factor));
  return {
    ...slab,
    fromUnit,
    toUnit,
  };
}

function selectSchedule(
  rule: CategoryTariffRule,
  units: number,
  thresholdScale: number
): TariffTierSchedule {
  for (const sched of rule.schedules) {
    const scaledMax =
      sched.maxUnitsInclusive === null
        ? null
        : Math.round(sched.maxUnitsInclusive * thresholdScale);
    const scaledMinExcl =
      sched.minUnitsExclusive === undefined
        ? undefined
        : Math.round(sched.minUnitsExclusive * thresholdScale);
    const matchesMax = scaledMax === null || units <= scaledMax;
    const matchesMin = scaledMinExcl === undefined || units > scaledMinExcl;
    if (matchesMax && matchesMin) {
      return sched;
    }
  }
  return rule.schedules[rule.schedules.length - 1];
}

function lookupApprovedRateAtUnit(approvedSlabs: TariffSlab[], unitNumber: number): number {
  for (const s of approvedSlabs) {
    if (unitNumber >= s.fromUnit && (s.toUnit === null || unitNumber <= s.toUnit)) {
      return s.ratePerUnit;
    }
  }
  return approvedSlabs[approvedSlabs.length - 1]?.ratePerUnit ?? 0;
}

function computeFixedCharge(
  rule: CategoryTariffRule,
  connectedLoadKw: number,
  dayScale: number
): number {
  const load = Math.max(0, connectedLoadKw);
  const band =
    rule.fixedChargeBands.find(
      (b) => load >= b.minKw && (b.maxKw === null || load <= b.maxKw)
    ) ?? rule.fixedChargeBands[0];
  if (!band) return 0;
  const raw =
    load * band.ratePerKwBiMonthly * dayScale + (band.flatBiMonthly ?? 0) * dayScale;
  return roundMoney(raw);
}

function computeSegment(
  tariff: TariffVersion,
  category: TariffCategoryCode,
  units: number,
  connectedLoadKw: number,
  days: number,
  from: string,
  to: string,
  shouldProrate: boolean
): BillSegmentResult {
  const rule = tariff.categories[category];
  if (!rule) {
    throw new Error(`Category ${category} not found in tariff version ${tariff.id}`);
  }

  const dayScale = shouldProrate ? days / rule.billingCycleDays : 1;
  const thresholdScale = shouldProrate && rule.prorateThresholdsWithDays ? dayScale : 1;
  const safeUnits = Math.max(0, Math.round(units));
  const schedule = selectSchedule(rule, safeUnits, thresholdScale);
  const scaledApproved = schedule.approvedSlabs.map((s) => scaleSlab(s, thresholdScale));
  const scaledConsumer = schedule.consumerSlabs.map((s) => scaleSlab(s, thresholdScale));

  const slabLines: SlabLineItem[] = [];
  let approvedEnergyCharge = 0;
  let consumerEnergyCharge = 0;
  let freeUnitsApplied = 0;

  for (const slab of scaledConsumer) {
    if (safeUnits < slab.fromUnit) break;
    const upper = slab.toUnit === null ? safeUnits : Math.min(safeUnits, slab.toUnit);
    const unitsInSlab = Math.max(0, upper - slab.fromUnit + 1);
    if (unitsInSlab <= 0) continue;

    // Approximate approved rate at midpoint of this consumer slab
    const midUnit = slab.fromUnit + Math.floor((unitsInSlab - 1) / 2);
    const approvedRate = lookupApprovedRateAtUnit(scaledApproved, midUnit);
    const approvedAmount = roundMoney(unitsInSlab * approvedRate);
    const consumerAmount = roundMoney(unitsInSlab * slab.ratePerUnit);
    const subsidyAmount = roundMoney(Math.max(0, approvedAmount - consumerAmount));
    const isFreeSlab = slab.ratePerUnit === 0;

    if (isFreeSlab) {
      freeUnitsApplied += unitsInSlab;
    }

    approvedEnergyCharge = roundMoney(approvedEnergyCharge + approvedAmount);
    consumerEnergyCharge = roundMoney(consumerEnergyCharge + consumerAmount);

    slabLines.push({
      fromUnit: slab.fromUnit,
      toUnit: upper,
      unitsInSlab,
      approvedRate,
      consumerRate: slab.ratePerUnit,
      approvedAmount,
      consumerAmount,
      subsidyAmount,
      isFreeSlab,
    });
  }

  const fixedCharge = computeFixedCharge(rule, connectedLoadKw, dayScale);

  let otherChargesTotal = 0;
  for (const oc of rule.otherCharges) {
    if (oc.type === 'per_unit') {
      otherChargesTotal += safeUnits * oc.value;
    } else if (oc.type === 'percent_of_energy') {
      otherChargesTotal += (consumerEnergyCharge * oc.value) / 100;
    } else if (oc.type === 'flat_bimonthly') {
      otherChargesTotal += oc.value * dayScale;
    }
  }
  otherChargesTotal = roundMoney(otherChargesTotal);

  const subtotalUnrounded = roundMoney(
    consumerEnergyCharge + fixedCharge + otherChargesTotal
  );
  const totalPayable =
    rule.rounding === 'nearest_rupee'
      ? Math.round(subtotalUnrounded)
      : subtotalUnrounded;
  const roundingAdjustment = roundMoney(totalPayable - subtotalUnrounded);
  const subsidyAbsorbed = roundMoney(Math.max(0, approvedEnergyCharge - consumerEnergyCharge));

  return {
    tariffVersionId: tariff.id,
    orderNumber: tariff.orderNumber,
    segmentFrom: from,
    segmentTo: to,
    days,
    proratedUnits: safeUnits,
    scheduleLabel: schedule.label,
    tamilScheduleLabel: schedule.tamilLabel,
    freeUnitsApplied,
    slabLines,
    approvedEnergyCharge,
    consumerEnergyCharge,
    subsidyAbsorbed,
    fixedCharge,
    otherChargesTotal,
    subtotalUnrounded,
    roundingAdjustment,
    totalPayable,
  };
}

export function calculateBill(input: CalculateBillInput): BillCalculationResult {
  const versions = input.customTariffs ?? BUILTIN_TARIFF_VERSIONS;
  const category: TariffCategoryCode = input.category ?? 'LT-IA';
  const connectedLoadKw = input.connectedLoadKw ?? 2;
  const totalUnits = Math.max(0, Math.round(input.totalUnits));
  const cycleDays = Math.max(1, Math.round(input.cycleDays ?? 60));
  const prorateMode = input.prorateMode ?? 'auto';

  let segments: BillSegmentResult[] = [];
  let wasSplitAcrossPolicyChange = false;
  let primaryTariff: TariffVersion;

  if (input.forceTariffVersionId) {
    const forced = getTariffById(input.forceTariffVersionId, versions) ?? getLatestTariff(versions);
    primaryTariff = forced;
    const baseDays = forced.categories[category].billingCycleDays;
    const shouldProrate =
      prorateMode === 'always' ||
      (prorateMode === 'auto' && Math.abs(cycleDays - baseDays) > 5);
    segments = [
      computeSegment(
        forced,
        category,
        totalUnits,
        connectedLoadKw,
        cycleDays,
        input.cycleStartDate ?? forced.effectiveFrom,
        input.cycleEndDate ?? forced.effectiveFrom,
        shouldProrate
      ),
    ];
  } else if (input.cycleStartDate && input.cycleEndDate) {
    const periodSegments = getTariffsSpanningPeriod(
      input.cycleStartDate,
      input.cycleEndDate,
      versions
    );
    const totalPeriodDays = periodSegments.reduce((acc, s) => acc + s.days, 0) || cycleDays;
    wasSplitAcrossPolicyChange = periodSegments.length > 1;
    primaryTariff = periodSegments[periodSegments.length - 1].tariff;

    if (!wasSplitAcrossPolicyChange) {
      const only = periodSegments[0];
      const baseDays = only.tariff.categories[category].billingCycleDays;
      const shouldProrate =
        prorateMode === 'always' ||
        (prorateMode === 'auto' && Math.abs(totalPeriodDays - baseDays) > 5);
      segments = [
        computeSegment(
          only.tariff,
          category,
          totalUnits,
          connectedLoadKw,
          totalPeriodDays,
          only.from,
          only.to,
          shouldProrate
        ),
      ];
    } else {
      // Allocate integer units proportionally across segments so they sum exactly to totalUnits
      let allocated = 0;
      segments = periodSegments.map((seg, idx) => {
        const segUnits =
          idx === periodSegments.length - 1
            ? totalUnits - allocated
            : Math.round((totalUnits * seg.days) / totalPeriodDays);
        allocated += segUnits;
        return computeSegment(
          seg.tariff,
          category,
          segUnits,
          connectedLoadKw,
          seg.days,
          seg.from,
          seg.to,
          prorateMode !== 'never'
        );
      });
    }
  } else {
    primaryTariff = getLatestTariff(versions);
    const baseDays = primaryTariff.categories[category].billingCycleDays;
    const shouldProrate =
      prorateMode === 'always' ||
      (prorateMode === 'auto' && Math.abs(cycleDays - baseDays) > 5);
    segments = [
      computeSegment(
        primaryTariff,
        category,
        totalUnits,
        connectedLoadKw,
        cycleDays,
        primaryTariff.effectiveFrom,
        primaryTariff.effectiveFrom,
        shouldProrate
      ),
    ];
  }

  const freeUnitsApplied = segments.reduce((s, x) => s + x.freeUnitsApplied, 0);
  const approvedEnergyCharge = roundMoney(
    segments.reduce((s, x) => s + x.approvedEnergyCharge, 0)
  );
  const consumerEnergyCharge = roundMoney(
    segments.reduce((s, x) => s + x.consumerEnergyCharge, 0)
  );
  const subsidyAbsorbed = roundMoney(
    segments.reduce((s, x) => s + x.subsidyAbsorbed, 0)
  );
  const fixedCharge = roundMoney(segments.reduce((s, x) => s + x.fixedCharge, 0));
  const otherChargesTotal = roundMoney(
    segments.reduce((s, x) => s + x.otherChargesTotal, 0)
  );
  const totalPayable =
    primaryTariff.categories[category].rounding === 'nearest_rupee'
      ? Math.round(segments.reduce((s, x) => s + x.subtotalUnrounded, 0))
      : roundMoney(segments.reduce((s, x) => s + x.subtotalUnrounded, 0));
  const roundingAdjustment = roundMoney(
    totalPayable - (consumerEnergyCharge + fixedCharge + otherChargesTotal)
  );

  const explanationSteps: string[] = [];
  const tamilExplanationSteps: string[] = [];

  if (wasSplitAcrossPolicyChange) {
    explanationSteps.push(
      `Billing period (${input.cycleStartDate} to ${input.cycleEndDate}) spans ${segments.length} tariff periods; units and thresholds are pro-rated by days.`
    );
    tamilExplanationSteps.push(
      `கட்டணக் காலம் (${input.cycleStartDate} முதல் ${input.cycleEndDate}) ${segments.length} கட்டண விதிகளைக் கடப்பதால் நாட்கள் அடிப்படையில் பிரிக்கப்பட்டுள்ளது.`
    );
  }

  for (const seg of segments) {
    explanationSteps.push(
      `${seg.scheduleLabel}: ${seg.proratedUnits} units (${seg.freeUnitsApplied} free units).`
    );
    tamilExplanationSteps.push(
      `${seg.tamilScheduleLabel}: ${seg.proratedUnits} யூனிட்கள் (${seg.freeUnitsApplied} இலவச யூனிட்கள்).`
    );
    for (const line of seg.slabLines) {
      explanationSteps.push(
        `Units ${line.fromUnit}–${line.toUnit} (${line.unitsInSlab} units) × ₹${line.consumerRate.toFixed(2)} = ₹${line.consumerAmount.toFixed(2)} (regulator rate ₹${line.approvedRate.toFixed(2)}/unit).`
      );
      tamilExplanationSteps.push(
        `${line.fromUnit}–${line.toUnit} யூனிட்கள் (${line.unitsInSlab} யூனிட்) × ₹${line.consumerRate.toFixed(2)} = ₹${line.consumerAmount.toFixed(2)} (ஆணைய விலை ₹${line.approvedRate.toFixed(2)}).`
      );
    }
    if (seg.fixedCharge > 0) {
      explanationSteps.push(
        `Fixed charge for ${connectedLoadKw} kW = ₹${seg.fixedCharge.toFixed(2)}.`
      );
      tamilExplanationSteps.push(
        `${connectedLoadKw} kW இணைப்பு நிலைக்கட்டணம் = ₹${seg.fixedCharge.toFixed(2)}.`
      );
    }
  }

  explanationSteps.push(
    `Total consumer payable: ₹${totalPayable} (GoTN subsidy absorbed: ₹${subsidyAbsorbed.toFixed(2)}).`
  );
  tamilExplanationSteps.push(
    `மொத்த செலுத்த வேண்டிய மதிப்பீடு: ₹${totalPayable} (அரசு மானியம்: ₹${subsidyAbsorbed.toFixed(2)}).`
  );

  return {
    category,
    totalUnits,
    connectedLoadKw,
    cycleDays,
    cycleStartDate: input.cycleStartDate,
    cycleEndDate: input.cycleEndDate,
    wasSplitAcrossPolicyChange,
    segments,
    freeUnitsApplied,
    approvedEnergyCharge,
    consumerEnergyCharge,
    subsidyAbsorbed,
    fixedCharge,
    otherChargesTotal,
    roundingAdjustment,
    totalPayable,
    primaryTariff: {
      id: primaryTariff.id,
      orderNumber: primaryTariff.orderNumber,
      orderDate: primaryTariff.orderDate,
      retrievalDate: primaryTariff.retrievalDate,
      verificationStatus: primaryTariff.verificationStatus,
      sourceUrl: primaryTariff.sourceUrl,
      conflictNotes: primaryTariff.conflictNotes,
    },
    explanationSteps,
    tamilExplanationSteps,
  };
}
