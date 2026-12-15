# Minkattanam (மின்கட்டணம்)

> **Unofficial Disclaimer:** Minkattanam is an **unofficial** electricity bill estimator for Tamil Nadu households. Your official **TNPDCL** (formerly TANGEDCO) bill always prevails. This project is not affiliated with, endorsed by, or connected to TNPDCL or TNERC, and does not provide financial, tax, or legal advice.

## Why an Offline-First PWA?

Minkattanam is built as a **mobile-first, offline-first Progressive Web App (PWA)** using React, TypeScript, Vite, a Service Worker, IndexedDB, and the Web Crypto API:
- **Zero app-store friction:** Installs directly on Android, iOS, and desktop browsers in Tamil Nadu with a ~113 KB gzipped bundle and zero ads, trackers, or telemetry.
- **100% offline execution:** All tariff calculations, forecasts, Tamil/English voice digit parsing, on-device 7-segment/drum meter OCR, iCalendar (`.ics`) generation, and AES-256-GCM encryption run strictly in the browser/device.
- **Single-constant branding:** The app name (`Minkattanam` / `மின்கட்டணம்`), staleness warning threshold (`90` days), and official TNPDCL/TNERC link-outs live in [`src/config/app.ts`](src/config/app.ts) so the app can be renamed from one place.

## Quick Start

```bash
npm install
npm run dev        # Start local dev server
npm test           # Run all 8 Vitest unit/integration test suites
npm run build      # Type-check and build offline-ready PWA bundle
npm run evaluate   # Run reproducible evaluation & backtesting suite
```

On first run, Minkattanam loads an **18-month demo household** (`Chennai Home`, `Parents' Home · Madurai`, and `Ground Floor Tailoring Shop` under LT-V) with historical readings, calibrated bills, a 500-unit threshold crossing, an appliance list, and a tenant sub-meter setup.

## Features Implemented

1. **Versioned Tariff Engine (`src/tariff/` & `src/data/tariffs/`)**:
   - Separates **(a) TNERC regulator-approved rates**, **(b) GoTN subsidy & free-unit rules**, **(c) fixed charges by connected load**, and **(d) other charges**.
   - Encodes historical and 2026 rules (`2022-09-10` TO 7/2022, `2023-07-01` CPI, `2024-07-01` CPI, `2025-07-01` TO 6/2025 CPI, `2026-05-10` GoTN G.O. (Ms) No. 50 200-free-unit expansion for ≤500 units, `2026-07-01` retrospective 3.48% CPI + GoTN absorption).
   - Supports **LT-IA (Domestic)**, **LT-V (Commercial)**, **LT-IIIA(1) (Cottage & Micro)**, and **LT-IIIA(2) (Powerloom)** as data, mid-cycle policy date splitting, and unusual cycle-length pro-rating.
   - Displays `"Tariff data last verified on <date>, based on <order>"` and warns when data age exceeds `tariffStalenessLimitDays`.
2. **Threshold & Cliff Analysis (`src/tariff/threshold.ts`)**:
   - Models the **500-unit cliff** under G.O. (Ms) No. 50 (₹1,570 at 500 units with 200 free units vs ₹2,048 at 501 units with 100 free units — an immediate **₹478 jump**), units remaining, and safe daily kWh pace.
3. **Readings, Plausibility & Cycle Detection (`src/readings/cycle.ts`)**:
   - Detects cycles automatically, handles manual TNPDCL reading date overrides, and flags lower readings, large jumps, 5-digit mechanical meter rollovers, and meter replacements.
4. **Seasonality-Aware Forecasting & Backtesting (`src/forecast/`)**:
   - Combines in-cycle pace with Tamil Nadu monthly seasonality (`TN_MONTHLY_SEASONALITY`) to emit a median forecast, **80% prediction interval**, bill range, and calm cliff-crossing warnings.
5. **Bill Calibration & Year-on-Year Analytics (`src/calibration/`, `src/history/`)**:
   - Reconstructs actual TNPDCL bills, diagnoses differences (rounding, arrears/credits, billing days, connected load mismatch, or potential tariff rule gap), and shows 14-day bar charts, 56-day heatmaps, and year-on-year anomaly alerts.
6. **Tamil & English Accessibility, Voice Entry & `.ics` Reminders (`src/i18n/`, `src/voice/`, `src/reminders/`)**:
   - Full Tamil (`ta`) and English (`en`) UI, High Contrast mode, Large Text mode, 48px+ touch targets, Tamil & English spoken digit parsing (`இரண்டு மூன்று நான்கு ஐந்து ஆறு` / `two three four five six`) with mandatory confirmation modal, and offline RFC 5545 `.ics` reminder export.
7. **On-Device Meter Photo OCR & Multi-Connection Sharing (`src/vision/`, `src/connections/`)**:
   - Local grayscale 7-segment / mechanical drum recognizer with mandatory confirmation modal, plus accountless AES-GCM encrypted family invitation sharing (read or edit, excluding service numbers by default).
8. **Appliance Calibration, Ranked Savings, Rooftop Solar & EV (`src/appliances/`, `src/scenarios/`)**:
   - Starter appliance library (labeled as typical ranges), plug-in watt-meter overrides, unexplained-share diagnosis, ranked ₹/effort savings ideas computed through the real tariff, PM Surya Ghar + TNERC net-metering rooftop solar scenario, and EV/inverter loss impact.
9. **Tenant Sub-Meter Splitter, Signed Updates, Energy Monitor & Guarded AI (`src/submeter/`, `src/tariff/updater.ts`, `src/monitor/`, `src/ai/`)**:
   - Largest-remainder rupee allocation summing exactly to the main bill with printable statements and TNERC Supply Code notice.
   - ECDSA P-256 SHA-256 signed tariff update verifier rejecting tampered files and showing diffs before confirmation.
   - Home Assistant / MQTT / CSV energy monitor ingestion with ESP32 non-invasive CT clamp safety warnings.
   - Optional Local AI Explainer (**OFF by default**): tariff engine computes all numbers, cites order provenance, and previews minimized zero-PII payloads.

## Tariff Data Format & Adding a New Official Order

1. Copy [`src/data/tariffs/TEMPLATE_tariff.json`](src/data/tariffs/TEMPLATE_tariff.json) to `src/data/tariffs/YYYY-MM-DD_order-slug.json`.
2. Fill `orderNumber`, `orderDate`, `effectiveFrom`, `effectiveTo`, `sourceUrl`, `retrievalDate`, `verificationStatus`, `conflictNotes`, and `categories`.
3. Register the JSON in [`src/tariff/registry.ts`](src/tariff/registry.ts) and run `npm test` (which invokes `validateTariffVersion` to verify contiguous slabs, non-negative monotonic rates, and date ranges) and `diffTariffVersions` to inspect changes.
4. For over-the-air / manual file updates, sign the tariff JSON using `signTariffUpdate()` from [`src/tariff/updater.ts`](src/tariff/updater.ts) (ECDSA P-256).

### Official Sources & Verification Dates

| Version ID | Order / Rule | Effective From | Verified Date | Source |
|---|---|---|---|---|
| `tnerc-to7-2022` | TNERC Tariff Order No. 7 of 2022 | 2022-09-10 | 2026-12-15 | https://www.tnerc.gov.in/ |
| `tnerc-cpi-2023` | TNERC CPI Revision 2023-24 (2.18%, GoTN domestic absorbed) | 2023-07-01 | 2026-12-15 | https://www.tnerc.gov.in/ |
| `tnerc-cpi-2024` | TNERC CPI Revision 2024-25 (4.83%) | 2024-07-01 | 2026-12-15 | https://www.tnerc.gov.in/ |
| `tnerc-cpi-2025` | TNERC Tariff Order No. 6 of 2025 (CPI 3.16%, GoTN domestic absorbed) | 2025-07-01 | 2026-12-15 | https://www.tnerc.gov.in/ |
| `gotn-go50-2026` | GoTN G.O. (Ms) No. 50 (200 free units for ≤500 units) | 2026-05-10 | 2026-12-15 | https://www.tnpdcl.org/ |
| `tnerc-cpi-2026` | TNERC CPI Revision 2026-27 (3.48% retrospective + GoTN absorption) | 2026-07-01 | 2026-12-15 | https://www.tnerc.gov.in/ |

## Privacy & Security Design

- **Encryption at rest:** All user state (connections, optional service numbers, readings, bills) is encrypted via Web Crypto **AES-256-GCM** using either a local non-exportable device key or a **PBKDF2-SHA256 (120,000 iterations)** key when PIN lock is enabled.
- **Zero portal scraping or telemetry:** Never logs into or scrapes TNPDCL portals; never sends network beacons or analytics.
- **Untrusted input hardening:** Imported backups, family share invites, and tariff updates are size-bounded, schema-validated, and cryptographically verified before acceptance.
- **DPDP Act rights:** Full encrypted export and one-click local deletion are available in the **Privacy & Lock** tab.

## Evaluation Results (`npm run evaluate`)

Observed output from running `npm test` (28/28 tests passing across 8 suites) and `npm run evaluate`:

| Benchmark | Scope | Observed Result |
|---|---|---|
| **Bill Reconstruction** | 30 anonymized bills (`realBills30.json`: low, free-slab, 500/501 cliff, mid-cycle split, 30d/90d cycles, LT-IA/LT-V/LT-IIIA) | **30 / 30 exact matches** (max abs error: **₹0**) |
| **2026 Policy Replay** | 450 units across 2025 → May 2026 G.O. 50 → Jul 2026 CPI | **₹1,490** (100 free) → **₹1,255** (200 free) → **₹1,255** payable (**₹1,130** GoTN subsidy absorbed) |
| **Forecast Backtest** | 20 synthetic TN histories (120 cycles/horizon) at Days 10, 20, 30, 40, 50 | Overall 80% coverage: **91.5%**; beats naive linear at every horizon (Day 10 MAE: **6.0u / ₹52** vs naive **24.3u / ₹201**; Day 50 MAE: **2.0u / ₹21** vs **4.8u / ₹43**; Day 50 cliff accuracy: **98.3%**) |
| **Meter Photo OCR** | 200 synthetic frames (100 digital LCD, 100 mechanical drum, varied lighting/noise) | Before confirm: **93.5%** (digital **87.0%**, mechanical **100%**); After mandatory confirm: **100%** |
| **Appliance Calibration** | 5 household meter totals against starter appliance profile | Unexplained shares computed transparently (`-17.8%` to `-56.1%`, prompting watt-meter / duty-cycle refinement) |
| **Savings Advice** | 3 baselines (`515u`, `480u`, `540u`) | 515u AC 1h trim saves **₹842** (crosses below 500-unit cliff); 480u saves **₹340**; 540u saves **₹894** |
| **Sub-Meter Splitting** | Multi-tenant allocation (`510 kWh`, `₹2,124`) | Exact sum check: **₹2,124 === ₹2,124** |
| **Security & Tamper** | AES-GCM PII hiding + ECDSA tampered tariff rejection | Plaintext PII absent from ciphertext (`true`); tampered tariff update rejected (`true`) |

## Known Limitations

- **Synthetic vs. longitudinal field validation:** The 20-household forecast backtest, 200-frame meter OCR benchmark, 5-household appliance calibration, and 3-household savings checks above are reproducible synthetic benchmarks. A 3–4 month live user study with 10+ Tamil and English households and real camera-phone meter photos under outdoor glare/perspective skew remains an open field-evaluation step before broad public rollout.
- **Meter photo ROI framing:** The on-device 7-segment recognizer expects the meter LCD/drum digits to be reasonably centered in the cropped image frame and always requires user confirmation before saving.
- **Category coverage:** Domestic (`LT-IA`) is modeled in full detail; `LT-V`, `LT-IIIA(1)`, and `LT-IIIA(2)` are encoded as baseline single/two-slab schedules and should be verified against site-specific sanctioned demand/TOU rules for large commercial connections.
