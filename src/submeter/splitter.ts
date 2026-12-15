import { SubMeterTenant } from '../data/demoData';

export type AllocationPolicy = 'proportional_units' | 'equal_split' | 'weighted';

export interface TenantAllocationLine {
  tenantId: string;
  tenantName: string;
  unitsUsed: number;
  unitSharePct: number;
  energyShareInr: number;
  commonAreaShareInr: number;
  fixedChargeShareInr: number;
  totalDueInr: number;
}

export interface SubMeterAllocationResult {
  mainBillTotalInr: number;
  mainBillUnits: number;
  totalTenantUnits: number;
  commonAreaUnits: number;
  effectiveBlendedRateInr: number;
  tenants: TenantAllocationLine[];
  sumCheckInr: number;
  regulatoryNoticeEn: string;
  regulatoryNoticeTa: string;
}

function allocateIntegerRupees(totalInr: number, rawWeights: number[]): number[] {
  const sumW = rawWeights.reduce((a, b) => a + b, 0);
  if (totalInr <= 0 || sumW <= 0) return rawWeights.map(() => 0);

  const exact = rawWeights.map((w) => (totalInr * w) / sumW);
  const floors = exact.map((x) => Math.floor(x));
  let remainder = Math.round(totalInr) - floors.reduce((a, b) => a + b, 0);

  const order = exact
    .map((x, idx) => ({ idx, frac: x - floors[idx] }))
    .sort((a, b) => b.frac - a.frac);

  let k = 0;
  while (remainder > 0 && order.length > 0) {
    floors[order[k % order.length].idx] += 1;
    remainder -= 1;
    k += 1;
  }
  return floors;
}

export function allocateSubMeterBill(params: {
  mainBillTotalInr: number;
  mainBillUnits: number;
  mainFixedChargeInr?: number;
  tenants: SubMeterTenant[];
  commonAreaPolicy: AllocationPolicy;
  fixedChargePolicy: 'proportional_units' | 'equal_split';
}): SubMeterAllocationResult {
  const fixedTotal = Math.max(0, Math.round(params.mainFixedChargeInr ?? 0));
  const energyAndCommonPool = Math.max(0, Math.round(params.mainBillTotalInr) - fixedTotal);

  const tenantUnits = params.tenants.map((t) =>
    Math.max(0, Math.round((t.currReadingKwh - t.prevReadingKwh) * 10) / 10)
  );
  const totalTenantUnits = tenantUnits.reduce((a, b) => a + b, 0);
  const commonAreaUnits = Math.max(0, Math.round((params.mainBillUnits - totalTenantUnits) * 10) / 10);

  const energyTotalForTenants =
    params.mainBillUnits > 0
      ? Math.round((energyAndCommonPool * totalTenantUnits) / params.mainBillUnits)
      : energyAndCommonPool;
  const commonAreaInrPool = Math.max(0, energyAndCommonPool - energyTotalForTenants);

  const energyAlloc = allocateIntegerRupees(
    energyTotalForTenants,
    tenantUnits.map((u) => Math.max(0.0001, u))
  );

  const commonWeights = params.tenants.map((t, idx) => {
    if (params.commonAreaPolicy === 'equal_split') return 1;
    if (params.commonAreaPolicy === 'weighted') return Math.max(0.1, t.shareWeight);
    return Math.max(0.0001, tenantUnits[idx]);
  });
  const commonAlloc = allocateIntegerRupees(commonAreaInrPool, commonWeights);

  const fixedWeights = params.tenants.map((_, idx) =>
    params.fixedChargePolicy === 'equal_split' ? 1 : Math.max(0.0001, tenantUnits[idx])
  );
  const fixedAlloc = allocateIntegerRupees(fixedTotal, fixedWeights);

  const tenants: TenantAllocationLine[] = params.tenants.map((t, idx) => {
    const unitsUsed = tenantUnits[idx];
    const totalDueInr = energyAlloc[idx] + commonAlloc[idx] + fixedAlloc[idx];
    return {
      tenantId: t.id,
      tenantName: t.name,
      unitsUsed,
      unitSharePct:
        totalTenantUnits > 0 ? Math.round((unitsUsed / totalTenantUnits) * 1000) / 10 : 0,
      energyShareInr: energyAlloc[idx],
      commonAreaShareInr: commonAlloc[idx],
      fixedChargeShareInr: fixedAlloc[idx],
      totalDueInr,
    };
  });

  const sumCheckInr = tenants.reduce((acc, t) => acc + t.totalDueInr, 0);
  const effectiveBlendedRateInr =
    params.mainBillUnits > 0
      ? Math.round((params.mainBillTotalInr / params.mainBillUnits) * 100) / 100
      : 0;

  return {
    mainBillTotalInr: Math.round(params.mainBillTotalInr),
    mainBillUnits: params.mainBillUnits,
    totalTenantUnits,
    commonAreaUnits,
    effectiveBlendedRateInr,
    tenants,
    sumCheckInr,
    regulatoryNoticeEn:
      'Note: Sub-metering and electricity cost sharing in multi-tenant buildings in Tamil Nadu are subject to TNERC Supply Code & tenancy terms (commercial/bulk rules may differ from domestic LT-IA). Verify applicable regulations.',
    regulatoryNoticeTa:
      'குறிப்பு: பல குடியிருப்பு கட்டிடங்களில் துணை மீட்டர் பகிர்வு TNERC விதிகள் மற்றும் வாடகை ஒப்பந்தங்களுக்கு உட்பட்டது. பொருந்தும் விதிமுறைகளை சரிபார்க்கவும்.',
  };
}

export function formatTenantPrintableStatement(
  line: TenantAllocationLine,
  result: SubMeterAllocationResult,
  billingPeriodLabel: string
): string {
  return [
    `TENANT SUB-METER ELECTRICITY STATEMENT (${billingPeriodLabel})`,
    `Tenant: ${line.tenantName}`,
    `Sub-meter Consumption: ${line.unitsUsed} kWh (${line.unitSharePct}% of submetered load)`,
    `Main Meter Total: ${result.mainBillUnits} kWh · Main Bill: ₹${result.mainBillTotalInr}`,
    `Blended Main Rate: ₹${result.effectiveBlendedRateInr.toFixed(2)}/kWh`,
    `--------------------------------------------------`,
    `Energy Share:       ₹${line.energyShareInr}`,
    `Common Area Share:  ₹${line.commonAreaShareInr}`,
    `Fixed Charge Share: ₹${line.fixedChargeShareInr}`,
    `TOTAL SHARE DUE:    ₹${line.totalDueInr}`,
    `--------------------------------------------------`,
    result.regulatoryNoticeEn,
  ].join('\n');
}
