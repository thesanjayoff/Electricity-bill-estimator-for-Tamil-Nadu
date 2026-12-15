import React, { useMemo, useState } from 'react';
import { explainBillLocally } from '../ai/explainer';
import {
  acceptFamilyShareInvite,
  ConnectionProfile,
  createFamilyShareInvite,
} from '../connections/manager';
import { SubMeterTenant } from '../data/demoData';
import { useI18n } from '../i18n';
import {
  ESP32_CT_REFERENCE_NOTES,
  parseHomeAssistantOrMqttPayload,
  summarizeMonitorSamples,
} from '../monitor/energyMonitor';
import {
  allocateSubMeterBill,
  AllocationPolicy,
  formatTenantPrintableStatement,
} from '../submeter/splitter';
import { calculateBill } from '../tariff/engine';
import { getLatestTariff } from '../tariff/registry';
import { TariffVersion } from '../tariff/types';
import {
  TariffUpdateVerificationResult,
  verifyAndInspectTariffUpdate,
} from '../tariff/updater';

interface ToolsSubmeterUpdatesViewProps {
  connections: ConnectionProfile[];
  activeConnection: ConnectionProfile;
  tariffs: TariffVersion[];
  tenants: SubMeterTenant[];
  onSelectConnection: (id: string) => void;
  onImportSharedConnection: (conn: ConnectionProfile, readings: unknown[], bills: unknown[]) => void;
  onApplyTariffUpdate: (tariff: TariffVersion) => void;
  onUpdateTenants: (tenants: SubMeterTenant[]) => void;
}

export const ToolsSubmeterUpdatesView: React.FC<ToolsSubmeterUpdatesViewProps> = ({
  connections,
  activeConnection,
  tariffs,
  tenants,
  onSelectConnection,
  onImportSharedConnection,
  onApplyTariffUpdate,
  onUpdateTenants,
}) => {
  const { locale } = useI18n();

  // Family invite state
  const [sharePin, setSharePin] = useState('family2026');
  const [inviteJson, setInviteJson] = useState('');
  const [shareStatus, setShareStatus] = useState('');

  // Sub-meter state
  const [mainUnits, setMainUnits] = useState(510);
  const [mainBill, setMainBill] = useState(2124);
  const [commonPolicy, setCommonPolicy] = useState<AllocationPolicy>('proportional_units');
  const [printableStmt, setPrintableStmt] = useState('');

  // Signed tariff update state
  const [updateRaw, setUpdateRaw] = useState('');
  const [updateInspect, setUpdateInspect] = useState<TariffUpdateVerificationResult | null>(null);

  // Energy monitor state
  const [monitorInput, setMonitorInput] = useState(
    'timestamp,cumulative_kwh,power_w,circuit\n2026-12-15T08:00:00Z,100.0,450,Main CT\n2026-12-15T09:00:00Z,100.7,700,Main CT'
  );

  // Optional AI Explainer (OFF by default)
  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('Why is my bill this amount?');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiPayloadPreview, setAiPayloadPreview] = useState('');

  const subMeterRes = useMemo(
    () =>
      allocateSubMeterBill({
        mainBillTotalInr: mainBill,
        mainBillUnits: mainUnits,
        tenants,
        commonAreaPolicy: commonPolicy,
        fixedChargePolicy: 'equal_split',
      }),
    [mainBill, mainUnits, tenants, commonPolicy]
  );

  const monitorSummary = useMemo(() => {
    try {
      return summarizeMonitorSamples(parseHomeAssistantOrMqttPayload(monitorInput));
    } catch {
      return null;
    }
  }, [monitorInput]);

  return (
    <div>
      {/* Multi-Connection & Accountless Family Sharing */}
      <section className="card" aria-labelledby="connections-heading">
        <h2 id="connections-heading">
          {locale === 'ta' ? 'பல இணைப்புகள் & குடும்பப் பகிர்வு' : 'Multiple Connections & Family Share (No Account)'}
        </h2>
        <div className="toolbar" style={{ marginBottom: '0.75rem' }}>
          {connections.map((c) => (
            <button
              key={c.id}
              type="button"
              className="btn"
              aria-pressed={c.id === activeConnection.id}
              onClick={() => onSelectConnection(c.id)}
            >
              {locale === 'ta' ? c.tamilLabel : c.label} ({c.category})
            </button>
          ))}
        </div>

        <div className="grid-2">
          <div className="form-field">
            <label htmlFor="share-pin">Share Passphrase</label>
            <input id="share-pin" type="text" value={sharePin} onChange={(e) => setSharePin(e.target.value)} />
          </div>
          <div className="toolbar" style={{ alignItems: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                const json = await createFamilyShareInvite({
                  connection: activeConnection,
                  readings: [],
                  bills: [],
                  permission: 'read',
                  passphrase: sharePin,
                });
                setInviteJson(json);
                setShareStatus('Encrypted invitation created (service number excluded by default).');
              }}
            >
              Create Encrypted Invite
            </button>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                try {
                  const res = await acceptFamilyShareInvite(inviteJson, sharePin);
                  onImportSharedConnection(res.connection, res.readings, res.bills);
                  setShareStatus(`Imported shared connection: ${res.connection.label}`);
                } catch (err) {
                  setShareStatus(String(err));
                }
              }}
            >
              Accept Invite JSON
            </button>
          </div>
        </div>
        {shareStatus && <div className="banner" style={{ marginTop: '0.5rem' }}>{shareStatus}</div>}
        <div className="form-field" style={{ marginTop: '0.5rem' }}>
          <label htmlFor="invite-json">Encrypted Invite Payload</label>
          <textarea
            id="invite-json"
            rows={3}
            value={inviteJson}
            onChange={(e) => setInviteJson(e.target.value)}
          />
        </div>
      </section>

      {/* Tenant Sub-meter Splitter */}
      <section className="card" aria-labelledby="submeter-heading">
        <h2 id="submeter-heading">
          {locale === 'ta' ? 'வாடகைதாரர் துணை மீட்டர் பகிர்வு' : 'Tenant & Sub-Meter Bill Splitter'}
        </h2>
        <div className="banner banner-warn">
          {locale === 'ta' ? subMeterRes.regulatoryNoticeTa : subMeterRes.regulatoryNoticeEn}
        </div>
        <div className="grid-3">
          <div className="form-field">
            <label htmlFor="sub-units">Main Meter Units (kWh)</label>
            <input id="sub-units" type="number" value={mainUnits} onChange={(e) => setMainUnits(Number(e.target.value) || 0)} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-bill">Main Bill Total (₹)</label>
            <input id="sub-bill" type="number" value={mainBill} onChange={(e) => setMainBill(Number(e.target.value) || 0)} />
          </div>
          <div className="form-field">
            <label htmlFor="sub-policy">Common Area Allocation</label>
            <select id="sub-policy" value={commonPolicy} onChange={(e) => setCommonPolicy(e.target.value as AllocationPolicy)}>
              <option value="proportional_units">Proportional to tenant units</option>
              <option value="equal_split">Equal split</option>
              <option value="weighted">Custom share weights</option>
            </select>
          </div>
        </div>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Tenant allocation" style={{ marginTop: '0.75rem' }}>
          <table>
            <caption>
              Common Area: {subMeterRes.commonAreaUnits} kWh · Sum Check: ₹{subMeterRes.sumCheckInr} / ₹{subMeterRes.mainBillTotalInr}
            </caption>
            <thead>
              <tr>
                <th scope="col">Tenant</th>
                <th scope="col">Prev</th>
                <th scope="col">Curr</th>
                <th scope="col">Units</th>
                <th scope="col">Share Due</th>
                <th scope="col">Statement</th>
              </tr>
            </thead>
            <tbody>
              {tenants.map((ten, idx) => {
                const alloc = subMeterRes.tenants[idx];
                return (
                  <tr key={ten.id}>
                    <td>{ten.name}</td>
                    <td>{ten.prevReadingKwh}</td>
                    <td>
                      <input
                        aria-label={`Current reading for ${ten.name}`}
                        type="number"
                        value={ten.currReadingKwh}
                        onChange={(e) => {
                          const next = [...tenants];
                          next[idx] = { ...ten, currReadingKwh: Number(e.target.value) || 0 };
                          onUpdateTenants(next);
                        }}
                        style={{ width: '95px' }}
                      />
                    </td>
                    <td>{alloc?.unitsUsed ?? 0}</td>
                    <td><strong>₹{alloc?.totalDueInr ?? 0}</strong></td>
                    <td>
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          alloc && setPrintableStmt(formatTenantPrintableStatement(alloc, subMeterRes, 'Oct–Dec 2026'))
                        }
                      >
                        Print View
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {printableStmt && (
          <pre
            style={{
              background: 'var(--surface-alt)',
              padding: '0.75rem',
              borderRadius: '10px',
              overflowX: 'auto',
              marginTop: '0.75rem',
            }}
          >
            {printableStmt}
          </pre>
        )}
      </section>

      {/* Tariff Changelog & Signed Update */}
      <section className="card" aria-labelledby="changelog-heading">
        <h2 id="changelog-heading">
          {locale === 'ta' ? 'கட்டண மாற்ற வரலாறு & கையொப்பமிட்ட புதுப்பிப்பு' : 'Tariff Changelog & Signed Update Import'}
        </h2>
        <ul>
          {tariffs.map((tv) => (
            <li key={tv.id}>
              <strong>{tv.versionLabel}</strong> ({tv.effectiveFrom}) —{' '}
              {locale === 'ta' ? tv.tamilChangelogSummary : tv.changelogSummary}
            </li>
          ))}
        </ul>
        <div className="form-field" style={{ marginTop: '0.75rem' }}>
          <label htmlFor="signed-update-json">Paste Signed Tariff Update JSON (verified with ECDSA P-256)</label>
          <textarea
            id="signed-update-json"
            rows={3}
            value={updateRaw}
            onChange={(e) => setUpdateRaw(e.target.value)}
          />
        </div>
        <div className="toolbar" style={{ marginTop: '0.5rem' }}>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const res = await verifyAndInspectTariffUpdate(updateRaw, getLatestTariff(tariffs));
              setUpdateInspect(res);
            }}
          >
            Verify Signature & Diff
          </button>
          {updateInspect?.accepted && updateInspect.tariff && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                if (updateInspect.tariff) onApplyTariffUpdate(updateInspect.tariff);
                setUpdateInspect(null);
              }}
            >
              Confirm & Apply Tariff Update
            </button>
          )}
        </div>
        {updateInspect && (
          <div className={`banner ${updateInspect.accepted ? 'banner-success' : 'banner-danger'}`} style={{ marginTop: '0.5rem' }}>
            {updateInspect.accepted
              ? `Verified! ${updateInspect.diffsAgainstCurrent?.length ?? 0} diff item(s) found.`
              : `Rejected: ${updateInspect.reason}`}
          </div>
        )}
      </section>

      {/* Energy Monitor Integration */}
      <section className="card" aria-labelledby="monitor-heading">
        <h2 id="monitor-heading">
          {locale === 'ta' ? 'ஆற்றல் கண்காணிப்பு (Home Assistant / ESP32 CT)' : 'Energy Monitor (Home Assistant / MQTT / ESP32 CT)'}
        </h2>
        <div className="banner banner-danger">
          {(locale === 'ta' ? ESP32_CT_REFERENCE_NOTES.safetyWarningsTa : ESP32_CT_REFERENCE_NOTES.safetyWarningsEn).join(' ')}
        </div>
        <div className="form-field">
          <label htmlFor="ha-csv">Home Assistant / MQTT CSV or JSON Samples</label>
          <textarea
            id="ha-csv"
            rows={3}
            value={monitorInput}
            onChange={(e) => setMonitorInput(e.target.value)}
          />
        </div>
        {monitorSummary && (
          <p style={{ fontWeight: 600 }}>
            Parsed {monitorSummary.sampleCount} samples · Total measured: {monitorSummary.totalMonitorKwh} kWh
          </p>
        )}
        <details>
          <summary>ESP32 + Non-invasive CT Clamp (ESPHome Reference YAML)</summary>
          <pre style={{ background: 'var(--surface-alt)', padding: '0.75rem', borderRadius: '8px', overflowX: 'auto' }}>
            {ESP32_CT_REFERENCE_NOTES.esphomeYamlSnippet}
          </pre>
        </details>
      </section>

      {/* Optional AI Explainer (OFF by default) */}
      <section className="card" aria-labelledby="ai-heading">
        <h2 id="ai-heading">
          {locale === 'ta' ? 'விருப்ப AI விளக்கம் (இயல்பாக அணைக்கப்பட்டது)' : 'Optional Local Bill Explainer (Off by Default)'}
        </h2>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
          <input type="checkbox" checked={aiEnabled} onChange={(e) => setAiEnabled(e.target.checked)} />
          {locale === 'ta'
            ? 'உள்ளூர் கட்டமைக்கப்பட்ட AI விளக்கத்தை இயக்கு'
            : 'Enable local structured explainer (tariff engine computes all numbers)'}
        </label>
        {aiEnabled && (
          <div style={{ marginTop: '0.75rem' }}>
            <div className="form-field">
              <label htmlFor="ai-q">Question</label>
              <input id="ai-q" type="text" value={aiQuestion} onChange={(e) => setAiQuestion(e.target.value)} />
            </div>
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: '0.5rem' }}
              onClick={() => {
                const bill = calculateBill({
                  totalUnits: mainUnits,
                  category: activeConnection.category,
                  connectedLoadKw: activeConnection.connectedLoadKw,
                  customTariffs: tariffs,
                });
                const res = explainBillLocally(bill, aiQuestion, locale, 360);
                setAiAnswer(res.answer);
                setAiPayloadPreview(JSON.stringify(res.minimizedPayload, null, 2));
              }}
            >
              Explain Locally
            </button>
            {aiAnswer && (
              <div className="banner" style={{ marginTop: '0.65rem' }}>
                <p>{aiAnswer}</p>
                <details>
                  <summary>Minimized data shown (zero PII/service numbers)</summary>
                  <pre style={{ fontSize: '0.8rem', overflowX: 'auto' }}>{aiPayloadPreview}</pre>
                </details>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
