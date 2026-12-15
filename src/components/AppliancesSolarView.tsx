import React, { useMemo, useState } from 'react';
import {
  calibrateAppliancesAgainstMeter,
  generateRankedSavingsIdeas,
  STARTER_APPLIANCE_LIBRARY,
} from '../appliances/estimator';
import { ConnectionProfile } from '../connections/manager';
import { ApplianceItem } from '../data/demoData';
import { useI18n } from '../i18n';
import {
  estimateEvAndInverterImpact,
  estimateRooftopSolarScenario,
  RoofOrientation,
  TamilNaduDistrict,
} from '../scenarios/solarEv';
import { TariffVersion } from '../tariff/types';

interface AppliancesSolarViewProps {
  connection: ConnectionProfile;
  appliances: ApplianceItem[];
  baselineUnits: number;
  tariffs: TariffVersion[];
  onAddAppliance: (item: Omit<ApplianceItem, 'id'>) => void;
  onUpdateApplianceHours: (id: string, hoursPerDay: number, measuredBiMonthlyKwh?: number) => void;
}

export const AppliancesSolarView: React.FC<AppliancesSolarViewProps> = ({
  connection,
  appliances,
  baselineUnits,
  tariffs,
  onAddAppliance,
  onUpdateApplianceHours,
}) => {
  const { locale } = useI18n();
  const [selectedTemplateIdx, setSelectedTemplateIdx] = useState(0);

  // Solar & EV scenario inputs
  const [solarKw, setSolarKw] = useState(2);
  const [district, setDistrict] = useState<TamilNaduDistrict>('Chennai');
  const [orientation, setOrientation] = useState<RoofOrientation>('south');
  const [evDailyKm, setEvDailyKm] = useState(20);
  const [invWatts, setInvWatts] = useState(35);

  const calibration = useMemo(
    () => calibrateAppliancesAgainstMeter(appliances, baselineUnits, 60),
    [appliances, baselineUnits]
  );

  const savingsIdeas = useMemo(
    () =>
      generateRankedSavingsIdeas({
        appliances,
        baselineUnits,
        category: connection.category,
        connectedLoadKw: connection.connectedLoadKw,
        customTariffs: tariffs,
      }),
    [appliances, baselineUnits, connection, tariffs]
  );

  const solarResult = useMemo(
    () =>
      estimateRooftopSolarScenario({
        capacityKw: solarKw,
        district,
        orientation,
        baselineBiMonthlyUnits: baselineUnits,
        category: connection.category,
        connectedLoadKw: connection.connectedLoadKw,
        customTariffs: tariffs,
      }),
    [solarKw, district, orientation, baselineUnits, connection, tariffs]
  );

  const evResult = useMemo(
    () =>
      estimateEvAndInverterImpact({
        baselineBiMonthlyUnits: baselineUnits,
        evDailyKm,
        inverterContinuousLossWatts: invWatts,
        category: connection.category,
        connectedLoadKw: connection.connectedLoadKw,
        customTariffs: tariffs,
      }),
    [baselineUnits, evDailyKm, invWatts, connection, tariffs]
  );

  return (
    <div>
      {/* Appliance Calibration */}
      <section className="card" aria-labelledby="appliances-heading">
        <h2 id="appliances-heading">
          {locale === 'ta' ? 'வீட்டு சாதனங்கள் & மீட்டர் ஒப்பீடு' : 'Appliance Estimator & Meter Calibration'}
        </h2>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          {locale === 'ta'
            ? 'கீழே உள்ளவை மாதிரி அளவுகள் மட்டுமே; உங்கள் சாதனத்தின் பெயர்ப்பலகை (Nameplate) அல்லது வாட் மீட்டர் அளவால் மாற்றவும்.'
            : 'Starter values are typical ranges—replace with your appliance nameplate or plug-in watt-meter measurements.'}
        </p>

        <div className="grid-3" style={{ marginBottom: '0.85rem' }}>
          <div className="metric-box">
            <span className="metric-label">Appliance Sum (60d)</span>
            <span className="metric-value">{calibration.estimatedTotalKwh} kWh</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">Meter Baseline (60d)</span>
            <span className="metric-value">{calibration.measuredMeterKwh} kWh</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">Unexplained Share</span>
            <span className="metric-value">
              {calibration.unexplainedKwh} kWh ({calibration.unexplainedSharePct}%)
            </span>
          </div>
        </div>

        <div className="banner">
          {locale === 'ta' ? calibration.suggestionsTa.join(' ') : calibration.suggestionsEn.join(' ')}
        </div>

        <div className="toolbar" style={{ marginBottom: '0.75rem' }}>
          <select
            aria-label="Starter Appliance Library"
            value={selectedTemplateIdx}
            onChange={(e) => setSelectedTemplateIdx(Number(e.target.value))}
          >
            {STARTER_APPLIANCE_LIBRARY.map((tmpl, idx) => (
              <option key={tmpl.name} value={idx}>
                {locale === 'ta' ? tmpl.tamilName : tmpl.name} ({tmpl.typicalWattRange})
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            onClick={() => {
              const t = STARTER_APPLIANCE_LIBRARY[selectedTemplateIdx];
              onAddAppliance({
                name: t.name,
                tamilName: t.tamilName,
                ratedWatts: t.ratedWatts,
                dutyCycle: t.dutyCycle,
                hoursPerDay: t.hoursPerDay,
                standbyWatts: t.standbyWatts,
                effortLevel: t.effortLevel,
              });
            }}
          >
            {locale === 'ta' ? '+ சாதனம் சேர்' : '+ Add Appliance'}
          </button>
        </div>

        <div className="table-scroll" tabIndex={0} role="region" aria-label="Appliances list">
          <table>
            <thead>
              <tr>
                <th scope="col">Appliance</th>
                <th scope="col">Hours/Day</th>
                <th scope="col">Watt-meter 60d (opt)</th>
                <th scope="col">Est. kWh (60d)</th>
              </tr>
            </thead>
            <tbody>
              {appliances.map((app) => {
                const line = calibration.lines.find((l) => l.applianceId === app.id);
                return (
                  <tr key={app.id}>
                    <td>
                      <div><strong>{locale === 'ta' ? app.tamilName : app.name}</strong></div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {line?.formulaText}
                      </div>
                    </td>
                    <td>
                      <input
                        aria-label={`Hours per day for ${app.name}`}
                        type="number"
                        step="0.2"
                        min={0}
                        max={24}
                        value={app.hoursPerDay}
                        onChange={(e) =>
                          onUpdateApplianceHours(
                            app.id,
                            Math.max(0, Math.min(24, Number(e.target.value) || 0)),
                            app.measuredBiMonthlyKwh
                          )
                        }
                        style={{ width: '80px' }}
                      />
                    </td>
                    <td>
                      <input
                        aria-label={`Measured kWh for ${app.name}`}
                        type="number"
                        min={0}
                        placeholder="auto"
                        value={app.measuredBiMonthlyKwh ?? ''}
                        onChange={(e) =>
                          onUpdateApplianceHours(
                            app.id,
                            app.hoursPerDay,
                            e.target.value === '' ? undefined : Number(e.target.value)
                          )
                        }
                        style={{ width: '90px' }}
                      />
                    </td>
                    <td><strong>{line?.biMonthlyKwh ?? 0} kWh</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Ranked What-If Savings */}
      <section className="card" aria-labelledby="savings-heading">
        <h2 id="savings-heading">
          {locale === 'ta' ? 'சேமிப்பு ஆலோசனைகள் (முயற்சி & ரூபாய் வரிசை)' : 'Practical Savings Ideas (Ranked by ₹ / Effort)'}
        </h2>
        <ol>
          {savingsIdeas.map((idea) => (
            <li key={idea.id} style={{ marginBottom: '0.75rem' }}>
              <div>
                <strong>{locale === 'ta' ? idea.titleTa : idea.titleEn}</strong> — Save ~
                <strong>₹{idea.rupeesSavedBiMonthly}</strong> ({idea.kwhSavedBiMonthly} kWh/cycle,
                effort: {idea.effort})
                {idea.crossesThresholdBenefit && (
                  <span className="badge badge-free" style={{ marginLeft: '0.4rem' }}>
                    {locale === 'ta' ? '500 யூனிட் எல்லையைத் தவிர்க்கும்!' : 'Avoids 500-unit cliff!'}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                {locale === 'ta' ? idea.formulaAndAssumptionsTa : idea.formulaAndAssumptionsEn}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Rooftop Solar & EV/Inverter */}
      <section className="card" aria-labelledby="solar-heading">
        <h2 id="solar-heading">
          {locale === 'ta' ? 'கூரை சூரியசக்தி (Solar) & EV மதிப்பீடு' : 'Rooftop Solar & Home EV / Inverter Scenarios'}
        </h2>
        <div className="banner banner-warn">
          {locale === 'ta' ? solarResult.disclaimerTa : solarResult.disclaimerEn}
        </div>
        <div className="grid-3">
          <div className="form-field">
            <label htmlFor="solar-kw">Solar Capacity (kW)</label>
            <input id="solar-kw" type="number" min={1} max={10} step={0.5} value={solarKw} onChange={(e) => setSolarKw(Number(e.target.value) || 1)} />
          </div>
          <div className="form-field">
            <label htmlFor="solar-dist">Tamil Nadu District</label>
            <select id="solar-dist" value={district} onChange={(e) => setDistrict(e.target.value as TamilNaduDistrict)}>
              <option value="Chennai">Chennai</option>
              <option value="Coimbatore">Coimbatore</option>
              <option value="Madurai">Madurai</option>
              <option value="Tiruchirappalli">Tiruchirappalli</option>
              <option value="Salem">Salem</option>
              <option value="Tirunelveli">Tirunelveli</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="solar-orient">Roof Orientation</label>
            <select id="solar-orient" value={orientation} onChange={(e) => setOrientation(e.target.value as RoofOrientation)}>
              <option value="south">South-facing</option>
              <option value="flat">Flat / Tilted</option>
              <option value="east_west">East-West</option>
              <option value="north">North-facing</option>
            </select>
          </div>
        </div>

        <div className="grid-3" style={{ marginTop: '0.75rem' }}>
          <div className="metric-box">
            <span className="metric-label">Est. Generation (60d)</span>
            <span className="metric-value">{solarResult.estimatedBiMonthlyGenerationKwh} kWh</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">Net Est. Bill (60d)</span>
            <span className="metric-value">₹{solarResult.netBillBiMonthly}</span>
            <span className="metric-label">Saves ~₹{solarResult.biMonthlySavingsInr}/cycle</span>
          </div>
          <div className="metric-box">
            <span className="metric-label">PM Surya Ghar CFA</span>
            <span className="metric-value">₹{solarResult.pmSuryaGharSubsidyInr.toLocaleString('en-IN')}</span>
            <span className="metric-label">Est. Payback: {solarResult.simplePaybackYears ?? '—'} yrs</span>
          </div>
        </div>

        <h3 style={{ marginTop: '1rem' }}>Home EV Charging & Inverter Loss Impact</h3>
        <div className="grid-2">
          <div className="form-field">
            <label htmlFor="ev-km">EV Daily Driving (km/day)</label>
            <input id="ev-km" type="number" min={0} max={200} value={evDailyKm} onChange={(e) => setEvDailyKm(Number(e.target.value) || 0)} />
          </div>
          <div className="form-field">
            <label htmlFor="inv-watts">Inverter Standby / Float Loss (W)</label>
            <input id="inv-watts" type="number" min={0} max={200} value={invWatts} onChange={(e) => setInvWatts(Number(e.target.value) || 0)} />
          </div>
        </div>
        <p style={{ marginTop: '0.6rem', fontWeight: 600 }}>
          Added load: +{evResult.totalAddedKwh} kWh/cycle (EV: {evResult.evBiMonthlyKwh} kWh, Inverter:{' '}
          {evResult.inverterLossBiMonthlyKwh} kWh) → Marginal bill impact: +₹{evResult.marginalBillIncreaseInr}
          {evResult.crossedThreshold ? ' (Crosses 500-unit cliff!)' : ''}
        </p>
      </section>
    </div>
  );
};
