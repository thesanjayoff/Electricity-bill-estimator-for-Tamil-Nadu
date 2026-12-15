import { encryptWithPin, decryptWithPin, EncryptedEnvelope } from '../storage/crypto';
import { TariffCategoryCode } from '../tariff/types';

export interface ConnectionProfile {
  id: string;
  label: string;
  tamilLabel: string;
  category: TariffCategoryCode;
  connectedLoadKw: number;
  typicalCycleDays: number;
  lastBillDate?: string;
  manualNextReadingDate?: string;
  /** Optional TNPDCL Service Connection Number — stored encrypted locally only, never logged */
  optionalServiceNumber?: string;
  role: 'owner' | 'editor' | 'viewer';
}

export interface FamilyShareInvitation {
  v: 1;
  schema: 'minkattanam-share-v1';
  createdAt: string;
  permission: 'read' | 'edit';
  connection: Omit<ConnectionProfile, 'optionalServiceNumber' | 'role'>;
  readingsCount: number;
  envelope: EncryptedEnvelope;
}

export async function createFamilyShareInvite(params: {
  connection: ConnectionProfile;
  readings: unknown[];
  bills: unknown[];
  permission: 'read' | 'edit';
  passphrase: string;
  includeServiceNumber?: boolean;
}): Promise<string> {
  if (params.passphrase.trim().length < 4) {
    throw new Error('Share passphrase must be at least 4 characters.');
  }

  const sanitizedConnection: ConnectionProfile = {
    ...params.connection,
    role: params.permission === 'edit' ? 'editor' : 'viewer',
    optionalServiceNumber: params.includeServiceNumber
      ? params.connection.optionalServiceNumber
      : undefined,
  };

  const envelope = await encryptWithPin(
    {
      connection: sanitizedConnection,
      readings: params.readings,
      bills: params.bills,
    },
    params.passphrase.trim()
  );

  const invite: FamilyShareInvitation = {
    v: 1,
    schema: 'minkattanam-share-v1',
    createdAt: new Date().toISOString(),
    permission: params.permission,
    connection: {
      id: params.connection.id,
      label: params.connection.label,
      tamilLabel: params.connection.tamilLabel,
      category: params.connection.category,
      connectedLoadKw: params.connection.connectedLoadKw,
      typicalCycleDays: params.connection.typicalCycleDays,
      lastBillDate: params.connection.lastBillDate,
      manualNextReadingDate: params.connection.manualNextReadingDate,
    },
    readingsCount: params.readings.length,
    envelope,
  };

  return JSON.stringify(invite, null, 2);
}

export async function acceptFamilyShareInvite<R = unknown, B = unknown>(
  rawJson: string,
  passphrase: string
): Promise<{
  connection: ConnectionProfile;
  readings: R[];
  bills: B[];
}> {
  if (rawJson.length > 2_000_000) {
    throw new Error('Invitation file exceeds 2 MB limit.');
  }
  const invite = JSON.parse(rawJson) as FamilyShareInvitation;
  if (invite.schema !== 'minkattanam-share-v1' || !invite.envelope) {
    throw new Error('Invalid family invitation format.');
  }
  const payload = await decryptWithPin<{
    connection: ConnectionProfile;
    readings: R[];
    bills: B[];
  }>(invite.envelope, passphrase.trim());

  return payload;
}
