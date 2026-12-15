import { describe, it, expect, beforeEach } from 'vitest';
import {
  encryptWithPin,
  decryptWithPin,
  generateDeviceKey,
  encryptPayload,
  decryptPayload,
} from '../crypto';
import {
  exportEncryptedBackup,
  importEncryptedBackup,
  clearAllLocalData,
  saveVaultState,
  loadVaultState,
} from '../db';

describe('Encrypted storage & backups', () => {
  beforeEach(async () => {
    await clearAllLocalData();
  });

  it('encrypts and decrypts payloads with AES-GCM device key', async () => {
    const key = await generateDeviceKey();
    const secret = { serviceNumber: '09-123-456-789', readings: [1000, 1245] };
    const env = await encryptPayload(secret, key, 'DEVICE_KEY');
    expect(env.ciphertextB64).not.toContain('09-123-456-789');
    const decoded = await decryptPayload<typeof secret>(env, key);
    expect(decoded).toEqual(secret);
  });

  it('encrypts and decrypts with PIN and rejects wrong PIN', async () => {
    const secret = { household: 'Chennai Home', units: 420 };
    const env = await encryptWithPin(secret, '4321');
    const decoded = await decryptWithPin<typeof secret>(env, '4321');
    expect(decoded).toEqual(secret);
    await expect(decryptWithPin(env, '9999')).rejects.toThrow();
  });

  it('exports and imports encrypted backup and wipes cleanly on delete', async () => {
    const payload = { connections: [{ id: 'c1', name: 'Home' }] };
    const backup = await exportEncryptedBackup(payload, 'tamilnadu2026');
    expect(backup).not.toContain('Home');
    const restored = await importEncryptedBackup<typeof payload>(backup, 'tamilnadu2026');
    expect(restored).toEqual(payload);

    await saveVaultState(payload, '2468');
    const locked = await loadVaultState();
    expect(locked.status).toBe('pin_required');
    const bad = await loadVaultState('1111');
    expect(bad.status).toBe('invalid_pin');
    const good = await loadVaultState<typeof payload>('2468');
    expect(good.status).toBe('ok');
    expect(good.data).toEqual(payload);

    await clearAllLocalData();
    const afterDelete = await loadVaultState('2468');
    expect(afterDelete.status).toBe('empty');
  });
});
