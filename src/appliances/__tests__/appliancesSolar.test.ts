import { describe, it, expect } from 'vitest';
import {
  calibrateAppliancesAgainstMeter,
  generateRankedSavingsIdeas,
} from '../estimator';
import { createDemoHouseholdData } from '../../data/demoData';
import {
  computePmSuryaGharSubsidy,
  estimateEvAndInverterImpact,
  estimateRooftopSolarScenario,
} from '../../scenarios/solarEv';

describe('Appliance calibration, ranked savings, and solar/EV scenarios', () => {
  it('calibrates appliance estimates against meter and reports unexplained share', () => {
    const demo = createDemoHouseholdData();
    const report = calibrateAppliancesAgainstMeter(demo.appliances, 430, 60);
    expect(report.lines.length).toBe(demo.appliances.length);
    expect(report.estimatedTotalKwh).toBeGreaterThan(250);
    expect(report.unexplainedKwh).toBe(
      Math.round((430 - report.estimatedTotalKwh) * 10) / 10
    );
  });

  it('ranks savings ideas by rupees per effort and highlights 500-unit cliff benefit', () => {
    const demo = createDemoHouseholdData();
    const ideas = generateRankedSavingsIdeas({
      appliances: demo.appliances,
      baselineUnits: 515, // Just above 500 cliff!
      category: 'LT-IA',
      cycleStartDate: '2026-08-01',
      cycleEndDate: '2026-09-29',
    });
    expect(ideas.length).toBeGreaterThan(0);
    expect(ideas[0].rupeesPerEffortScore).toBeGreaterThanOrEqual(
      ideas[ideas.length - 1].rupeesPerEffortScore
    );
    expect(ideas.some((i) => i.crossesThresholdBenefit)).toBe(true);
  });

  it('computes PM Surya Ghar subsidy, TN rooftop solar net bill, and EV/inverter cliff impact', () => {
    expect(computePmSuryaGharSubsidy(1, 'LT-IA')).toBe(30000);
    expect(computePmSuryaGharSubsidy(2, 'LT-IA')).toBe(60000);
    expect(computePmSuryaGharSubsidy(3, 'LT-IA')).toBe(78000);
    expect(computePmSuryaGharSubsidy(5, 'LT-IA')).toBe(78000);
    expect(computePmSuryaGharSubsidy(3, 'LT-V')).toBe(0);

    const solar = estimateRooftopSolarScenario({
      capacityKw: 2,
      district: 'Chennai',
      orientation: 'south',
      baselineBiMonthlyUnits: 520,
      category: 'LT-IA',
    });
    expect(solar.estimatedBiMonthlyGenerationKwh).toBeGreaterThan(400);
    expect(solar.biMonthlySavingsInr).toBeGreaterThan(1500);
    expect(solar.pmSuryaGharSubsidyInr).toBe(60000);

    const ev = estimateEvAndInverterImpact({
      baselineBiMonthlyUnits: 460,
      evDailyKm: 25,
      evWhPerKm: 40,
      inverterContinuousLossWatts: 30,
    });
    expect(ev.totalAddedKwh).toBeGreaterThan(90);
    expect(ev.crossedThreshold).toBe(true);
  });
});
