import React, { useMemo, useState } from 'react';
import {
  ActualBillRecord,
  calibrateBillAgainstModel,
  parseBillOcrText,
} from '../calibration/billCalibration';
import { ConnectionProfile } from '../connections/manager';
import { buildUsageHeatmap, compareSamePeriodLastYear } from '../history/analytics';
import { useI18n } from '../i18n';
import { computeDailyConsumption, MeterReading } from '../readings/cycle';
import { TariffVersion } from '../tariff/types';

interface HistoryCalibrationViewProps {
  connection: ConnectionProfile;
  readings: MeterReading[];
  bills: ActualBillRecord[];
  tariffs: TariffVersion[];
  onAddBill: (bill: Omit<ActualBillRecord, 'id'>) => void;
}

export const HistoryCalibrationView: React.FC<HistoryCalibrationViewProps> = ({
  connection,
  readings,
  bills,
  tariffs,
  onAddBill,
}) => {
  const { locale } = useI18n();
  const connReadings = useMemo(
    () => readings.filter((r) => r.connectionId === connection.id),
    [readings, connection.id]
  );
  const connBills = useMemo(
    () => bills.filter((b) => b.connectionId === connection.id),
    [bills, connection.id]
  );

  const daily = useMemo(() => computeDailyConsumption(connReadings), [connReadings]);
  const heatmap = useMemo(() => buildUsageHeatmap(daily, 56), [daily]);
  const lastYearCmp = useMemo(
    () => compareSamePeriodLastYear(daily, '2026-10-30', '2026-12-15'),
    [daily]
  );

  const [billDate, setBillDate] = useState('2026-10-30');
  const [cycleStart, setCycleStart] = useState('2026-08-31');
  const [unitsBilled, setUnitsBilled] = useState(430);
  const [actualTotal, setActualTotal] = useState(1129);
  const [arrears, setArrears] = useState(0);
  const [ocrText, setOcrText] = useState('');

  const calibrations = useMemo(
    () => connBills.map((b) => ({ bill: b, cal: calibrateBillAgainstModel(b, tariffs) })),
    [connBills, tariffs]
  );

  const recent14 = daily.slice(-14);
  const maxDaily = Math.max(1, ...recent14.map((d) => d.kwh));

  return (
    <div>
      {/* Anomaly & Daily Chart */}
      <section className="card" aria-labelledby="history-charts-heading">
        <h2 id="history-charts-heading">
          {locale === 'ta' ? 'தினசரி பயன்பாடு & கடந்த ஆண்டு ஒப்பீடு' : 'Daily Trend, Heat Map & Year-on-Year'}
        </h2>

        {lastYearCmp.percentChange !== null && (
          <div
            className={`banner ${lastYearCmp.anomalyAlertEn ? 'banner-warn' : ''}`}
            role="status"
          >
            {locale === 'ta'
              ? lastYearCmp.anomalyAlertTa ??
                `கடந்த ஆண்டு இதே காலம்: ${lastYearCmp.lastYearUnits} kWh vs தற்போது ${lastYearCmp.currentUnits} kWh (${lastYearCmp.percentChange}%).`
              : lastYearCmp.anomalyAlertEn ??
                `Same period last year: ${lastYearCmp.lastYearUnits} kWh vs current ${lastYearCmp.currentUnits} kWh (${lastYearCmp.percentChange >= 0 ? '+' : ''}${lastYearCmp.percentChange}%).`}
          </div>
        )}

        <figure style={{ margin: '0 0 1rem 0' }}>
          <svg
            role="img"
            aria-label="Recent 14 days electricity consumption bar chart"
            viewBox="0 0 420 120"
            style={{ width: '100%', maxWidth: '520px', height: 'auto', background: 'var(--surface-alt)', borderRadius: '10px', padding: '6px' }}
          >
            <title>Recent 14 days daily kWh</title>
            {recent14.map((pt, idx) => {
              const barH = Math.max(4, (pt.kwh / maxDaily) * 85);
              const x = 10 + idx * 29;
              const y = 100 - barH;
              return (
                <g key={pt.date}>
                  <rect x={x} y={y} width={20} height={barH} rx={3} fill="var(--primary)" />
                  <text x={x + 10} y={114} fontSize="8" textAnchor="middle" fill="var(--text)">
                    {pt.date.slice(8, 10)}
                  </text>
                </g>
              );
            })}
          </svg>
          <figcaption style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            {locale === 'ta'
              ? 'கடந்த 14 நாட்களின் தினசரி மின்சாரப் பயன்பாடு (kWh)'
              : 'Recent 14 days daily kWh consumption'}
          </figcaption>
        </figure>

        <div>
          <h3 style={{ fontSize: '1rem' }}>
            {locale === 'ta' ? '56-நாள் பயன்பாட்டு வெப்ப வரைபடம்' : '56-Day Usage Heat Map'}
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }} role="list" aria-label="Usage heatmap">
            {heatmap.map((cell) => {
              const colors = ['#e5e7eb', '#bbf7d0', '#4ade80', '#16a34a', '#14532d'];
              return (
                <div
                  key={cell.date}
                  role="listitem"
                  title={`${cell.date}: ${cell.kwh} kWh`}
                  aria-label={`${cell.date}: ${cell.kwh} kWh`}
                  style={{
                    width: '20px',
                    height: '20px',
                    borderRadius: '4px',
                    background: colors[cell.level],
                    border: '1px solid var(--border)',
                  }}
                />
              );
            })}
          </div>
        </div>
      </section>

      {/* Enter Actual Bill & Calibration */}
      <section className="card" aria-labelledby="calibration-heading">
        <h2 id="calibration-heading">
          {locale === 'ta' ? 'அசல் TNPDCL பில் ஒப்பீடு & அளவுத்திருத்தம்' : 'Compare Actual TNPDCL Bill (Calibration)'}
        </h2>

        <div className="form-field" style={{ marginBottom: '0.75rem' }}>
          <label htmlFor="bill-ocr-paste">
            {locale === 'ta' ? 'பில் உரை/OCR நகலை ஒட்டவும் (விரும்பினால்)' : 'Bill text / OCR helper (paste to pre-fill & confirm)'}
          </label>
          <div className="toolbar">
            <input
              id="bill-ocr-paste"
              type="text"
              placeholder="TNPDCL Date: 2026-10-30 Units: 430 Total: Rs.1129"
              value={ocrText}
              onChange={(e) => setOcrText(e.target.value)}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn"
              onClick={() => {
                const parsed = parseBillOcrText(ocrText);
                if (parsed.unitsBilled !== undefined) setUnitsBilled(parsed.unitsBilled);
                if (parsed.actualTotalInr !== undefined) setActualTotal(parsed.actualTotalInr);
                if (parsed.billDate) setBillDate(parsed.billDate);
              }}
            >
              {locale === 'ta' ? 'விவரம் எடு' : 'Extract Fields'}
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onAddBill({
              connectionId: connection.id,
              billDate,
              cycleStartDate: cycleStart,
              cycleEndDate: billDate,
              unitsBilled,
              actualTotalInr: actualTotal,
              arrearsOrCreditInr: arrears !== 0 ? arrears : undefined,
              category: connection.category,
              connectedLoadKw: connection.connectedLoadKw,
            });
          }}
        >
          <div className="grid-3">
            <div className="form-field">
              <label htmlFor="cal-start">Cycle Start</label>
              <input id="cal-start" type="date" value={cycleStart} onChange={(e) => setCycleStart(e.target.value)} required />
            </div>
            <div className="form-field">
              <label htmlFor="cal-end">Bill Date</label>
              <input id="cal-end" type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} required />
            </div>
            <div className="form-field">
              <label htmlFor="cal-units">Billed Units (kWh)</label>
              <input id="cal-units" type="number" value={unitsBilled} onChange={(e) => setUnitsBilled(Number(e.target.value))} required />
            </div>
            <div className="form-field">
              <label htmlFor="cal-total">Actual Bill (₹)</label>
              <input id="cal-total" type="number" value={actualTotal} onChange={(e) => setActualTotal(Number(e.target.value))} required />
            </div>
            <div className="form-field">
              <label htmlFor="cal-arrears">Arrears / Credits (₹)</label>
              <input id="cal-arrears" type="number" value={arrears} onChange={(e) => setArrears(Number(e.target.value))} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ marginTop: '0.75rem' }}>
            {locale === 'ta' ? 'பில் சேமித்து ஒப்பிடு' : 'Save & Calibrate Bill'}
          </button>
        </form>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Bill Calibration History" style={{ marginTop: '0.9rem' }}>
          <table>
            <caption>{locale === 'ta' ? 'பில் வரலாறு & வேறுபாடு' : 'Bill History vs Model'}</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Units</th>
                <th scope="col">Actual (₹)</th>
                <th scope="col">Modeled (₹)</th>
                <th scope="col">Diff (₹)</th>
                <th scope="col">Diagnosis</th>
              </tr>
            </thead>
            <tbody>
              {calibrations.map(({ bill, cal }) => (
                <tr key={bill.id}>
                  <td>{bill.billDate}</td>
                  <td>{bill.unitsBilled}</td>
                  <td>₹{cal.actualTotalInr}</td>
                  <td>₹{cal.modeledTotalInr}</td>
                  <td>{cal.differenceInr >= 0 ? `+₹${cal.differenceInr}` : `-₹${Math.abs(cal.differenceInr)}`}</td>
                  <td>
                    {cal.likelyCauses.map((c) => (locale === 'ta' ? c.messageTa : c.messageEn)).join(' ')}
                    {cal.flagPotentialTariffError && (
                      <strong style={{ color: 'var(--danger)' }}> [Flagged for tariff review]</strong>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
