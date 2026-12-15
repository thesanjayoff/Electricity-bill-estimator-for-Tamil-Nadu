import { ActualBillRecord } from '../calibration/billCalibration';
import { ConnectionProfile } from '../connections/manager';
import { MeterReading } from '../readings/cycle';
import { calculateBill } from '../tariff/engine';

export interface ApplianceItem {
  id: string;
  name: string;
  tamilName: string;
  ratedWatts: number;
  dutyCycle: number; // 0..1 (e.g., 0.65 for AC compressor cycling, 0.45 for fridge)
  hoursPerDay: number;
  standbyWatts: number;
  measuredBiMonthlyKwh?: number;
  effortLevel: 'low' | 'medium' | 'high';
}

export interface SubMeterTenant {
  id: string;
  name: string;
  prevReadingKwh: number;
  currReadingKwh: number;
  shareWeight: number;
}

export interface DemoHouseholdBundle {
  connections: ConnectionProfile[];
  readings: MeterReading[];
  bills: ActualBillRecord[];
  appliances: ApplianceItem[];
  subMeterTenants: SubMeterTenant[];
}

export function createDemoHouseholdData(): DemoHouseholdBundle {
  const connections: ConnectionProfile[] = [
    {
      id: 'conn-home',
      label: 'Chennai Home (Demo)',
      tamilLabel: 'சென்னை வீடு (மாதிரி)',
      category: 'LT-IA',
      connectedLoadKw: 3,
      typicalCycleDays: 60,
      lastBillDate: '2026-10-30',
      role: 'owner',
    },
    {
      id: 'conn-parents',
      label: "Parents' Home · Madurai (Demo)",
      tamilLabel: 'பெற்றோர் வீடு · மதுரை (மாதிரி)',
      category: 'LT-IA',
      connectedLoadKw: 2,
      typicalCycleDays: 60,
      lastBillDate: '2026-10-15',
      role: 'owner',
    },
    {
      id: 'conn-shop',
      label: 'Ground Floor Tailoring Shop (Demo)',
      tamilLabel: 'தரைத்தள தையல் கடை (மாதிரி)',
      category: 'LT-V',
      connectedLoadKw: 3,
      typicalCycleDays: 60,
      lastBillDate: '2026-10-30',
      role: 'owner',
    },
  ];

  // 18 months (9 bi-monthly cycles + current ongoing cycle) from May 2025 to Dec 2026
  const cycleAnchors: Array<{
    start: string;
    end: string;
    units: number;
    note?: string;
  }> = [
    { start: '2025-05-01', end: '2025-06-30', units: 525, note: 'Summer AC threshold crossing' },
    { start: '2025-06-30', end: '2025-08-29', units: 465 },
    { start: '2025-08-29', end: '2025-10-28', units: 410 },
    { start: '2025-10-28', end: '2025-12-27', units: 335 },
    { start: '2025-12-27', end: '2026-02-25', units: 350 },
    { start: '2026-02-25', end: '2026-04-26', units: 485 },
    { start: '2026-04-26', end: '2026-06-25', units: 540, note: 'May 2026 summer & policy transition' },
    { start: '2026-06-25', end: '2026-08-24', units: 455 },
    { start: '2026-08-24', end: '2026-10-30', units: 430 },
  ];

  const readings: MeterReading[] = [];
  const bills: ActualBillRecord[] = [];
  let cumulativeKwh = 14200;

  readings.push({
    id: 'demo-r-0',
    connectionId: 'conn-home',
    valueKwh: cumulativeKwh,
    timestampIso: '2025-05-01T09:00:00Z',
    source: 'manual',
    notes: 'Cycle 1 start',
  });

  cycleAnchors.forEach((c, idx) => {
    // Mid-cycle reading
    const midKwh = cumulativeKwh + Math.round(c.units * 0.48);
    const midDate = new Date(`${c.start}T09:00:00Z`);
    midDate.setUTCDate(midDate.getUTCDate() + 30);
    readings.push({
      id: `demo-r-${idx}-mid`,
      connectionId: 'conn-home',
      valueKwh: midKwh,
      timestampIso: midDate.toISOString(),
      source: 'manual',
    });

    cumulativeKwh += c.units;
    readings.push({
      id: `demo-r-${idx}-end`,
      connectionId: 'conn-home',
      valueKwh: cumulativeKwh,
      timestampIso: `${c.end}T09:30:00Z`,
      source: 'manual',
      notes: c.note,
    });

    const modeled = calculateBill({
      totalUnits: c.units,
      category: 'LT-IA',
      connectedLoadKw: 3,
      cycleStartDate: c.start,
      cycleEndDate: c.end,
    });

    bills.push({
      id: `demo-bill-${idx + 1}`,
      connectionId: 'conn-home',
      billDate: c.end,
      cycleStartDate: c.start,
      cycleEndDate: c.end,
      unitsBilled: c.units,
      actualTotalInr: modeled.totalPayable,
      energyChargeInr: modeled.consumerEnergyCharge,
      fixedChargeInr: modeled.fixedCharge,
      category: 'LT-IA',
      connectedLoadKw: 3,
      notes: c.note,
    });
  });

  // Ongoing cycle (Oct 30, 2026 -> Dec 15, 2026: 46 days elapsed, ~345 units used -> approaching 500!)
  readings.push({
    id: 'demo-r-cur-1',
    connectionId: 'conn-home',
    valueKwh: cumulativeKwh + 145,
    timestampIso: '2026-11-20T09:00:00Z',
    source: 'manual',
  });
  readings.push({
    id: 'demo-r-cur-2',
    connectionId: 'conn-home',
    valueKwh: cumulativeKwh + 345,
    timestampIso: '2026-12-15T09:00:00Z',
    source: 'manual',
    notes: 'Latest reading in current cycle',
  });

  // Parents' home readings
  readings.push(
    { id: 'demo-p-1', connectionId: 'conn-parents', valueKwh: 5100, timestampIso: '2026-10-15T08:00:00Z', source: 'manual' },
    { id: 'demo-p-2', connectionId: 'conn-parents', valueKwh: 5235, timestampIso: '2026-12-15T08:00:00Z', source: 'manual' }
  );

  // Shop readings
  readings.push(
    { id: 'demo-s-1', connectionId: 'conn-shop', valueKwh: 8200, timestampIso: '2026-10-30T10:00:00Z', source: 'manual' },
    { id: 'demo-s-2', connectionId: 'conn-shop', valueKwh: 8460, timestampIso: '2026-12-15T10:00:00Z', source: 'manual' }
  );

  const appliances: ApplianceItem[] = [
    {
      id: 'app-ac',
      name: '1.5 Ton Inverter Split AC (Bedroom)',
      tamilName: '1.5 டன் இன்வெர்ட்டர் ஏசி',
      ratedWatts: 1450,
      dutyCycle: 0.62,
      hoursPerDay: 4.5,
      standbyWatts: 4,
      effortLevel: 'low',
    },
    {
      id: 'app-fridge',
      name: 'Double-Door Refrigerator (260L)',
      tamilName: 'குளிர்சாதனப் பெட்டி (260L)',
      ratedWatts: 160,
      dutyCycle: 0.45,
      hoursPerDay: 24,
      standbyWatts: 0,
      effortLevel: 'high',
    },
    {
      id: 'app-geyser',
      name: 'Storage Water Heater (15L)',
      tamilName: 'சுடுநீர் ஹீட்டர் (15L)',
      ratedWatts: 2000,
      dutyCycle: 0.75,
      hoursPerDay: 0.6,
      standbyWatts: 2,
      effortLevel: 'low',
    },
    {
      id: 'app-fans',
      name: 'Ceiling Fans (3 × standard AC motor)',
      tamilName: 'மின்விசிறிகள் (3 எண்ணம்)',
      ratedWatts: 210,
      dutyCycle: 1.0,
      hoursPerDay: 10,
      standbyWatts: 0,
      effortLevel: 'medium',
    },
    {
      id: 'app-lights',
      name: 'LED Lights + TV + Router',
      tamilName: 'LED விளக்குகள் + டிவி + வைஃபை',
      ratedWatts: 150,
      dutyCycle: 1.0,
      hoursPerDay: 6,
      standbyWatts: 12,
      effortLevel: 'low',
    },
  ];

  const subMeterTenants: SubMeterTenant[] = [
    { id: 't-ground', name: 'Ground Floor Family', prevReadingKwh: 4120, currReadingKwh: 4310, shareWeight: 1 },
    { id: 't-first', name: 'First Floor Tenant', prevReadingKwh: 2850, currReadingKwh: 3060, shareWeight: 1 },
  ];

  return {
    connections,
    readings,
    bills,
    appliances,
    subMeterTenants,
  };
}
