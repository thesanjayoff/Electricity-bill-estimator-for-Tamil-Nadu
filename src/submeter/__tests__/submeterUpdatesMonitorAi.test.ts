import { describe, it, expect } from 'vitest';
import { allocateSubMeterBill, formatTenantPrintableStatement } from '../splitter';
import {
  generateTariffSigningKeypair,
  signTariffUpdate,
  verifyAndInspectTariffUpdate,
} from '../../tariff/updater';
import { BUILTIN_TARIFF_VERSIONS } from '../../tariff/registry';
import {
  parseHomeAssistantOrMqttPayload,
  summarizeMonitorSamples,
} from '../../monitor/energyMonitor';
import { calculateBill } from '../../tariff/engine';
import { explainBillLocally } from '../../ai/explainer';

describe('Sub-meter splitter, signed tariff updates, energy monitor, and AI guardrails', () => {
  it('allocates sub-meter bills so tenant shares sum exactly to main bill', () => {
    const res = allocateSubMeterBill({
      mainBillTotalInr: 2124,
      mainBillUnits: 510,
      mainFixedChargeInr: 0,
      tenants: [
        { id: 't1', name: 'Ground Floor', prevReadingKwh: 1000, currReadingKwh: 1210, shareWeight: 1 },
        { id: 't2', name: 'First Floor', prevReadingKwh: 2000, currReadingKwh: 2260, shareWeight: 1 },
      ],
      commonAreaPolicy: 'proportional_units',
      fixedChargePolicy: 'equal_split',
    });
    expect(res.commonAreaUnits).toBe(40);
    expect(res.sumCheckInr).toBe(2124);
    const stmt = formatTenantPrintableStatement(res.tenants[0], res, 'Aug–Oct 2026');
    expect(stmt).toContain('Ground Floor');
    expect(stmt).toContain('TNERC Supply Code');
  });

  it('verifies validly signed tariff updates and rejects tampered bundles', async () => {
    const { publicKeyJwk, privateKey } = await generateTariffSigningKeypair();
    const current = BUILTIN_TARIFF_VERSIONS[5];
    const next = structuredClone(current);
    next.id = 'test-update-2027';
    next.versionLabel = 'Jan 2027 Test Order';
    next.effectiveFrom = '2027-01-01';
    next.categories['LT-V'].fixedChargeBands[0].ratePerKwBiMonthly = 240;

    const bundle = await signTariffUpdate(next, privateKey, publicKeyJwk);
    const validRes = await verifyAndInspectTariffUpdate(
      JSON.stringify(bundle),
      current,
      publicKeyJwk
    );
    expect(validRes.accepted).toBe(true);
    expect(validRes.diffsAgainstCurrent?.some((d) => d.category === 'LT-V')).toBe(true);

    // Tamper with a rate without re-signing
    const tampered = structuredClone(bundle);
    tampered.tariff.categories['LT-IA'].schedules[0].consumerSlabs[1].ratePerUnit = 9.99;
    const tamperedRes = await verifyAndInspectTariffUpdate(
      JSON.stringify(tampered),
      current,
      publicKeyJwk
    );
    expect(tamperedRes.accepted).toBe(false);
    expect(tamperedRes.reason).toContain('signature');
  });

  it('parses Home Assistant / MQTT monitor samples and enforces AI data minimization', () => {
    const csv = `timestamp,cumulative_kwh,power_w,circuit
2026-12-14T10:00:00Z,100.0,450,Main CT
2026-12-14T11:00:00Z,100.6,600,Main CT
2026-12-14T12:00:00Z,101.5,900,Main CT`;
    const samples = parseHomeAssistantOrMqttPayload(csv);
    const summary = summarizeMonitorSamples(samples, 1.6);
    expect(summary.totalMonitorKwh).toBe(1.5);
    expect(summary.meterDiscrepancyKwh).toBe(0.1);

    const bill = calculateBill({ totalUnits: 420 });
    const explained = explainBillLocally(bill, 'Why was this higher?', 'en', 340);
    expect(explained.answer).toContain('₹');
    expect(explained.answer).toContain(bill.primaryTariff.orderNumber);
    expect(JSON.stringify(explained.minimizedPayload)).not.toContain('serviceNumber');
  });
});
