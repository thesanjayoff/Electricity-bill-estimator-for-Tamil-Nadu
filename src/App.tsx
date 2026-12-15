import { useEffect, useState } from 'react';
import { APP_CONFIG } from './config/app';
import { I18nProvider, useI18n } from './i18n';
import { BillExplainerView } from './components/BillExplainerView';

type TabKey = 'estimate' | 'readings' | 'history' | 'appliances' | 'tools' | 'privacy';

function AppInner() {
  const { t, locale, toggleLocale } = useI18n();
  const [activeTab, setActiveTab] = useState<TabKey>('estimate');
  const [highContrast, setHighContrast] = useState(false);
  const [largeText, setLargeText] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.contrast = highContrast ? 'high' : 'normal';
  }, [highContrast]);

  useEffect(() => {
    document.documentElement.dataset.textScale = largeText ? 'large' : 'normal';
  }, [largeText]);

  const titleName = locale === 'ta' ? `${APP_CONFIG.tamilName} (${APP_CONFIG.name})` : APP_CONFIG.name;

  const tabs: Array<{ id: TabKey; label: string }> = [
    { id: 'estimate', label: t('nav.estimate') },
    { id: 'readings', label: t('nav.readings') },
    { id: 'history', label: t('nav.history') },
    { id: 'appliances', label: t('nav.appliances') },
    { id: 'tools', label: t('nav.tools') },
    { id: 'privacy', label: t('nav.privacy') },
  ];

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
            <p className="brand-subtitle">{t('app.tagline')}</p>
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
        {activeTab === 'estimate' && <BillExplainerView />}
        {activeTab !== 'estimate' && (
          <section className="card">
            <h2>{tabs.find((x) => x.id === activeTab)?.label}</h2>
            <p>{t('app.offlineReady')}</p>
          </section>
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
