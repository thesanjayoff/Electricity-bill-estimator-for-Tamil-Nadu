import { daysBetweenIso } from '../readings/cycle';
import { calculateBill } from '../tariff/engine';
import { TariffCategoryCode, TariffVersion } from '../tariff/types';

export interface ActualBillRecord {
  id: string;
  connectionId: string;
  billDate: string;
  cycleStartDate: string;
  cycleEndDate: string;
  unitsBilled: number;
  actualTotalInr: number;
  energyChargeInr?: number;
  fixedChargeInr?: number;
  arrearsOrCreditInr?: number;
  otherLineInr?: number;
  connectedLoadKw?: number;
  category: TariffCategoryCode;
  dueDate?: string;
  notes?: string;
}

export interface CalibrationCause {
  code:
    | 'EXACT_MATCH'
    | 'ROUNDING'
    | 'ARREARS_OR_CREDITS'
    | 'BILLING_DAYS_DIFF'
    | 'CONNECTED_LOAD_MISMATCH'
    | 'POSSIBLE_TARIFF_GAP';
  messageEn: string;
  messageTa: string;
}

export interface BillCalibrationResult {
  recordId: string;
  modeledTotalInr: number;
  actualTotalInr: number;
  differenceInr: number;
  percentageError: number;
  likelyCauses: CalibrationCause[];
  flagPotentialTariffError: boolean;
  tariffOrderUsed: string;
}

export function calibrateBillAgainstModel(
  record: ActualBillRecord,
  customTariffs?: TariffVersion[]
): BillCalibrationResult {
  const days = Math.max(1, daysBetweenIso(record.cycleStartDate, record.cycleEndDate) + 1);
  const modeled = calculateBill({
    totalUnits: record.unitsBilled,
    category: record.category,
    connectedLoadKw: record.connectedLoadKw ?? 2,
    cycleDays: days,
    cycleStartDate: record.cycleStartDate,
    cycleEndDate: record.cycleEndDate,
    customTariffs,
  });

  const differenceInr = Math.round((record.actualTotalInr - modeled.totalPayable) * 100) / 100;
  const percentageError =
    record.actualTotalInr > 0
      ? Math.round((Math.abs(differenceInr) / record.actualTotalInr) * 10000) / 100
      : Math.abs(differenceInr) === 0
      ? 0
      : 100;

  const likelyCauses: CalibrationCause[] = [];
  let explained = false;

  if (Math.abs(differenceInr) === 0) {
    likelyCauses.push({
      code: 'EXACT_MATCH',
      messageEn: 'Exact match with the tariff engine reconstruction.',
      messageTa: 'கட்டணக் கணிப்புடன் துல்லியமாகப் பொருந்துகிறது.',
    });
    explained = true;
  } else if (Math.abs(differenceInr) <= 2) {
    likelyCauses.push({
      code: 'ROUNDING',
      messageEn: `Minor ₹${Math.abs(differenceInr)} difference is within TNPDCL rupee rounding.`,
      messageTa: `₹${Math.abs(differenceInr)} சிறிய வேறுபாடு TNPDCL முழு ரூபாய் ரவுண்டிங் காரணமாக இருக்கலாம்.`,
    });
    explained = true;
  }

  if (
    !explained &&
    record.arrearsOrCreditInr !== undefined &&
    Math.abs(differenceInr - record.arrearsOrCreditInr) <= 2
  ) {
    likelyCauses.push({
      code: 'ARREARS_OR_CREDITS',
      messageEn: `Difference matches entered arrears/credits (₹${record.arrearsOrCreditInr}).`,
      messageTa: `வேறுபாடு பழைய பாக்கி / வரவு (₹${record.arrearsOrCreditInr}) உடன் பொருந்துகிறது.`,
    });
    explained = true;
  }

  if (!explained && Math.abs(days - 60) > 4) {
    likelyCauses.push({
      code: 'BILLING_DAYS_DIFF',
      messageEn: `Cycle length is ${days} days (vs 60-day standard); TNPDCL pro-rating or slab cutoff date may differ.`,
      messageTa: `கணக்கீட்டு காலம் ${days} நாட்கள் (வழக்கமான 60 நாட்கள் அல்ல); விகிதாச்சார விதி மாறுபடலாம்.`,
    });
  }

  if (
    !explained &&
    record.category !== 'LT-IA' &&
    record.fixedChargeInr !== undefined &&
    Math.abs(record.fixedChargeInr - modeled.fixedCharge) > 5
  ) {
    likelyCauses.push({
      code: 'CONNECTED_LOAD_MISMATCH',
      messageEn: `Actual fixed charge (₹${record.fixedChargeInr}) differs from modeled ₹${modeled.fixedCharge}; check sanctioned kW.`,
      messageTa: `அசல் நிலைக்கட்டணம் (₹${record.fixedChargeInr}) கணிப்பை விட (₹${modeled.fixedCharge}) வேறுபடுகிறது; இணைப்பு kW அளவை சரிபார்க்கவும்.`,
    });
    explained = true;
  }

  const flagPotentialTariffError = !explained && percentageError > 5;
  if (flagPotentialTariffError) {
    likelyCauses.push({
      code: 'POSSIBLE_TARIFF_GAP',
      messageEn: `Unexplained ${percentageError}% discrepancy (₹${differenceInr}). Verify tariff version (${modeled.primaryTariff.orderNumber}) or special surcharge/subsidy rules.`,
      messageTa: `${percentageError}% (₹${differenceInr}) விளக்கப்படாத வேறுபாடு. கட்டண ஆணை (${modeled.primaryTariff.orderNumber}) அல்லது சிறப்பு விதிகளைச் சரிபார்க்கவும்.`,
    });
  }

  return {
    recordId: record.id,
    modeledTotalInr: modeled.totalPayable,
    actualTotalInr: record.actualTotalInr,
    differenceInr,
    percentageError,
    likelyCauses,
    flagPotentialTariffError,
    tariffOrderUsed: modeled.primaryTariff.orderNumber,
  };
}

export function parseBillOcrText(rawText: string): {
  unitsBilled?: number;
  actualTotalInr?: number;
  billDate?: string;
} {
  const unitsMatch = rawText.match(/(?:units|kwh|consumed|யூனிட்)\s*[:=-]?\s*(\d{1,5})/i);
  const amountMatch = rawText.match(/(?:total|amount|net|payable|ரூ|rs\.?|₹)\s*[:=-]?\s*(\d{1,6}(?:\.\d{1,2})?)/i);
  const dateMatch = rawText.match(/(\d{4}-\d{2}-\d{2}|\d{2}[/-]\d{2}[/-]\d{4})/);

  let billDate: string | undefined;
  if (dateMatch) {
    const rawD = dateMatch[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawD)) {
      billDate = rawD;
    } else {
      const [dd, mm, yyyy] = rawD.split(/[/-]/);
      billDate = `${yyyy}-${mm}-${dd}`;
    }
  }

  return {
    unitsBilled: unitsMatch ? Number(unitsMatch[1]) : undefined,
    actualTotalInr: amountMatch ? Number(amountMatch[1]) : undefined,
    billDate,
  };
}
