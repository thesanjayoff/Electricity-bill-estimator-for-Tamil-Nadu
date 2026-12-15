import { useEffect, useMemo, useState } from 'react';
import { AppliancesSolarView } from './components/AppliancesSolarView';
import { BillExplainerView } from './components/BillExplainerView';
import { HistoryCalibrationView } from './components/HistoryCalibrationView';
import { PrivacyLockView } from './components/PrivacyLockView';
import { ReadingsView } from './components/ReadingsView';
import { ToolsSubmeterUpdatesView } from './components/ToolsSubmeterUpdatesView';
import { APP_CONFIG } from './config/app';
import { createDemoHouseholdData, DemoHouseholdBundle } from './data/demoData';
import { I18nProvider, useI18n } from './i18n';
import { loadVaultState, saveVaultState } from './storage/db';
import { BUILTIN_TARIFF_VERSIONS } from './tariff/registry';
import { TariffVersion } from './tariff/types';

type TabKey = 'estimate' | 'readings' | 'history' | 'appliances' | 'tools' | 'privacy';

interface AppPersistedState extends DemoHouseholdBundle {
  activeConnectionId: string;
  customTariffs: TariffVersion[];
  reviewNoticeOrder: string | null;
}

function buildInitialState(): AppPersistedState {
  const demo = createDemoHouseholdData();
  return {
    ...demo,
    activeConnectionId: demo.connections[0].id,
    customTariffs: BUILTIN_TARIFF_VERSIONS,
    reviewNoticeOrder: null,
  };
}

function AppInner() {
  const { t, locale, toggleLocale } = useI18n();
  const [activeTab, setActiveTab] = useState<TabKey>('estimate');
  const [highContrast, setHighContrast] = useState(false);
  const [largeText, setLargeText] = useState(false);

  const [state, setState] = useState<AppPersistedState>(() => buildInitialState());
  const [pinLock, setPinLock] = useState<string>('');
  const [lockedScreen, setLockedScreen] = useState(false);
  const [unlockPinAttempt, setUnlockPinAttempt] = useState('');
  const [unlockError, setUnlockError] = useState('');

  useEffect(() => {
    loadVaultState<AppPersistedState>().then((res) => {
      if (res.status === 'pin_required') {
        setLockedScreen(true);
      } else if (res.status === 'ok' && res.data) {
        setState(res.data);
      }
    });
  }, []);

  useEffect(() => {
    if (!lockedScreen) {
      saveVaultState(state, pinLock || undefined).catch(() => undefined);
    }
  }, [state, pinLock, lockedScreen]);

  useEffect(() => {
    document.documentElement.dataset.contrast = highContrast ? 'high' : 'normal';
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.dataset.textScale = largeText ? 'large' : 'normal';
  }, [largeText]);

  const activeConnection = useMemo(
    () =>
      state.connections.find((c) => c.id === state.activeConnectionId) ??
      state.connections[0],
    [state.connections, state.activeConnectionId]
  );

  const latestBilledUnits = useMemo(() => {
    const connBills = state.bills.filter((b) => b.connectionId === activeConnection.id);
    return connBills[connBills.length - 1]?.unitsBilled ?? 430;
  }, [state.bills, activeConnection.id]);

  const titleName =
    locale === 'ta' ? `${APP_CONFIG.tamilName} (${APP_CONFIG.name})` : APP_CONFIG.name;

  const tabs: Array<{ id: TabKey; label: string }> = [
    { id: 'estimate', label: t('nav.estimate') },
    { id: 'readings', label: t('nav.readings') },
    { id: 'history', label: t('nav.history') },
    { id: 'appliances', label: t('nav.appliances') },
    { id: 'tools', label: t('nav.tools') },
    { id: 'privacy', label: t('nav.privacy') },
  ];

  if (lockedScreen) {
    return (
      <div className="app-shell">
        <main className="card" style={{ maxWidth: '420px', margin: '3rem auto' }}>
          <h1>{titleName} · Locked</h1>
          <div className="form-field">
            <label htmlFor="unlock-pin">Enter PIN to decrypt local database</label>
            <input
              id="unlock-pin"
              type="password"
              value={unlockPinAttempt}
              onChange={(e) => setUnlockPinAttempt(e.target.value)}
            />
          </div>
          {unlockError && <p style={{ color: 'var(--danger)' }}>{unlockError}</p>}
          <button
            type="button"
            className="btn btn-primary"
            style={{ marginTop: '0.75rem' }}
            onClick={async () => {
              const res = await loadVaultState<AppPersistedState>(unlockPinAttempt);
              if (res.status === 'ok' && res.data) {
                setState(res.data);
                setPinLock(unlockPinAttempt);
                setLockedScreen(false);
                setUnlockError('');
              } else {
                setUnlockError('Invalid PIN.');
              }
            }}
          >
            Unlock
          </button>
        </main>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">
        {t('app.skipToContent')}
      </a>

      <header className="app-header">
        <div className="brand-title">
          <img src="/icon.svg" alt="" width={40} height={40} />
          <div>
            <h1>{titleName}</h1>
            <p className="brand-subtitle">
              {t('app.tagline')} · <span className="badge">{t('common.demoBadge')}</span>
            </p>
          </div>
        </div>
        <div className="toolbar">
          <button type="button" className="btn" onClick={toggleLocale}>
            {t('common.language')}
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={highContrast}
            onClick={() => setHighContrast((v) => !v)}
          >
            {t('common.highContrast')}
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={largeText}
            onClick={() => setLargeText((v) => !v)}
          >
            {t('common.largeText')}
          </button>
        </div>
      </header>

      {state.reviewNoticeOrder && (
        <div className="banner banner-warn" role="status">
          {t('tariff.reviewNotice', { order: state.reviewNoticeOrder })}{' '}
          <button
            type="button"
            className="btn"
            onClick={() => setState((prev) => ({ ...prev, reviewNoticeOrder: null }))}
          >
            {t('common.close')}
          </button>
        </div>
      )}

      <nav className="nav-tabs" aria-label="Primary">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className="nav-tab"
            aria-current={activeTab === tab.id ? 'page' : undefined}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main id="main-content" tabIndex={-1}>
        {activeTab === 'estimate' && (
          <BillExplainerView
            tariffs={state.customTariffs}
            initialUnits={latestBilledUnits}
            initialCategory={activeConnection.category}
            initialLoadKw={activeConnection.connectedLoadKw}
          />
        )}

        {activeTab === 'readings' && (
          <ReadingsView
            connection={activeConnection}
            readings={state.readings}
            tariffs={state.customTariffs}
            onAddReading={(r) =>
              setState((prev) => ({
                ...prev,
                readings: [...prev.readings, { ...r, id: `r-${Date.now()}` }],
              }))
            }
            onUpdateNextReadingDate={(connectionId, nextDate) =>
              setState((prev) => ({
                ...prev,
                connections: prev.connections.map((c) =>
                  c.id === connectionId ? { ...c, manualNextReadingDate: nextDate } : c
                ),
              }))
            }
          />
        )}

        {activeTab === 'history' && (
          <HistoryCalibrationView
            connection={activeConnection}
            readings={state.readings}
            bills={state.bills}
            tariffs={state.customTariffs}
            onAddBill={(b) =>
              setState((prev) => ({
                ...prev,
                bills: [...prev.bills, { ...b, id: `bill-${Date.now()}` }],
              }))
            }
          />
        )}

        {activeTab === 'appliances' && (
          <AppliancesSolarView
            connection={activeConnection}
            appliances={state.appliances}
            baselineUnits={latestBilledUnits}
            tariffs={state.customTariffs}
            onAddAppliance={(app) =>
              setState((prev) => ({
                ...prev,
                appliances: [...prev.appliances, { ...app, id: `app-${Date.now()}` }],
              }))
            }
            onUpdateApplianceHours={(id, hoursPerDay, measuredBiMonthlyKwh) =>
              setState((prev) => ({
                ...prev,
                appliances: prev.appliances.map((a) =>
                  a.id === id ? { ...a, hoursPerDay, measuredBiMonthlyKwh } : a
                ),
              }))
            }
          />
        )}

        {activeTab === 'tools' && (
          <ToolsSubmeterUpdatesView
            connections={state.connections}
            activeConnection={activeConnection}
            tariffs={state.customTariffs}
            tenants={state.subMeterTenants}
            onSelectConnection={(id) =>
              setState((prev) => ({ ...prev, activeConnectionId: id }))
            }
            onImportSharedConnection={(conn) =>
              setState((prev) => ({
                ...prev,
                connections: [...prev.connections, { ...conn, id: `${conn.id}-shared-${Date.now()}` }],
              }))
            }
            onApplyTariffUpdate={(tariff) =>
              setState((prev) => ({
                ...prev,
                customTariffs: [...prev.customTariffs, tariff],
                reviewNoticeOrder: tariff.orderNumber,
              }))
            }
            onUpdateTenants={(nextTenants) =>
              setState((prev) => ({ ...prev, subMeterTenants: nextTenants }))
            }
          />
        )}

        {activeTab === 'privacy' && (
          <PrivacyLockView
            currentState={state}
            hasPinLock={pinLock.length > 0}
            onSetPinLock={async (pin) => {
              setPinLock(pin);
              await saveVaultState(state, pin || undefined);
            }}
            onRestoreState={(restored) => setState(restored as AppPersistedState)}
            onResetDemo={async () => {
              const fresh = buildInitialState();
              setState(fresh);
              await saveVaultState(fresh, pinLock || undefined);
            }}
          />
        )}
      </main>

      <footer className="app-footer">
        <div>{t('app.offlineReady')}</div>
        <div style={{ marginTop: '0.35rem' }}>
          <a href={APP_CONFIG.officialPortals.tnpdclHome} target="_blank" rel="noreferrer">
            TNPDCL Official Portal
          </a>{' '}
          ·{' '}
          <a href={APP_CONFIG.officialPortals.tnercOrders} target="_blank" rel="noreferrer">
            TNERC Tariff Orders
          </a>
        </div>
      </footer>
    </div>
  );
}

export function App() {
  return (
    <I18nProvider>
      <AppInner />
    </I18nProvider>
  );
}

export default App;
