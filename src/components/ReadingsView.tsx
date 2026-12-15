import React, { useMemo, useRef, useState } from 'react';
import { APP_CONFIG } from '../config/app';
import { ConnectionProfile } from '../connections/manager';
import { forecastCycleBill } from '../forecast/forecaster';
import { useI18n } from '../i18n';
import {
  computeDailyConsumption,
  detectBillingCycle,
  MeterReading,
  validateReadingPlausibility,
} from '../readings/cycle';
import { generateIcsFeed } from '../reminders/ics';
import { analyzeThresholds } from '../tariff/threshold';
import { TariffVersion } from '../tariff/types';
import { recognizeMeterDigits } from '../vision/meterOcr';
import { parseSpokenMeterReading } from '../voice/voiceParser';

interface ReadingsViewProps {
  connection: ConnectionProfile;
  readings: MeterReading[];
  tariffs: TariffVersion[];
  onAddReading: (reading: Omit<MeterReading, 'id'>) => void;
  onUpdateNextReadingDate: (connectionId: string, nextDate: string) => void;
}

export const ReadingsView: React.FC<ReadingsViewProps> = ({
  connection,
  readings,
  tariffs,
  onAddReading,
  onUpdateNextReadingDate,
}) => {
  const { t, locale } = useI18n();
  const connReadings = useMemo(
    () => readings.filter((r) => r.connectionId === connection.id),
    [readings, connection.id]
  );

  const cycle = useMemo(
    () =>
      detectBillingCycle({
        readings: connReadings,
        lastBillDate: connection.lastBillDate,
        typicalCycleDays: connection.typicalCycleDays,
        manualNextReadingDate: connection.manualNextReadingDate,
        referenceDateIso: '2026-12-15',
      }),
    [connReadings, connection]
  );

  const daily = useMemo(() => computeDailyConsumption(connReadings), [connReadings]);

  const thresholds = useMemo(
    () =>
      analyzeThresholds({
        currentUnits: cycle.unitsUsedInCycle,
        elapsedDays: cycle.elapsedDays,
        totalCycleDays: cycle.cycleLengthDays,
        category: connection.category,
        connectedLoadKw: connection.connectedLoadKw,
        cycleStartDate: cycle.cycleStartDate,
        cycleEndDate: cycle.expectedNextReadingDate,
        customTariffs: tariffs,
      }),
    [cycle, connection, tariffs]
  );

  const forecast = useMemo(
    () =>
      forecastCycleBill({
        unitsUsedSoFar: cycle.unitsUsedInCycle,
        elapsedDays: cycle.elapsedDays,
        totalCycleDays: cycle.cycleLengthDays,
        cycleStartDate: cycle.cycleStartDate,
        cycleEndDate: cycle.expectedNextReadingDate,
        category: connection.category,
        connectedLoadKw: connection.connectedLoadKw,
        dailyHistory: daily,
        customTariffs: tariffs,
      }),
    [cycle, connection, daily, tariffs]
  );

  const [valueInput, setValueInput] = useState<string>(
    String(Math.round(cycle.latestReadingKwh + 8))
  );
  const [dateInput, setDateInput] = useState<string>('2026-12-15T14:00');
  const [isRollover, setIsRollover] = useState(false);
  const [isReplacement, setIsReplacement] = useState(false);
  const [oldFinalKwh, setOldFinalKwh] = useState<string>('');
  const [overrideNextDate, setOverrideNextDate] = useState<string>(
    connection.manualNextReadingDate ?? cycle.expectedNextReadingDate
  );

  // Voice & OCR confirm dialog state
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null);
  const [confirmSource, setConfirmSource] = useState<'voice' | 'photo'>('voice');
  const [pendingDigits, setPendingDigits] = useState<string>('');
  const [voiceTranscript, setVoiceTranscript] = useState<string>('');
  const [ocrMeta, setOcrMeta] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string>('');

  const candidateReading: Omit<MeterReading, 'id'> = {
    connectionId: connection.id,
    valueKwh: Number(valueInput),
    timestampIso: dateInput.length === 16 ? `${dateInput}:00Z` : dateInput,
    source: 'manual',
    isMeterRollover: isRollover,
    isMeterReplacement: isReplacement,
    oldMeterFinalKwh: isReplacement && oldFinalKwh ? Number(oldFinalKwh) : undefined,
  };

  const plausibility = useMemo(
    () => validateReadingPlausibility(candidateReading, connReadings, '2026-12-15T23:59:59Z'),
    [candidateReading, connReadings]
  );

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(candidateReading.valueKwh) || candidateReading.valueKwh < 0) return;
    onAddReading(candidateReading);
    setStatusMessage(
      locale === 'ta'
        ? `மீட்டர் அளவு ${candidateReading.valueKwh} kWh சேமிக்கப்பட்டது.`
        : `Saved reading ${candidateReading.valueKwh} kWh.`
    );
  };

  const openConfirmModal = (src: 'voice' | 'photo', digits: string, meta: string) => {
    setConfirmSource(src);
    setPendingDigits(digits);
    setOcrMeta(meta);
    confirmDialogRef.current?.showModal();
  };

  const handleVoiceCapture = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      // Offline / desktop fallback using interactive transcript input
      const parsed = parseSpokenMeterReading(
        voiceTranscript || (locale === 'ta' ? 'இரண்டு மூன்று நான்கு ஐந்து ஆறு' : 'two three four five six')
      );
      openConfirmModal(
        'voice',
        parsed.valueKwh !== null ? String(parsed.valueKwh) : '',
        `Transcript: "${parsed.rawTranscript}"`
      );
      return;
    }

    const rec = new (SpeechRec as new () => {
      lang: string;
      interimResults: boolean;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      start: () => void;
    })();
    rec.lang = locale === 'ta' ? 'ta-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const txt = ev.results[0]?.[0]?.transcript ?? '';
      setVoiceTranscript(txt);
      const parsed = parseSpokenMeterReading(txt);
      openConfirmModal(
        'voice',
        parsed.valueKwh !== null ? String(parsed.valueKwh) : '',
        `Transcript: "${txt}"`
      );
    };
    rec.onerror = () => {
      setStatusMessage(
        locale === 'ta'
          ? 'குரல் பதிவு கிடைக்கவில்லை. கீழே உள்ள உரையில் தட்டச்சு செய்து முயற்சிக்கவும்.'
          : 'Microphone unavailable; enter spoken words in the voice text box below.'
      );
    };
    rec.start();
  };

  const handlePhotoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6_000_000) {
      setStatusMessage('Photo exceeds 6 MB limit.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const w = 160;
      const h = 48;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        const pixels = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i += 1) {
          pixels[i] = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]);
        }
        const ocr = recognizeMeterDigits({ width: w, height: h, pixels }, 5);
        openConfirmModal(
          'photo',
          ocr.digits,
          `Style: ${ocr.meterStyle} · Confidence: ${Math.round(ocr.confidence * 100)}%`
        );
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleDownloadIcs = () => {
    const ics = generateIcsFeed([
      {
        id: `${connection.id}-read-${cycle.expectedNextReadingDate}`,
        title: `Meter Reading (${connection.label})`,
        dateIso: cycle.expectedNextReadingDate,
        description: `Used ${cycle.unitsUsedInCycle} kWh so far. Forecast median: ${forecast.medianUnits} kWh (₹${forecast.medianBill}).`,
        category: 'meter_reading',
      },
      {
        id: `${connection.id}-due-${cycle.expectedNextReadingDate}`,
        title: `TNPDCL Payment Window (${connection.label})`,
        dateIso: cycle.expectedNextReadingDate,
        description: `Pay via official TNPDCL channel if bill is generated.`,
        category: 'bill_due',
      },
    ]);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${connection.id}-reminders.ics`;
    link.click();
  };

  const last7Units = useMemo(
    () => Math.round(daily.slice(-7).reduce((acc, d) => acc + d.kwh, 0) * 10) / 10,
    [daily]
  );

  return (
    <div>
      {/* Quick "Units Left Before Threshold" Widget + Forecast */}
      <section className="card" aria-labelledby="cycle-widget-heading">
        <h2 id="cycle-widget-heading">
          {connection.label} · {locale === 'ta' ? 'தற்போதைய சுழற்சி' : 'Current Cycle & Forecast'}
        </h2>
        <div className="grid-3">
          <div className="metric-box">
            <span className="metric-label">
              {locale === 'ta' ? 'இதுவரை பயன்படுத்தியது' : 'Units Used So Far'}
            </span>
            <span className="metric-value">{cycle.unitsUsedInCycle} kWh</span>
            <span className="metric-label">
              {cycle.elapsedDays}/{cycle.cycleLengthDays} {locale === 'ta' ? 'நாட்கள்' : 'days'} ·{' '}
              {cycle.currentDailyPace} kWh/day
            </span>
          </div>
          <div className="metric-box">
            <span className="metric-label">
              {locale === 'ta' ? 'அடுத்த மீட்டர் கணக்கீடு' : 'Next Reading Forecast (Estimate)'}
            </span>
            <span className="metric-value-lg">₹{forecast.medianBill.toLocaleString('en-IN')}</span>
            <span className="metric-label">
              80% {locale === 'ta' ? 'வரம்பு' : 'range'}: ₹{forecast.low80Bill}–₹{forecast.high80Bill}{' '}
              ({forecast.low80Units}–{forecast.high80Units} kWh)
            </span>
          </div>
          {thresholds.majorCliff && (
            <div className="metric-box">
              <span className="metric-label">{t('threshold.title')}</span>
              <span className="metric-value">{thresholds.majorCliff.unitsRemaining} kWh</span>
              <span className="metric-label">
                {t('threshold.unitsRemaining', {
                  units: thresholds.majorCliff.unitsRemaining,
                  limit: thresholds.majorCliff.thresholdUnits,
                })}
              </span>
            </div>
          )}
        </div>

        {thresholds.majorCliff && (
          <div className="banner" style={{ marginTop: '0.75rem' }}>
            <div>
              {t('threshold.cliffJump', {
                limit: thresholds.majorCliff.thresholdUnits,
                impact: thresholds.majorCliff.cliffJumpInr,
                fromFree: thresholds.majorCliff.freeUnitsAtThreshold,
                toFree: thresholds.majorCliff.freeUnitsAbove,
              })}
            </div>
            {thresholds.majorCliff.maxDailyPaceToStayBelow !== null && (
              <div style={{ marginTop: '0.25rem', fontWeight: 600 }}>
                {t('threshold.safeDailyPace', {
                  pace: thresholds.majorCliff.maxDailyPaceToStayBelow,
                  limit: thresholds.majorCliff.thresholdUnits,
                })}
              </div>
            )}
          </div>
        )}

        {(locale === 'ta' ? forecast.calmWarningTa : forecast.calmWarningEn) && (
          <div className="banner banner-warn" role="status">
            {locale === 'ta' ? forecast.calmWarningTa : forecast.calmWarningEn}
          </div>
        )}
      </section>

      {/* Log Reading + Voice + Photo OCR */}
      <section className="card" aria-labelledby="log-reading-heading">
        <h2 id="log-reading-heading">{t('readings.title')}</h2>
        {statusMessage && (
          <div className="banner banner-success" role="status">
            {statusMessage}
          </div>
        )}

        <form onSubmit={handleSave}>
          <div className="grid-2">
            <div className="form-field">
              <label htmlFor="reading-val">{t('readings.valueLabel')}</label>
              <input
                id="reading-val"
                type="number"
                step="0.1"
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="reading-dt">{t('readings.dateLabel')}</label>
              <input
                id="reading-dt"
                type="datetime-local"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="toolbar" style={{ marginTop: '0.65rem' }}>
            <label>
              <input
                type="checkbox"
                checked={isRollover}
                onChange={(e) => setIsRollover(e.target.checked)}
              />{' '}
              {locale === 'ta' ? 'மீட்டர் சுழற்சி (99999→0)' : 'Meter rollover (99999→0)'}
            </label>
            <label>
              <input
                type="checkbox"
                checked={isReplacement}
                onChange={(e) => setIsReplacement(e.target.checked)}
              />{' '}
              {locale === 'ta' ? 'புதிய மீட்டர் மாற்றம்' : 'Meter replacement'}
            </label>
          </div>

          {isReplacement && (
            <div className="form-field" style={{ marginTop: '0.5rem', maxWidth: '260px' }}>
              <label htmlFor="old-final">
                {locale === 'ta' ? 'பழைய மீட்டர் இறுதி அளவு' : 'Old meter final reading (kWh)'}
              </label>
              <input
                id="old-final"
                type="number"
                value={oldFinalKwh}
                onChange={(e) => setOldFinalKwh(e.target.value)}
              />
            </div>
          )}

          {!plausibility.ok && (
            <div className="banner banner-danger" role="alert" style={{ marginTop: '0.65rem' }}>
              <strong>{t('readings.plausibilityWarning')}:</strong>
              <ul style={{ marginBottom: 0 }}>
                {plausibility.warnings.map((w, i) => (
                  <li key={i}>{locale === 'ta' ? w.messageTa : w.messageEn}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="toolbar" style={{ marginTop: '0.75rem' }}>
            <button type="submit" className="btn btn-primary">
              {t('readings.save')}
            </button>
            <button type="button" className="btn" onClick={handleVoiceCapture}>
              {t('readings.voiceBtn')}
            </button>
            <label className="btn" style={{ cursor: 'pointer' }}>
              {t('readings.photoBtn')}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="visually-hidden"
                onChange={handlePhotoFile}
              />
            </label>
          </div>
        </form>

        <div className="form-field" style={{ marginTop: '0.75rem' }}>
          <label htmlFor="voice-text-helper">
            {locale === 'ta'
              ? 'குரல் / பேச்சு உரை சோதனை (உதா: "ரெண்டு மூணு நாலு அஞ்சு ஆறு")'
              : 'Voice transcript test / fallback (e.g. "two three four five six" or Tamil digits)'}
          </label>
          <div className="toolbar">
            <input
              id="voice-text-helper"
              type="text"
              value={voiceTranscript}
              placeholder="இரண்டு மூன்று நான்கு ஐந்து ஆறு"
              onChange={(e) => setVoiceTranscript(e.target.value)}
              style={{ flex: 1 }}
            />
            <button
              type="button"
              className="btn"
              onClick={() => {
                const parsed = parseSpokenMeterReading(voiceTranscript);
                openConfirmModal(
                  'voice',
                  parsed.valueKwh !== null ? String(parsed.valueKwh) : '',
                  `Parsed from "${voiceTranscript}"`
                );
              }}
            >
              {locale === 'ta' ? 'படித்து உறுதிப்படுத்து' : 'Parse & Confirm'}
            </button>
          </div>
        </div>
      </section>

      {/* Reminders, Cycle Date Correction, Weekly Summary & ICS */}
      <section className="card" aria-labelledby="reminders-heading">
        <h2 id="reminders-heading">
          {locale === 'ta' ? 'நினைவூட்டல்கள் & வாராந்திர சுருக்கம்' : 'Reminders, Cycle Date & Weekly Summary'}
        </h2>
        <div className="grid-2">
          <div className="metric-box">
            <span className="metric-label">
              {locale === 'ta' ? 'கடந்த 7 நாட்கள்' : 'Weekly Summary (Last 7 Days)'}
            </span>
            <span className="metric-value">{last7Units} kWh</span>
            <span className="metric-label">
              ~{(last7Units / 7).toFixed(1)} kWh/day ·{' '}
              {locale === 'ta' ? 'எதிர்பார்க்கப்படும் கணக்கீடு:' : 'Expected reading:'}{' '}
              {cycle.expectedNextReadingDate}
            </span>
          </div>
          <div className="form-field">
            <label htmlFor="next-read-override">
              {locale === 'ta'
                ? 'TNPDCL உண்மையான கணக்கீட்டுத் தேதியைத் திருத்தவும்'
                : 'Correct Expected TNPDCL Reading Date'}
            </label>
            <div className="toolbar">
              <input
                id="next-read-override"
                type="date"
                value={overrideNextDate}
                onChange={(e) => setOverrideNextDate(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() => onUpdateNextReadingDate(connection.id, overrideNextDate)}
              >
                {locale === 'ta' ? 'தேதி புதுப்பி' : 'Update Date'}
              </button>
            </div>
          </div>
        </div>
        <div className="toolbar" style={{ marginTop: '0.75rem' }}>
          <button type="button" className="btn" onClick={handleDownloadIcs}>
            {locale === 'ta' ? 'நாட்காட்டி (.ics) பதிவிறக்கு' : 'Download Calendar Reminders (.ics)'}
          </button>
          <a
            className="btn btn-link"
            href={APP_CONFIG.officialPortals.tnpdclQuickPay}
            target="_blank"
            rel="noreferrer"
          >
            {locale === 'ta' ? 'TNPDCL அதிகாரப்பூர்வ கட்டணத் தளம்' : 'Open Official TNPDCL Quick Pay'}
          </a>
        </div>
      </section>

      <dialog ref={confirmDialogRef} aria-labelledby="confirm-reading-title">
        <h1 id="confirm-reading-title" style={{ fontSize: '1.25rem' }}>
          {t('readings.confirmTitle')} ({confirmSource === 'voice' ? 'Voice' : 'Photo OCR'})
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{ocrMeta}</p>
        <div className="form-field">
          <label htmlFor="confirm-digits-input">{t('readings.valueLabel')}</label>
          <input
            id="confirm-digits-input"
            type="number"
            value={pendingDigits}
            onChange={(e) => setPendingDigits(e.target.value)}
            autoFocus
          />
        </div>
        <div className="toolbar" style={{ marginTop: '0.85rem', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn"
            onClick={() => confirmDialogRef.current?.close()}
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              const num = Number(pendingDigits);
              if (Number.isFinite(num) && num >= 0) {
                setValueInput(String(num));
                onAddReading({
                  connectionId: connection.id,
                  valueKwh: num,
                  timestampIso: new Date().toISOString(),
                  source: confirmSource,
                });
                setStatusMessage(`Confirmed & logged ${num} kWh via ${confirmSource}.`);
              }
              confirmDialogRef.current?.close();
            }}
          >
            {t('common.confirm')}
          </button>
        </div>
      </dialog>
    </div>
  );
};
