/**
 * AES-256-GCM local encryption + PBKDF2 passphrase/PIN key derivation using Web Crypto.
 * Never logs or transmits keys or plaintext outside the device.
 */

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM';
  kdf: 'PBKDF2' | 'DEVICE_KEY';
  saltB64?: string;
  ivB64: string;
  ciphertextB64: string;
}

function getSubtle(): SubtleCrypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('Web Crypto API is unavailable in this environment.');
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function asBufferSource(bytes: Uint8Array): BufferSource {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export async function generateDeviceKey(): Promise<CryptoKey> {
  return getSubtle().generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function deriveKeyFromPin(
  pin: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(pin),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: asBufferSource(salt),
      iterations: 120_000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptPayload(
  data: unknown,
  key: CryptoKey,
  kdf: 'PBKDF2' | 'DEVICE_KEY',
  salt?: Uint8Array
): Promise<EncryptedEnvelope> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuf = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    key,
    asBufferSource(encoded)
  );
  return {
    v: 1,
    alg: 'AES-GCM',
    kdf,
    saltB64: salt ? toBase64(salt) : undefined,
    ivB64: toBase64(iv),
    ciphertextB64: toBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptPayload<T>(
  envelope: EncryptedEnvelope,
  key: CryptoKey
): Promise<T> {
  if (envelope.v !== 1 || envelope.alg !== 'AES-GCM') {
    throw new Error('Unsupported encrypted envelope format.');
  }
  const iv = fromBase64(envelope.ivB64);
  const cipher = fromBase64(envelope.ciphertextB64);
  const plainBuf = await getSubtle().decrypt(
    { name: 'AES-GCM', iv: asBufferSource(iv) },
    key,
    asBufferSource(cipher)
  );
  const json = new TextDecoder().decode(plainBuf);
  return JSON.parse(json) as T;
}

export async function encryptWithPin(
  data: unknown,
  pin: string
): Promise<EncryptedEnvelope> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKeyFromPin(pin, salt);
  return encryptPayload(data, key, 'PBKDF2', salt);
}

export async function decryptWithPin<T>(
  envelope: EncryptedEnvelope,
  pin: string
): Promise<T> {
  if (!envelope.saltB64) {
    throw new Error('Missing salt for PIN-encrypted envelope.');
  }
  const salt = fromBase64(envelope.saltB64);
  const key = await deriveKeyFromPin(pin, salt);
  return decryptPayload<T>(envelope, key);
}
