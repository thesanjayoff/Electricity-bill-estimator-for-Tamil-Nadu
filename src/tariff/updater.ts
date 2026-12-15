import { TariffVersion } from './types';
import {
  diffTariffVersions,
  TariffDiffItem,
  validateTariffVersion,
} from './validator';

export interface SignedTariffUpdateBundle {
  v: 1;
  schema: 'minkattanam-tariff-update-v1';
  issuedAt: string;
  keyId: string;
  publicKeyJwk: JsonWebKey;
  signatureB64: string;
  tariff: TariffVersion;
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',')}}`;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function asBufferSource(bytes: Uint8Array): BufferSource {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

export async function generateTariffSigningKeypair(): Promise<{
  publicKeyJwk: JsonWebKey;
  privateKey: CryptoKey;
}> {
  const kp = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const publicKeyJwk = await globalThis.crypto.subtle.exportKey('jwk', kp.publicKey);
  return { publicKeyJwk, privateKey: kp.privateKey };
}

export async function signTariffUpdate(
  tariff: TariffVersion,
  privateKey: CryptoKey,
  publicKeyJwk: JsonWebKey,
  keyId = 'minkattanam-maintainers-2026'
): Promise<SignedTariffUpdateBundle> {
  const canonicalBytes = new TextEncoder().encode(canonicalize(tariff));
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    asBufferSource(canonicalBytes)
  );
  return {
    v: 1,
    schema: 'minkattanam-tariff-update-v1',
    issuedAt: new Date().toISOString(),
    keyId,
    publicKeyJwk,
    signatureB64: toBase64(new Uint8Array(sigBuf)),
    tariff,
  };
}

export interface TariffUpdateVerificationResult {
  accepted: boolean;
  reason?: string;
  tariff?: TariffVersion;
  diffsAgainstCurrent?: TariffDiffItem[];
}

export async function verifyAndInspectTariffUpdate(
  rawJson: string,
  currentLatest: TariffVersion,
  trustedPublicKeyJwk?: JsonWebKey
): Promise<TariffUpdateVerificationResult> {
  if (rawJson.length > 1_000_000) {
    return { accepted: false, reason: 'Update file exceeds 1 MB limit.' };
  }

  let parsed: SignedTariffUpdateBundle;
  try {
    parsed = JSON.parse(rawJson) as SignedTariffUpdateBundle;
  } catch {
    return { accepted: false, reason: 'Malformed JSON in tariff update bundle.' };
  }

  if (parsed.schema !== 'minkattanam-tariff-update-v1' || !parsed.tariff || !parsed.signatureB64) {
    return { accepted: false, reason: 'Invalid tariff update bundle schema.' };
  }

  const keyJwk = trustedPublicKeyJwk ?? parsed.publicKeyJwk;
  if (!keyJwk) {
    return { accepted: false, reason: 'Missing trusted signing public key.' };
  }

  if (
    trustedPublicKeyJwk &&
    (trustedPublicKeyJwk.x !== parsed.publicKeyJwk?.x ||
      trustedPublicKeyJwk.y !== parsed.publicKeyJwk?.y)
  ) {
    return {
      accepted: false,
      reason: 'Untrusted signer key: public key does not match trusted authority.',
    };
  }

  try {
    const verifyKey = await globalThis.crypto.subtle.importKey(
      'jwk',
      keyJwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const canonicalBytes = new TextEncoder().encode(canonicalize(parsed.tariff));
    const sigBytes = fromBase64(parsed.signatureB64);
    const ok = await globalThis.crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyKey,
      asBufferSource(sigBytes),
      asBufferSource(canonicalBytes)
    );
    if (!ok) {
      return {
        accepted: false,
        reason: 'Cryptographic signature verification failed (file may be tampered).',
      };
    }
  } catch {
    return { accepted: false, reason: 'Signature verification threw an error.' };
  }

  const validation = validateTariffVersion(parsed.tariff);
  if (!validation.valid) {
    return {
      accepted: false,
      reason: `Schema validation failed: ${validation.errors.join('; ')}`,
    };
  }

  const diffs = diffTariffVersions(currentLatest, parsed.tariff);
  return {
    accepted: true,
    tariff: parsed.tariff,
    diffsAgainstCurrent: diffs,
  };
}
