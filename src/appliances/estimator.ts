import { ApplianceItem } from '../data/demoData';
import { calculateBill } from '../tariff/engine';
import { TariffCategoryCode, TariffVersion } from '../tariff/types';

export interface ApplianceTemplate extends Omit<ApplianceItem, 'id'> {
  typicalWattRange: string;
  noteEn: string;
  noteTa: string;
}

export const STARTER_APPLIANCE_LIBRARY: ApplianceTemplate[] = [
  {
    name: '1.5 Ton Inverter Split AC',
    tamilName: '1.5 டன் இன்வெர்ட்டர் ஏசி',
    ratedWatts: 1450,
    typicalWattRange: '900–1,650 W (nameplate)',
    dutyCycle: 0.62,
    hoursPerDay: 5,
    standbyWatts: 4,
    effortLevel: 'low',
    noteEn: 'Typical value: compressor cycles 50%–75% depending on setpoint (24–27°C) & ambient heat.',
    noteTa: 'மாதிரி அளவு: வெப்பநிலை அமைப்பைப் (24–27°C) பொறுத்து கம்ப்ரஸர் 50%–75% இயங்கும்.',
  },
  {
    name: 'Double-Door Refrigerator (260L)',
    tamilName: 'குளிர்சாதனப் பெட்டி (260L)',
    ratedWatts: 160,
    typicalWattRange: '120–220 W',
    dutyCycle: 0.45,
    hoursPerDay: 24,
    standbyWatts: 0,
    effortLevel: 'high',
    noteEn: 'Typical value: compressor runs ~40%–50% of the day; check BEE star label kWh/year.',
    noteTa: 'மாதிரி அளவு: கம்ப்ரஸர் நாளில் ~45% நேரம் இயங்கும்; BEE ஸ்டார் லேபிளைச் சரிபார்க்கவும்.',
  },
  {
    name: 'Storage Water Heater / Geyser (15L)',
    tamilName: 'சுடுநீர் ஹீட்டர் (15L)',
    ratedWatts: 2000,
    typicalWattRange: '1,500–2,000 W',
    dutyCycle: 0.75,
    hoursPerDay: 0.6,
    standbyWatts: 2,
    effortLevel: 'low',
    noteEn: 'Typical value: thermostat cuts off once water reaches 55–65°C.',
    noteTa: 'மாதிரி அளவு: தண்ணீர் சூடானதும் தெர்மோஸ்டாட் தானாக நிறுத்தும்.',
  },
  {
    name: 'Ceiling Fan (Standard AC Induction)',
    tamilName: 'வழக்கமான மின்விசிறி',
    ratedWatts: 75,
    typicalWattRange: '65–80 W per fan',
    dutyCycle: 1.0,
    hoursPerDay: 12,
    standbyWatts: 0,
    effortLevel: 'medium',
    noteEn: 'Typical value per fan; BLDC fans use ~28–35 W at similar airflow.',
    noteTa: 'ஒரு விசிறிக்கான மாதிரி அளவு; BLDC விசிறிகள் ~28–35 W மட்டுமே எடுக்கும்.',
  },
  {
    name: 'Inverter / UPS Standby & Backup Loss',
    tamilName: 'இன்வெர்ட்டர் / UPS இழப்பு',
    ratedWatts: 45,
    typicalWattRange: '25–75 W continuous float/conversion loss',
    dutyCycle: 1.0,
    hoursPerDay: 24,
    standbyWatts: 0,
    effortLevel: 'medium',
    noteEn: 'Typical float charging + battery conversion loss; measure with a plug-in watt meter.',
    noteTa: 'பேட்டரி சார்ஜிங் மற்றும் மாற்றும் இழப்பு; வாட் மீட்டர் மூலம் உறுதிப்படுத்தவும்.',
  },
  {
    name: 'LED Lights + TV + Wi-Fi Router',
    tamilName: 'LED விளக்குகள் + டிவி + வைஃபை',
    ratedWatts: 150,
    typicalWattRange: '80–250 W combined',
    dutyCycle: 1.0,
    hoursPerDay: 6,
    standbyWatts: 12,
    effortLevel: 'low',
    noteEn: 'Typical household electronics & lighting; standby includes set-top box & router.',
    noteTa: 'மாதிரி வீட்டு விளக்கு மற்றும் டிவி/வைஃபை பயன்பாடு.',
  },
];

export interface ApplianceEstimateLine {
  applianceId: string;
  name: string;
  tamilName: string;
  biMonthlyKwh: number;
  usedMeasuredValue: boolean;
  formulaText: string;
}

export interface ApplianceCalibrationReport {
  lines: ApplianceEstimateLine[];
  estimatedTotalKwh: number;
  measuredMeterKwh: number;
  unexplainedKwh: number;
  unexplainedSharePct: number;
  suggestionsEn: string[];
  suggestionsTa: string[];
}

export function estimateApplianceBiMonthlyKwh(
  item: ApplianceItem,
  days = 60
): { kwh: number; usedMeasured: boolean; formula: string } {
  if (item.measuredBiMonthlyKwh !== undefined && item.measuredBiMonthlyKwh >= 0) {
    return {
      kwh: Math.round(item.measuredBiMonthlyKwh * 10) / 10,
      usedMeasured: true,
      formula: `Measured directly by watt meter: ${item.measuredBiMonthlyKwh.toFixed(1)} kWh / ${days}d`,
    };
  }
  const activeHours = Math.min(24, Math.max(0, item.hoursPerDay));
  const standbyHours = Math.max(0, 24 - activeHours);
  const dailyKwh =
    (item.ratedWatts * item.dutyCycle * activeHours + item.standbyWatts * standbyHours) / 1000;
  const totalKwh = Math.round(dailyKwh * days * 10) / 10;
  return {
    kwh: totalKwh,
    usedMeasured: false,
    formula: `((${item.ratedWatts}W × ${item.dutyCycle} duty × ${activeHours}h) + (${item.standbyWatts}W standby × ${standbyHours}h)) / 1000 × ${days}d = ${totalKwh} kWh`,
  };
}

export function calibrateAppliancesAgainstMeter(
  appliances: ApplianceItem[],
  measuredMeterKwh: number,
  days = 60
): ApplianceCalibrationReport {
  const lines: ApplianceEstimateLine[] = appliances.map((a) => {
    const est = estimateApplianceBiMonthlyKwh(a, days);
    return {
      applianceId: a.id,
      name: a.name,
      tamilName: a.tamilName,
      biMonthlyKwh: est.kwh,
      usedMeasuredValue: est.usedMeasured,
      formulaText: est.formula,
    };
  });

  const estimatedTotalKwh =
    Math.round(lines.reduce((acc, l) => acc + l.biMonthlyKwh, 0) * 10) / 10;
  const unexplainedKwh = Math.round((measuredMeterKwh - estimatedTotalKwh) * 10) / 10;
  const unexplainedSharePct =
    measuredMeterKwh > 0
      ? Math.round((unexplainedKwh / measuredMeterKwh) * 1000) / 10
      : 0;

  const suggestionsEn: string[] = [];
  const suggestionsTa: string[] = [];

  if (Math.abs(unexplainedSharePct) <= 10) {
    suggestionsEn.push('Appliance estimates match the meter within ±10%.');
    suggestionsTa.push('சாதன மதிப்பீடுகள் மீட்டர் அளவுடன் ±10%-க்குள் பொருந்துகின்றன.');
  } else if (unexplainedKwh > 0) {
    suggestionsEn.push(
      `Meter is ${unexplainedKwh} kWh (${unexplainedSharePct}%) higher than appliance totals. Check unlogged loads (water pump, iron, mixer, inverter float loss) or measure the AC/fridge with a plug-in watt meter.`
    );
    suggestionsTa.push(
      `சாதன மதிப்பீட்டை விட மீட்டர் ${unexplainedKwh} kWh (${unexplainedSharePct}%) அதிகமாக உள்ளது. தண்ணீர் மோட்டார், இஸ்திரி பெட்டி, இன்வெர்ட்டர் இழப்பு ஆகியவற்றைச் சரிபார்க்கவும்.`
    );
  } else {
    suggestionsEn.push(
      `Appliance estimates exceed meter by ${Math.abs(unexplainedKwh)} kWh. Your AC duty cycle or daily hours may be lower than nameplate assumptions—enter watt-meter readings if available.`
    );
    suggestionsTa.push(
      `சாதன மதிப்பீடு மீட்டரை விட ${Math.abs(unexplainedKwh)} kWh அதிகம். ஏசி பயன்பாட்டு நேரம் அல்லது கம்ப்ரஸர் சுழற்சி குறைவாக இருக்கலாம்.`
    );
  }

  return {
    lines,
    estimatedTotalKwh,
    measuredMeterKwh,
    unexplainedKwh,
    unexplainedSharePct,
    suggestionsEn,
    suggestionsTa,
  };
}

export interface RankedSavingsIdea {
  id: string;
  titleEn: string;
  titleTa: string;
  kwhSavedBiMonthly: number;
  rupeesSavedBiMonthly: number;
  crossesThresholdBenefit: boolean;
  effort: 'low' | 'medium' | 'high';
  rupeesPerEffortScore: number;
  formulaAndAssumptionsEn: string;
  formulaAndAssumptionsTa: string;
}

const EFFORT_WEIGHT: Record<'low' | 'medium' | 'high', number> = {
  low: 1,
  medium: 2,
  high: 3.5,
};

export function generateRankedSavingsIdeas(params: {
  appliances: ApplianceItem[];
  baselineUnits: number;
  category?: TariffCategoryCode;
  connectedLoadKw?: number;
  cycleDays?: number;
  cycleStartDate?: string;
  cycleEndDate?: string;
  customTariffs?: TariffVersion[];
}): RankedSavingsIdea[] {
  const days = params.cycleDays ?? 60;
  const category = params.category ?? 'LT-IA';
  const baseBill = calculateBill({
    totalUnits: params.baselineUnits,
    category,
    connectedLoadKw: params.connectedLoadKw,
    cycleDays: days,
    cycleStartDate: params.cycleStartDate,
    cycleEndDate: params.cycleEndDate,
    customTariffs: params.customTariffs,
  });

  const ideas: RankedSavingsIdea[] = [];

  const evaluateDelta = (
    id: string,
    titleEn: string,
    titleTa: string,
    kwhSaved: number,
    effort: 'low' | 'medium' | 'high',
    formulaEn: string,
    formulaTa: string
  ) => {
    const roundedSaved = Math.max(0, Math.round(kwhSaved * 10) / 10);
    if (roundedSaved <= 0.5) return;
    const newUnits = Math.max(0, Math.round(params.baselineUnits - roundedSaved));
    const newBill = calculateBill({
      totalUnits: newUnits,
      category,
      connectedLoadKw: params.connectedLoadKw,
      cycleDays: days,
      cycleStartDate: params.cycleStartDate,
      cycleEndDate: params.cycleEndDate,
      customTariffs: params.customTariffs,
    });
    const rupeesSaved = Math.max(0, baseBill.totalPayable - newBill.totalPayable);
    const crossesThresholdBenefit = newBill.freeUnitsApplied > baseBill.freeUnitsApplied;

    ideas.push({
      id,
      titleEn,
      titleTa,
      kwhSavedBiMonthly: roundedSaved,
      rupeesSavedBiMonthly: rupeesSaved,
      crossesThresholdBenefit,
      effort,
      rupeesPerEffortScore: Math.round((rupeesSaved / EFFORT_WEIGHT[effort]) * 10) / 10,
      formulaAndAssumptionsEn: formulaEn,
      formulaAndAssumptionsTa: formulaTa,
    });
  };

  for (const app of params.appliances) {
    const lowerName = app.name.toLowerCase();
    if (lowerName.includes('ac') && app.hoursPerDay >= 2) {
      // Raise setpoint from 22/24 to 26°C or trim 1 hr/day
      const savedKwh = ((app.ratedWatts * (app.dutyCycle * 0.18) * app.hoursPerDay) / 1000) * days;
      evaluateDelta(
        `ac-setpoint-${app.id}`,
        `Raise ${app.name} setpoint by 2°C (to 26°C) & clean filter`,
        `${app.tamilName} வெப்பநிலையை 2°C உயர்த்தவும் (26°C)`,
        savedKwh,
        'low',
        `Assumes ~18% lower compressor duty (${app.ratedWatts}W × ${(app.dutyCycle * 0.18).toFixed(2)} × ${app.hoursPerDay}h × ${days}d / 1000). Verify with watt meter.`,
        `கம்ப்ரஸர் இயக்கம் ~18% குறையும் என்ற அனுமானம் (${days} நாட்கள்).`
      );

      const trim1Hr = ((app.ratedWatts * app.dutyCycle * 1) / 1000) * days;
      evaluateDelta(
        `ac-hour-${app.id}`,
        `Run ${app.name} 1 hour less per day (use sleep timer)`,
        `${app.tamilName} தினமும் 1 மணி நேரம் குறைக்கவும்`,
        trim1Hr,
        'low',
        `(${app.ratedWatts}W × ${app.dutyCycle} duty × 1h) / 1000 × ${days}d = ${trim1Hr.toFixed(1)} kWh.`,
        `தினமும் 1 மணி நேரம் குறைப்பதால் ${trim1Hr.toFixed(1)} kWh சேமிப்பு.`
      );
    }

    if ((lowerName.includes('geyser') || lowerName.includes('heater')) && app.hoursPerDay >= 0.3) {
      const savedKwh = ((app.ratedWatts * app.dutyCycle * 0.25) / 1000) * days;
      evaluateDelta(
        `geyser-timer-${app.id}`,
        'Add timer / switch off water heater right after heating (save 15 min/day)',
        'சுடுநீர் ஹீட்டரை 15 நிமிடம் முன்னதாக நிறுத்தவும்',
        savedKwh,
        'low',
        `(${app.ratedWatts}W × ${app.dutyCycle} duty × 0.25h) / 1000 × ${days}d = ${savedKwh.toFixed(1)} kWh.`,
        `தினமும் 15 நிமிடம் குறைப்பதால் ${savedKwh.toFixed(1)} kWh சேமிப்பு.`
      );
    }

    if (lowerName.includes('fan') && app.ratedWatts >= 120) {
      // e.g. 3 fans @ 70W -> 3 BLDC fans @ 32W
      const savedWatts = app.ratedWatts * 0.52;
      const savedKwh = ((savedWatts * app.hoursPerDay) / 1000) * days;
      evaluateDelta(
        `bldc-fans-${app.id}`,
        `Upgrade ${app.name} to BLDC (~52% lower wattage)`,
        `${app.tamilName} BLDC விசிறியாக மாற்றவும்`,
        savedKwh,
        'high',
        `Assumes replacing ${app.ratedWatts}W AC-motor load with ~${Math.round(app.ratedWatts - savedWatts)}W BLDC for ${app.hoursPerDay}h/day × ${days}d.`,
        `AC விசிறிக்குப் பதிலாக BLDC விசிறி பயன்படுத்தும் அனுமானம்.`
      );
    }
  }

  // Standby load sweep across all appliances
  const totalStandbyW = params.appliances.reduce((acc, a) => acc + a.standbyWatts, 0);
  if (totalStandbyW >= 5) {
    const standbyHours = 14;
    const savedKwh = ((totalStandbyW * 0.8 * standbyHours) / 1000) * days;
    evaluateDelta(
      'standby-power-strip',
      'Switch off TV/set-top/AC standby overnight via smart strip',
      'இரவில் டிவி/செட்டாப் பாக்ஸ்/ஏசி ஸ்டாண்ட்பை மின்சாரத்தை அணைக்கவும்',
      savedKwh,
      'low',
      `Eliminating 80% of ${totalStandbyW}W standby for ${standbyHours}h/night × ${days}d = ${savedKwh.toFixed(1)} kWh.`,
      `இரவு ${standbyHours} மணி நேர ஸ்டாண்ட்பை மின்சாரத்தை அணைப்பதால் ${savedKwh.toFixed(1)} kWh சேமிப்பு.`
    );
  }

  return ideas.sort((a, b) => b.rupeesPerEffortScore - a.rupeesPerEffortScore);
}
