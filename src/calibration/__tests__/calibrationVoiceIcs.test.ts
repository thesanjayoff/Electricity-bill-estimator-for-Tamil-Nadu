import { describe, it, expect } from 'vitest';
import { calibrateBillAgainstModel, parseBillOcrText } from '../billCalibration';
import { buildUsageHeatmap, compareSamePeriodLastYear } from '../../history/analytics';
import { parseSpokenMeterReading } from '../../voice/voiceParser';
import { generateIcsFeed } from '../../reminders/ics';
import { DailyConsumptionPoint } from '../../readings/cycle';

describe('Bill calibration, analytics, voice parser, and ICS feed', () => {
  it('calibrates actual bill against modeled bill and explains arrears or tariff mismatch', () => {
    const exact = calibrateBillAgainstModel({
      id: 'b1',
      connectionId: 'c1',
      billDate: '2026-09-30',
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
      unitsBilled: 450,
      actualTotalInr: 1255,
      category: 'LT-IA',
    });
    expect(exact.differenceInr).toBe(0);
    expect(exact.likelyCauses[0].code).toBe('EXACT_MATCH');

    const withArrears = calibrateBillAgainstModel({
      id: 'b2',
      connectionId: 'c1',
      billDate: '2026-09-30',
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
      unitsBilled: 450,
      actualTotalInr: 1455,
      arrearsOrCreditInr: 200,
      category: 'LT-IA',
    });
    expect(withArrears.differenceInr).toBe(200);
    expect(withArrears.likelyCauses.some((c) => c.code === 'ARREARS_OR_CREDITS')).toBe(true);

    const parsed = parseBillOcrText('TNPDCL BILL Date: 2026-09-30 Units: 450 Total: Rs.1255');
    expect(parsed.unitsBilled).toBe(450);
    expect(parsed.actualTotalInr).toBe(1255);
    expect(parsed.billDate).toBe('2026-09-30');
  });

  it('detects same-period-last-year anomaly and builds heatmap levels', () => {
    const pts: DailyConsumptionPoint[] = [
      { date: '2025-08-01', kwh: 5, daysCovered: 1 },
      { date: '2025-08-02', kwh: 5, daysCovered: 1 },
      { date: '2026-08-01', kwh: 7, daysCovered: 1 },
      { date: '2026-08-02', kwh: 6.8, daysCovered: 1 },
    ];
    const cmp = compareSamePeriodLastYear(pts, '2026-08-01', '2026-08-02');
    expect(cmp.percentChange).toBe(38);
    expect(cmp.anomalyAlertEn).toContain('38% higher');

    const cells = buildUsageHeatmap(pts);
    expect(cells.length).toBe(4);
    expect(cells[2].level).toBe(4);
  });

  it('parses Tamil and English spoken meter readings and requires confirmation', () => {
    const enDigits = parseSpokenMeterReading('two three four five six');
    expect(enDigits.valueKwh).toBe(23456);
    expect(enDigits.needsConfirmation).toBe(true);

    const taFormal = parseSpokenMeterReading('இரண்டு மூன்று நான்கு ஐந்து ஆறு');
    expect(taFormal.valueKwh).toBe(23456);

    const taColloquial = parseSpokenMeterReading('ரெண்டு மூணு நாலு அஞ்சு ஆறு');
    expect(taColloquial.valueKwh).toBe(23456);

    const compound = parseSpokenMeterReading('twenty three thousand four hundred fifty six');
    expect(compound.valueKwh).toBe(23456);
  });

  it('generates valid RFC 5545 ICS calendar feed with TNPDCL link-out', () => {
    const ics = generateIcsFeed([
      {
        id: 'ev1',
        title: 'Expected Meter Reading',
        dateIso: '2026-10-30',
        description: 'Log meter reading before TNPDCL assessor arrives.',
        category: 'meter_reading',
      },
      {
        id: 'ev2',
        title: 'TNPDCL Bill Due',
        dateIso: '2026-11-18',
        description: 'Estimated ₹1,255.',
        category: 'bill_due',
      },
    ]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261030');
    expect(ics).toContain('tangedco.org');
    expect(ics).toContain('END:VCALENDAR');
  });
});
