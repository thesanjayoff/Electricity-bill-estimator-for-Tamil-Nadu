import { describe, it, expect } from 'vitest';
import {
  recognizeMeterDigits,
  renderSyntheticMeterImage,
  runMeterOcrBenchmark,
} from '../meterOcr';
import {
  acceptFamilyShareInvite,
  createFamilyShareInvite,
} from '../../connections/manager';
import { createDemoHouseholdData } from '../../data/demoData';

describe('On-device meter OCR, demo household, and family sharing', () => {
  it('recognizes synthetic digital and mechanical meter digits and requires confirmation', () => {
    const digital = renderSyntheticMeterImage('14829', { style: 'digital_lcd' });
    const res1 = recognizeMeterDigits(digital, 5);
    expect(res1.digits).toBe('14829');
    expect(res1.valueKwh).toBe(14829);
    expect(res1.meterStyle).toBe('digital_lcd');
    expect(res1.needsConfirmation).toBe(true);

    const drum = renderSyntheticMeterImage('05376', { style: 'mechanical_drum' });
    const res2 = recognizeMeterDigits(drum, 5);
    expect(res2.digits).toBe('05376');
    expect(res2.meterStyle).toBe('mechanical_drum');
  });

  it('runs 200-photo OCR benchmark across digital and mechanical styles', () => {
    const report = runMeterOcrBenchmark(200);
    expect(report.totalPhotos).toBe(200);
    expect(report.accuracyBeforeConfirmPct).toBeGreaterThanOrEqual(85);
    expect(report.accuracyAfterConfirmPct).toBe(100);
  });

  it('provides 18-month demo household and encrypted accountless family share invites', async () => {
    const demo = createDemoHouseholdData();
    expect(demo.connections.length).toBe(3);
    expect(demo.bills.length).toBe(9);
    expect(demo.readings.length).toBeGreaterThanOrEqual(20);
    expect(demo.bills.some((b) => b.unitsBilled > 500)).toBe(true);

    const inviteJson = await createFamilyShareInvite({
      connection: { ...demo.connections[0], optionalServiceNumber: '09-444-555' },
      readings: demo.readings.filter((r) => r.connectionId === 'conn-home'),
      bills: demo.bills,
      permission: 'read',
      passphrase: 'family-pin-2026',
      includeServiceNumber: false,
    });

    // Service number was stripped and readings are encrypted inside envelope
    expect(inviteJson).not.toContain('09-444-555');
    const accepted = await acceptFamilyShareInvite(inviteJson, 'family-pin-2026');
    expect(accepted.connection.role).toBe('viewer');
    expect(accepted.connection.optionalServiceNumber).toBeUndefined();
    expect(accepted.readings.length).toBeGreaterThan(15);
  });
});
