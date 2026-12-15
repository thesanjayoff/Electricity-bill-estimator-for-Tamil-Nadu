import {
  EncryptedEnvelope,
  decryptPayload,
  decryptWithPin,
  deriveKeyFromPin,
  encryptPayload,
  encryptWithPin,
  generateDeviceKey,
} from './crypto';

const DB_NAME = 'minkattanam_secure_db';
const DB_VERSION = 1;
const STORE_KEYS = 'keys';
const STORE_STATE = 'vault';
const DEVICE_KEY_ID = 'local_aes_key';
const VAULT_RECORD_ID = 'user_state';
const FALLBACK_KEY = 'minkattanam_vault_fallback_v1';
let memoryVaultFallback: EncryptedEnvelope | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function hasLocalStorage(): boolean {
  try {
    return (
      typeof localStorage !== 'undefined' &&
      typeof localStorage.getItem === 'function' &&
      typeof localStorage.setItem === 'function'
    );
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS);
      }
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(store: string, key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const req = tx.objectStore(store).put(value, key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDeleteAll(): Promise<void> {
  if (hasIndexedDb()) {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
  if (hasLocalStorage()) {
    localStorage.removeItem(FALLBACK_KEY);
  }
  memoryVaultFallback = null;
}

async function getOrCreateDeviceKey(): Promise<CryptoKey> {
  if (!hasIndexedDb()) {
    return generateDeviceKey();
  }
  const existing = await idbGet<CryptoKey>(STORE_KEYS, DEVICE_KEY_ID);
  if (existing) return existing;
  const fresh = await generateDeviceKey();
  await idbPut(STORE_KEYS, DEVICE_KEY_ID, fresh);
  return fresh;
}

export async function readEncryptedEnvelope(): Promise<EncryptedEnvelope | null> {
  if (hasIndexedDb()) {
    const rec = await idbGet<EncryptedEnvelope>(STORE_STATE, VAULT_RECORD_ID);
    if (rec) return rec;
  }
  if (hasLocalStorage()) {
    const raw = localStorage.getItem(FALLBACK_KEY);
    if (raw) {
      return JSON.parse(raw) as EncryptedEnvelope;
    }
  }
  return memoryVaultFallback;
}

export async function writeEncryptedEnvelope(env: EncryptedEnvelope): Promise<void> {
  if (hasIndexedDb()) {
    await idbPut(STORE_STATE, VAULT_RECORD_ID, env);
    return;
  }
  if (hasLocalStorage()) {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(env));
    return;
  }
  memoryVaultFallback = env;
}

export async function saveVaultState(state: unknown, pin?: string): Promise<void> {
  if (pin && pin.length > 0) {
    const env = await encryptWithPin(state, pin);
    await writeEncryptedEnvelope(env);
    return;
  }
  const key = await getOrCreateDeviceKey();
  const env = await encryptPayload(state, key, 'DEVICE_KEY');
  await writeEncryptedEnvelope(env);
}

export async function loadVaultState<T>(pin?: string): Promise<{
  status: 'empty' | 'ok' | 'pin_required' | 'invalid_pin';
  data?: T;
}> {
  const env = await readEncryptedEnvelope();
  if (!env) return { status: 'empty' };

  if (env.kdf === 'PBKDF2') {
    if (!pin) return { status: 'pin_required' };
    try {
      const data = await decryptWithPin<T>(env, pin);
      return { status: 'ok', data };
    } catch {
      return { status: 'invalid_pin' };
    }
  }

  try {
    const key = await getOrCreateDeviceKey();
    const data = await decryptPayload<T>(env, key);
    return { status: 'ok', data };
  } catch {
    return { status: 'empty' };
  }
}

export async function exportEncryptedBackup(
  state: unknown,
  passphrase: string
): Promise<string> {
  const trimmed = passphrase.trim();
  if (trimmed.length < 4) {
    throw new Error('Backup passphrase must be at least 4 characters.');
  }
  const env = await encryptWithPin(
    {
      exportedAt: new Date().toISOString(),
      schema: 'minkattanam-backup-v1',
      payload: state,
    },
    trimmed
  );
  return JSON.stringify(env, null, 2);
}

export async function importEncryptedBackup<T>(
  rawJson: string,
  passphrase: string
): Promise<T> {
  if (rawJson.length > 5_000_000) {
    throw new Error('Backup file exceeds 5 MB safety limit.');
  }
  const parsed = JSON.parse(rawJson) as EncryptedEnvelope;
  const decoded = await decryptWithPin<{
    schema?: string;
    payload: T;
  }>(parsed, passphrase.trim());
  if (decoded.schema !== 'minkattanam-backup-v1' || !decoded.payload) {
    throw new Error('Invalid backup structure.');
  }
  return decoded.payload;
}

export async function clearAllLocalData(): Promise<void> {
  await idbDeleteAll();
}

export async function verifyPinMatch(pin: string, saltB64: string, env: EncryptedEnvelope): Promise<boolean> {
  try {
    const bin = atob(saltB64);
    const salt = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) salt[i] = bin.charCodeAt(i);
    const key = await deriveKeyFromPin(pin, salt);
    await decryptPayload(env, key);
    return true;
  } catch {
    return false;
  }
}
