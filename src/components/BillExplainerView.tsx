import React, { useMemo, useState } from 'react';
import { APP_CONFIG } from '../config/app';
import { useI18n } from '../i18n';
import { calculateBill } from '../tariff/engine';
import {
  BUILTIN_TARIFF_VERSIONS,
  getLatestTariff,
  getTariffStaleness,
} from '../tariff/registry';
import { TariffCategoryCode, TariffVersion } from '../tariff/types';

interface BillExplainerViewProps {
  tariffs?: TariffVersion[];
  initialUnits?: number;
  initialCategory?: TariffCategoryCode;
  initialLoadKw?: number;
}

export const BillExplainerView: React.FC<BillExplainerViewProps> = ({
  tariffs = BUILTIN_TARIFF_VERSIONS,
  initialUnits = 420,
  initialCategory = 'LT-IA',
  initialLoadKw = 2,
}) => {
  const { t, locale } = useI18n();
  const [category, setCategory] = useState<TariffCategoryCode>(initialCategory);
  const [units, setUnits] = useState<number>(initialUnits);
  const [loadKw, setLoadKw] = useState<number>(initialLoadKw);
  const [cycleDays, setCycleDays] = useState<number>(60);
  const [startDate, setStartDate] = useState<string>('2026-09-01');
  const [endDate, setEndDate] = useState<string>('2026-10-30');
  const [compareVersionId, setCompareVersionId] = useState<string>('tnerc-cpi-2025');

  const estimate = useMemo(
    () =>
      calculateBill({
        totalUnits: units,
        category,
        connectedLoadKw: loadKw,
        cycleDays,
        cycleStartDate: startDate,
        cycleEndDate: endDate,
        customTariffs: tariffs,
      }),
    [units, category, loadKw, cycleDays, startDate, endDate, tariffs]
  );

  const comparison = useMemo(
    () =>
      calculateBill({
        totalUnits: units,
        category,
        connectedLoadKw: loadKw,
        cycleDays,
        forceTariffVersionId: compareVersionId,
        customTariffs: tariffs,
      }),
    [units, category, loadKw, cycleDays, compareVersionId, tariffs]
  );

  const latestTariff = getLatestTariff(tariffs);
  const staleness = getTariffStaleness(
    latestTariff,
    new Date().toISOString().slice(0, 10),
    APP_CONFIG.tariffStalenessLimitDays
  );

  const steps = locale === 'ta' ? estimate.tamilExplanationSteps : estimate.explanationSteps;
  const deltaVsCompare = estimate.totalPayable - comparison.totalPayable;

  return (
    <div>
      <div className="banner banner-warn" role="note">
        <strong>{locale === 'ta' ? 'முக்கிய அறிவிப்பு:' : 'Important:'}</strong>{' '}
        {t('app.unofficialNotice')}
      </div>

      <div className="banner">
        <div>
          {t('tariff.verifiedBanner', {
            date: estimate.primaryTariff.retrievalDate,
            order: estimate.primaryTariff.orderNumber,
          })}
        </div>
        {staleness.isStale && (
          <div style={{ color: 'var(--accent)', fontWeight: 700, marginTop: '0.35rem' }}>
            {t('tariff.staleWarning', {
              days: staleness.ageDays,
              limit: staleness.limitDays,
            })}
          </div>
        )}
        {estimate.primaryTariff.conflictNotes && (
          <div style={{ marginTop: '0.35rem', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            <strong>{t('tariff.conflictNote')}:</strong> {estimate.primaryTariff.conflictNotes}
          </div>
        )}
      </div>

      <section className="card" aria-labelledby="estimator-inputs-heading">
        <h2 id="estimator-inputs-heading">
          {locale === 'ta' ? 'மின்கட்டண மதிப்பீடு & விளக்கம்' : 'Bill Estimator & Breakdown'}
        </h2>
        <div className="grid-2">
          <div className="form-field">
            <label htmlFor="est-category">{t('tariff.category')}</label>
            <select
              id="est-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TariffCategoryCode)}
            >
              <option value="LT-IA">LT-IA · Domestic / வீட்டு இணைப்பு</option>
              <option value="LT-V">LT-V · Commercial / வணிகம்</option>
              <option value="LT-IIIA-1">LT-IIIA(1) · Cottage & Micro / குடிசைத்தொழில்</option>
              <option value="LT-IIIA-2">LT-IIIA(2) · Powerloom / விசைத்தறி</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="est-units">{t('tariff.units')}</label>
            <input
              id="est-units"
              type="number"
              min={0}
              max={10000}
              value={units}
              onChange={(e) => setUnits(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div className="form-field">
            <label htmlFor="est-load">{t('tariff.connectedLoad')}</label>
            <input
              id="est-load"
              type="number"
              min={0.5}
              max={50}
              step={0.5}
              value={loadKw}
              onChange={(e) => setLoadKw(Math.max(0.5, Number(e.target.value) || 1))}
            />
          </div>
          <div className="form-field">
            <label htmlFor="est-days">{t('tariff.cycleDays')}</label>
            <input
              id="est-days"
              type="number"
              min={1}
              max={180}
              value={cycleDays}
              onChange={(e) => setCycleDays(Math.max(1, Number(e.target.value) || 60))}
            />
          </div>
          <div className="form-field">
            <label htmlFor="est-start">{locale === 'ta' ? 'சுழற்சி தொடக்கம்' : 'Cycle Start Date'}</label>
            <input
              id="est-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
          <div className="form-field">
            <label htmlFor="est-end">{locale === 'ta' ? 'சுழற்சி முடிவு' : 'Cycle End Date'}</label>
            <input
              id="est-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="estimate-summary-heading">
        <h2 id="estimate-summary-heading">
          {locale === 'ta' ? 'மதிப்பீட்டு சுருக்கம் (அதிகாரப்பூர்வமற்றது)' : 'Estimate Summary (Unofficial)'}
        </h2>
        <div className="grid-3">
          <div className="metric-box">
            <span className="metric-label">{t('tariff.payableTotal')}</span>
            <span className="metric-value-lg">₹{estimate.totalPayable.toLocaleString('en-IN')}</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">{t('tariff.underlyingTotal')}</span>
            <span className="metric-value">₹{estimate.approvedEnergyCharge.toFixed(0)}</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">{t('tariff.subsidyAbsorbed')}</span>
            <span className="metric-value" style={{ color: 'var(--success)' }}>
              -₹{estimate.subsidyAbsorbed.toFixed(0)}
            </span>
          </div>
          <div className="metric-box">
            <span className="metric-label">{t('tariff.freeUnits')}</span>
            <span className="metric-value">{estimate.freeUnitsApplied}</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">{t('tariff.fixedCharges')}</span>
            <span className="metric-value">₹{estimate.fixedCharge.toFixed(0)}</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">{t('tariff.otherCharges')}</span>
            <span className="metric-value">₹{estimate.otherChargesTotal.toFixed(0)}</span>
          </div>
        </div>
      </section>

      <section className="card" aria-labelledby="slab-table-heading">
        <h2 id="slab-table-heading">{t('tariff.slabBreakdown')}</h2>
        {estimate.segments.map((seg, idx) => (
          <div key={`${seg.tariffVersionId}-${idx}`} style={{ marginBottom: '0.85rem' }}>
            <p style={{ fontWeight: 600 }}>
              {locale === 'ta' ? seg.tamilScheduleLabel : seg.scheduleLabel} · {seg.segmentFrom} →{' '}
              {seg.segmentTo} ({seg.days} {locale === 'ta' ? 'நாட்கள்' : 'days'})
            </p>
            <div className="table-scroll" tabIndex={0} role="region" aria-label={t('tariff.slabBreakdown')}>
              <table>
                <caption>
                  {seg.orderNumber} ({seg.proratedUnits} kWh)
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{locale === 'ta' ? 'அடுக்கு' : 'Slab'}</th>
                    <th scope="col">{locale === 'ta' ? 'யூனிட்கள்' : 'Units'}</th>
                    <th scope="col">{locale === 'ta' ? 'ஆணைய விலை' : 'Regulator Rate'}</th>
                    <th scope="col">{locale === 'ta' ? 'நுகர்வோர் விலை' : 'Payable Rate'}</th>
                    <th scope="col">{locale === 'ta' ? 'மானியம்' : 'Subsidy'}</th>
                    <th scope="col">{locale === 'ta' ? 'தொகை' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody>
                  {seg.slabLines.map((line) => (
                    <tr key={`${line.fromUnit}-${line.toUnit}`}>
                      <td>
                        {line.fromUnit}–{line.toUnit}{' '}
                        {line.isFreeSlab && (
                          <span className="badge badge-free">
                            {locale === 'ta' ? 'இலவசம்' : 'FREE'}
                          </span>
                        )}
                      </td>
                      <td>{line.unitsInSlab}</td>
                      <td>₹{line.approvedRate.toFixed(2)}</td>
                      <td>₹{line.consumerRate.toFixed(2)}</td>
                      <td>₹{line.subsidyAmount.toFixed(2)}</td>
                      <td>
                        <strong>₹{line.consumerAmount.toFixed(2)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}

        <h3>{t('tariff.howCalculated')}</h3>
        <ol>
          {steps.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      </section>

      <section className="card" aria-labelledby="compare-heading">
        <h2 id="compare-heading">{t('tariff.whatIfVersion')}</h2>
        <div className="grid-2">
          <div className="form-field">
            <label htmlFor="compare-select">
              {locale === 'ta' ? 'ஒப்பிட வேண்டிய கட்டண பதிப்பு' : 'Comparison Tariff Version'}
            </label>
            <select
              id="compare-select"
              value={compareVersionId}
              onChange={(e) => setCompareVersionId(e.target.value)}
            >
              {tariffs.map((tv) => (
                <option key={tv.id} value={tv.id}>
                  {tv.versionLabel} ({tv.effectiveFrom})
                </option>
              ))}
            </select>
          </div>
          <div className="metric-box">
            <span className="metric-label">
              {locale === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட பதிப்பில் பில்' : 'Bill under selected tariff'}
            </span>
            <span className="metric-value">₹{comparison.totalPayable.toLocaleString('en-IN')}</span>
            <div style={{ fontSize: '0.88rem', marginTop: '0.25rem' }}>
              {deltaVsCompare === 0
                ? locale === 'ta'
                  ? 'தற்போதைய மதிப்பீட்டுடன் சமம்'
                  : 'Same consumer payable as current estimate'
                : deltaVsCompare < 0
                ? locale === 'ta'
                  ? `தற்போதைய விதியில் ₹${Math.abs(deltaVsCompare)} சேமிப்பு (இலவச யூனிட்: ${estimate.freeUnitsApplied} vs ${comparison.freeUnitsApplied})`
                  : `₹${Math.abs(deltaVsCompare)} lower today (free units: ${estimate.freeUnitsApplied} vs ${comparison.freeUnitsApplied})`
                : locale === 'ta'
                ? `தற்போதைய விதியில் ₹${deltaVsCompare} அதிகம்`
                : `₹${deltaVsCompare} higher today`}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
