import { BillCalculationResult } from '../tariff/types';

export interface AiPrivacyMinimizedContext {
  category: string;
  totalUnits: number;
  cycleDays: number;
  freeUnitsApplied: number;
  totalPayableInr: number;
  subsidyAbsorbedInr: number;
  tariffOrderNumber: string;
  tariffVerifiedDate: string;
  slabSummary: Array<{ range: string; units: number; rate: number; amount: number }>;
  comparisonUnitsLastYear?: number;
}

export function buildMinimizedAiContext(
  bill: BillCalculationResult,
  comparisonUnitsLastYear?: number
): AiPrivacyMinimizedContext {
  return {
    category: bill.category,
    totalUnits: bill.totalUnits,
    cycleDays: bill.cycleDays,
    freeUnitsApplied: bill.freeUnitsApplied,
    totalPayableInr: bill.totalPayable,
    subsidyAbsorbedInr: bill.subsidyAbsorbed,
    tariffOrderNumber: bill.primaryTariff.orderNumber,
    tariffVerifiedDate: bill.primaryTariff.retrievalDate,
    slabSummary: bill.segments.flatMap((seg) =>
      seg.slabLines.map((l) => ({
        range: `${l.fromUnit}-${l.toUnit}`,
        units: l.unitsInSlab,
        rate: l.consumerRate,
        amount: l.consumerAmount,
      }))
    ),
    comparisonUnitsLastYear,
  };
}

export function explainBillLocally(
  bill: BillCalculationResult,
  question: string,
  locale: 'en' | 'ta',
  comparisonUnitsLastYear?: number
): {
  answer: string;
  citedOrder: string;
  minimizedPayload: AiPrivacyMinimizedContext;
} {
  const minimizedPayload = buildMinimizedAiContext(bill, comparisonUnitsLastYear);
  const citedOrder = `${bill.primaryTariff.orderNumber} (verified ${bill.primaryTariff.retrievalDate})`;
  const qLower = question.toLowerCase();

  if (qLower.includes('higher') || qLower.includes('increase') || qLower.includes('அதிகம்')) {
    if (comparisonUnitsLastYear !== undefined && comparisonUnitsLastYear > 0) {
      const diff = bill.totalUnits - comparisonUnitsLastYear;
      const pct = Math.round((diff / comparisonUnitsLastYear) * 100);
      const ans =
        locale === 'ta'
          ? `கடந்த ஆண்டு இதே காலத்தை (${comparisonUnitsLastYear} யூனிட்) விட இந்த முறை ${bill.totalUnits} யூனிட் (${pct >= 0 ? '+' : ''}${pct}%) பயன்படுத்தப்பட்டுள்ளது. மதிப்பீடு: ₹${bill.totalPayable}. [ஆதாரம்: ${citedOrder}]`
          : `Usage is ${bill.totalUnits} kWh vs ${comparisonUnitsLastYear} kWh in the same period last year (${pct >= 0 ? '+' : ''}${pct}%), yielding an estimated ₹${bill.totalPayable}. Source: ${citedOrder}.`;
      return { answer: ans, citedOrder, minimizedPayload };
    }
  }

  const slabText = minimizedPayload.slabSummary
    .map((s) => `${s.range}: ${s.units}u × ₹${s.rate} = ₹${s.amount}`)
    .join('; ');

  const answer =
    locale === 'ta'
      ? `${bill.totalUnits} யூனிட்களுக்கான மதிப்பீடு ₹${bill.totalPayable} (${bill.freeUnitsApplied} இலவச யூனிட்கள்; அரசு மானியம் ₹${bill.subsidyAbsorbed.toFixed(0)}). அடுக்குகள்: ${slabText}. [ஆதாரம்: ${citedOrder}]`
      : `For ${bill.totalUnits} units (${bill.category}), your estimated payable is ₹${bill.totalPayable} after ${bill.freeUnitsApplied} free units and ₹${bill.subsidyAbsorbed.toFixed(0)} GoTN subsidy. Breakdown: ${slabText}. Source: ${citedOrder}.`;

  return { answer, citedOrder, minimizedPayload };
}
