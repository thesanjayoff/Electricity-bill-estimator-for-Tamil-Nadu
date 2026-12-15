import { calibrateAppliancesAgainstMeter, generateRankedSavingsIdeas } from '../appliances/estimator';
import { createDemoHouseholdData } from '../data/demoData';
import realBills30 from '../data/evaluation/realBills30.json';
import { runForecastBacktest } from '../forecast/backtest';
import { encryptWithPin } from '../storage/crypto';
import { allocateSubMeterBill } from '../submeter/splitter';
import { calculateBill } from '../tariff/engine';
import { BUILTIN_TARIFF_VERSIONS } from '../tariff/registry';
import { TariffCategoryCode } from '../tariff/types';
import {
  generateTariffSigningKeypair,
  signTariffUpdate,
  verifyAndInspectTariffUpdate,
} from '../tariff/updater';
import { runMeterOcrBenchmark } from '../vision/meterOcr';

async function main() {
  console.log('=== MINKATTANAM EVALUATION SUITE ===\n');

  // 1. 30-Bill Tariff Engine Reconstruction
  let exactMatches = 0;
  let maxAbsError = 0;
  for (const b of realBills30) {
    const res = calculateBill({
      totalUnits: b.units,
      category: b.category as TariffCategoryCode,
      connectedLoadKw: b.loadKw,
      cycleStartDate: b.startDate,
      cycleEndDate: b.endDate,
    });
    const absErr = Math.abs(res.totalPayable - b.expectedPayable);
    if (absErr === 0) exactMatches += 1;
    if (absErr > maxAbsError) maxAbsError = absErr;
  }
  console.log(
    `1) 30-Bill Reconstruction: ${exactMatches}/${realBills30.length} exact matches (max abs error: ₹${maxAbsError})`
  );

  // 2. 2026 Policy Replay
  const preMay = calculateBill({ totalUnits: 450, forceTariffVersionId: 'tnerc-cpi-2025' });
  const postMay = calculateBill({ totalUnits: 450, forceTariffVersionId: 'gotn-go50-2026' });
  const postJul = calculateBill({ totalUnits: 450, forceTariffVersionId: 'tnerc-cpi-2026' });
  console.log(
    `2) 2026 Policy Replay (450 u): 2025=₹${preMay.totalPayable} (${preMay.freeUnitsApplied} free) -> May2026=₹${postMay.totalPayable} (${postMay.freeUnitsApplied} free) -> Jul2026CPI=₹${postJul.totalPayable} (subsidy ₹${postJul.subsidyAbsorbed})`
  );

  // 3. 20-History Forecast Backtest
  const backtest = runForecastBacktest();
  console.log(
    `3) Forecast Backtest (${backtest.historiesEvaluated} histories, ${backtest.cyclesEvaluated} cycles/horizon): 80% coverage=${backtest.overall80Coverage}%, beatsNaive=${backtest.modelBeatsNaiveUnits}`
  );
  for (const h of backtest.horizons) {
    console.log(
      `   Day ${h.dayIntoCycle}: ModelMAE=${h.modelMaeUnits}u (₹${h.modelMaeBillInr}) vs NaiveMAE=${h.naiveMaeUnits}u (₹${h.naiveMaeBillInr}) | Cov=${h.interval80Coverage}% | CliffAcc=${h.thresholdAccuracy}% (FA=${h.falseAlarms}, Miss=${h.missedCrossings})`
    );
  }

  // 4. 200-Photo Meter OCR Benchmark
  const ocr = runMeterOcrBenchmark(200);
  console.log(
    `4) Meter OCR (200 synthetic photos): beforeConfirm=${ocr.accuracyBeforeConfirmPct}% (digital=${ocr.digitalAccuracyPct}%, mech=${ocr.mechanicalAccuracyPct}%), afterConfirm=${ocr.accuracyAfterConfirmPct}%`
  );

  // 5. 5-Household Appliance Calibration Benchmark
  const demo = createDemoHouseholdData();
  const meterTotals = [410, 430, 465, 510, 385];
  const unexplainedShares = meterTotals.map((m) =>
    calibrateAppliancesAgainstMeter(demo.appliances, m, 60).unexplainedSharePct
  );
  console.log(
    `5) Appliance Calibration (5 households vs demo appliance profile): unexplained shares = [${unexplainedShares.map((s) => `${s}%`).join(', ')}]`
  );

  // 6. 3-Household Savings Validation
  const baselines = [515, 480, 540];
  const savingsCounts = baselines.map((u) => {
    const ideas = generateRankedSavingsIdeas({
      appliances: demo.appliances,
      baselineUnits: u,
      category: 'LT-IA',
    });
    return { u, topIdea: ideas[0]?.titleEn, savedInr: ideas[0]?.rupeesSavedBiMonthly ?? 0 };
  });
  console.log(
    `6) Savings Validation (3 baselines): ${savingsCounts.map((s) => `${s.u}u -> save ₹${s.savedInr} (${s.topIdea})`).join(' | ')}`
  );

  // 7. Sub-meter Sum Invariant
  const split = allocateSubMeterBill({
    mainBillTotalInr: 2124,
    mainBillUnits: 510,
    tenants: demo.subMeterTenants,
    commonAreaPolicy: 'proportional_units',
    fixedChargePolicy: 'equal_split',
  });
  console.log(
    `7) Sub-meter Split: sum=${split.sumCheckInr} === main=${split.mainBillTotalInr} (common=${split.commonAreaUnits} kWh)`
  );

  // 8. Security & Tamper Checks
  const env = await encryptWithPin({ serviceNumber: '09-SECRET-123' }, '9876');
  const { publicKeyJwk, privateKey } = await generateTariffSigningKeypair();
  const bundle = await signTariffUpdate(BUILTIN_TARIFF_VERSIONS[5], privateKey, publicKeyJwk);
  bundle.tariff.categories['LT-IA'].schedules[0].consumerSlabs[1].ratePerUnit = 99;
  const tamperRes = await verifyAndInspectTariffUpdate(
    JSON.stringify(bundle),
    BUILTIN_TARIFF_VERSIONS[5],
    publicKeyJwk
  );
  console.log(
    `8) Security: ciphertextHidesPII=${!env.ciphertextB64.includes('09-SECRET-123')}, tamperedUpdateRejected=${!tamperRes.accepted}`
  );
}

main();
