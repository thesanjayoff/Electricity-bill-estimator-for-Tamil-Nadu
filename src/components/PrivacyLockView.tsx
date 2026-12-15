import React, { useState } from 'react';
import { useI18n } from '../i18n';
import {
  clearAllLocalData,
  exportEncryptedBackup,
  importEncryptedBackup,
} from '../storage/db';

interface PrivacyLockViewProps {
  currentState: unknown;
  hasPinLock: boolean;
  onSetPinLock: (pin: string) => Promise<void>;
  onRestoreState: (restored: unknown) => void;
  onResetDemo: () => Promise<void>;
}

export const PrivacyLockView: React.FC<PrivacyLockViewProps> = ({
  currentState,
  hasPinLock,
  onSetPinLock,
  onRestoreState,
  onResetDemo,
}) => {
  const { t, locale } = useI18n();
  const [pinInput, setPinInput] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [backupText, setBackupText] = useState('');
  const [status, setStatus] = useState('');

  return (
    <div>
      <section className="card" aria-labelledby="dpdp-heading">
        <h2 id="dpdp-heading">
          {locale === 'ta'
            ? 'தனியுரிமை அறிவிப்பு (இந்திய DPDP சட்டம்)'
            : 'Privacy Notice (India DPDP Act Aligned)'}
        </h2>
        <p>
          {locale === 'ta'
            ? 'உங்கள் மின் இணைப்பு எண், மீட்டர் அளவுகள் மற்றும் பயன்பாட்டு முறைகள் உங்கள் சாதனத்தில் மட்டுமே AES-GCM குறியாக்கத்துடன் சேமிக்கப்படுகின்றன. விளம்பரங்கள் இல்லை, தரவு விற்பனை இல்லை, டெலிமெட்ரி இல்லை. நாங்கள் ஒருபோதும் TNPDCL இணையதளத்தில் உங்கள் சார்பாக உள்நுழையவோ தரவு எடுக்கவோ மாட்டோம்.'
            : 'Your optional service connection number, meter readings, photos, and appliance data stay strictly on your device in AES-256-GCM encrypted storage. There are zero ads, zero data sales, and zero telemetry. This app never scrapes or logs into the TNPDCL portal on your behalf.'}
        </p>
        <ul>
          <li>
            {locale === 'ta'
              ? 'தரவு உரிமை: முழு தரவையும் குறியாக்கப்பட்ட கோப்பாக ஏற்றுமதி செய்யலாம் அல்லது உடனடியாக நிரந்தரமாக நீக்கலாம்.'
              : 'Your DPDP rights: export an encrypted copy of all your data anytime or erase all local records immediately.'}
          </li>
          <li>
            {locale === 'ta'
              ? 'குறைந்தபட்ச தரவு: இணைப்பு எண் விருப்பத்திற்குரியது; குடும்பப் பகிர்வு அழைப்புகளில் அது தானாக நீக்கப்படுகிறது.'
              : 'Data minimization: service connection numbers are optional and stripped from shared invites by default.'}
          </li>
        </ul>
      </section>

      <section className="card" aria-labelledby="lock-heading">
        <h2 id="lock-heading">
          {locale === 'ta' ? 'செயலி பூட்டு (PIN Lock)' : 'App Lock (PBKDF2 + AES-GCM)'}
        </h2>
        <p>
          Status: <strong>{hasPinLock ? 'PIN Lock Enabled' : 'Device Key Encrypted (No PIN)'}</strong>
        </p>
        <div className="toolbar">
          <input
            aria-label="New App PIN"
            type="password"
            placeholder="4+ digit PIN (empty removes PIN)"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              await onSetPinLock(pinInput);
              setPinInput('');
              setStatus(pinInput ? 'PIN lock updated.' : 'PIN lock removed.');
            }}
          >
            {locale === 'ta' ? 'பூட்டை அமை' : 'Save PIN Setting'}
          </button>
        </div>
      </section>

      <section className="card" aria-labelledby="backup-heading">
        <h2 id="backup-heading">
          {locale === 'ta' ? 'காப்பு ஏற்றுமதி / மீட்டெடுப்பு / நீக்குதல்' : 'Encrypted Backup & Full Deletion'}
        </h2>
        {status && <div className="banner banner-success">{status}</div>}
        <div className="form-field" style={{ maxWidth: '360px' }}>
          <label htmlFor="bk-pass">Backup Passphrase (min 4 chars)</label>
          <input
            id="bk-pass"
            type="password"
            value={backupPass}
            onChange={(e) => setBackupPass(e.target.value)}
          />
        </div>
        <div className="toolbar" style={{ marginTop: '0.65rem' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              try {
                const txt = await exportEncryptedBackup(currentState, backupPass);
                setBackupText(txt);
                setStatus('Encrypted backup generated below.');
              } catch (err) {
                setStatus(String(err));
              }
            }}
          >
            {t('common.exportAll')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try {
                const data = await importEncryptedBackup(backupText, backupPass);
                onRestoreState(data);
                setStatus('Backup restored.');
              } catch (err) {
                setStatus(String(err));
              }
            }}
          >
            Import Backup
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              await onResetDemo();
              setStatus('Demo household restored.');
            }}
          >
            Restore Demo Data
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              await clearAllLocalData();
              setBackupText('');
              setStatus('All local encrypted data deleted.');
            }}
          >
            {t('common.deleteAll')}
          </button>
        </div>
        <div className="form-field" style={{ marginTop: '0.65rem' }}>
          <label htmlFor="bk-json">Encrypted Backup JSON</label>
          <textarea
            id="bk-json"
            rows={4}
            value={backupText}
            onChange={(e) => setBackupText(e.target.value)}
          />
        </div>
      </section>
    </div>
  );
};
