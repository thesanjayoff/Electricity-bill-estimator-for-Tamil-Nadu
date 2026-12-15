/**
 * Central application configuration.
 * Keep the brand name here so the entire app can be renamed from one place.
 */
export const APP_CONFIG = {
  name: 'Minkattanam',
  tamilName: 'மின்கட்டணம்',
  version: '1.0.0',
  /** Warn the user when active tariff data verification is older than this many days */
  tariffStalenessLimitDays: 90,
  /** Default Tamil Nadu bi-monthly billing cycle length in days */
  defaultBillingCycleDays: 60,
  /** Official TNPDCL payment & consumer portals (link-out only, never scraped) */
  officialPortals: {
    tnpdclHome: 'https://www.tnpdcl.org/',
    tnpdclQuickPay: 'https://www.tangedco.org/en/tangedco/online-services/online-payment/',
    tnercOrders: 'https://www.tnerc.gov.in/',
  },
  /** Telemetry and ads are strictly disabled by design */
  telemetryEnabled: false,
  adsEnabled: false,
} as const;
