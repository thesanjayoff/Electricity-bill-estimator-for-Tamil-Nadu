export interface MonitorTelemetrySample {
  timestampIso: string;
  powerWatts?: number;
  cumulativeKwh: number;
  circuitLabel?: string;
}

export interface MonitorSummary {
  sampleCount: number;
  totalMonitorKwh: number;
  hourlyBuckets: Array<{ hourIso: string; kwh: number }>;
  byCircuitKwh: Record<string, number>;
  meterDiscrepancyKwh?: number;
}

export function parseHomeAssistantOrMqttPayload(rawText: string): MonitorTelemetrySample[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const samples: MonitorTelemetrySample[] = [];
    for (const item of arr) {
      const ts = item.timestampIso || item.last_changed || item.time || new Date().toISOString();
      const kwh = Number(item.cumulativeKwh ?? item.state ?? item.energy_kwh ?? item.value);
      const watts = item.powerWatts ?? item.power_w;
      const circuit = item.circuitLabel || item.entity_id || item.topic;
      if (Number.isFinite(kwh)) {
        samples.push({
          timestampIso: String(ts),
          cumulativeKwh: kwh,
          powerWatts: watts !== undefined ? Number(watts) : undefined,
          circuitLabel: circuit ? String(circuit) : 'Main CT Clamp',
        });
      }
    }
    return samples;
  }

  // CSV fallback: timestamp,cumulative_kwh,power_w,circuit
  const lines = trimmed.split(/\r?\n/).filter(Boolean);
  const out: MonitorTelemetrySample[] = [];
  for (const line of lines) {
    if (line.toLowerCase().startsWith('timestamp')) continue;
    const [ts, kwhStr, wattStr, circuit] = line.split(',').map((s) => s.trim());
    const kwh = Number(kwhStr);
    if (ts && Number.isFinite(kwh)) {
      out.push({
        timestampIso: ts,
        cumulativeKwh: kwh,
        powerWatts: wattStr ? Number(wattStr) : undefined,
        circuitLabel: circuit || 'Main CT Clamp',
      });
    }
  }
  return out;
}

export function summarizeMonitorSamples(
  samples: MonitorTelemetrySample[],
  utilityMeterDeltaKwh?: number
): MonitorSummary {
  const byCircuit = new Map<string, MonitorTelemetrySample[]>();
  for (const s of samples) {
    const key = s.circuitLabel || 'Main CT Clamp';
    const list = byCircuit.get(key) ?? [];
    list.push(s);
    byCircuit.set(key, list);
  }

  const byCircuitKwh: Record<string, number> = {};
  const hourlyMap = new Map<string, number>();
  let totalMonitorKwh = 0;

  for (const [circuit, list] of byCircuit.entries()) {
    const sorted = [...list].sort((a, b) => a.timestampIso.localeCompare(b.timestampIso));
    let circuitTotal = 0;
    for (let i = 1; i < sorted.length; i += 1) {
      const delta = Math.max(0, sorted[i].cumulativeKwh - sorted[i - 1].cumulativeKwh);
      circuitTotal += delta;
      const hourKey = sorted[i].timestampIso.slice(0, 13);
      hourlyMap.set(hourKey, Math.round(((hourlyMap.get(hourKey) ?? 0) + delta) * 100) / 100);
    }
    byCircuitKwh[circuit] = Math.round(circuitTotal * 100) / 100;
    totalMonitorKwh += circuitTotal;
  }

  totalMonitorKwh = Math.round(totalMonitorKwh * 100) / 100;
  const hourlyBuckets = Array.from(hourlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hourIso, kwh]) => ({ hourIso, kwh }));

  return {
    sampleCount: samples.length,
    totalMonitorKwh,
    hourlyBuckets,
    byCircuitKwh,
    meterDiscrepancyKwh:
      utilityMeterDeltaKwh !== undefined
        ? Math.round((utilityMeterDeltaKwh - totalMonitorKwh) * 100) / 100
        : undefined,
  };
}

export const ESP32_CT_REFERENCE_NOTES = {
  safetyWarningsEn: [
    'SAFETY WARNING: Never touch or work on live mains wiring.',
    'Use only a non-invasive split-core current transformer (CT clamp, e.g., YHDC SCT-013-000) clipped around the insulated single live phase wire.',
    'Have a qualified licensed electrician perform any installation inside a distribution board or meter panel.',
  ],
  safetyWarningsTa: [
    'பாதுகாப்பு எச்சரிக்கை: மின்சாரம் ஓடும் நேரடி கம்பிகளை ஒருபோதும் தொடாதீர்கள்.',
    'காப்பிடப்பட்ட ஒற்றை கம்பியில் பொருத்தும் Non-invasive CT Clamp (உதா: SCT-013) மட்டுமே பயன்படுத்தவும்.',
    'மெயின் போர்டுக்குள் பொருத்தும் பணிகளைத் தகுதிவாய்ந்த மின்சார வல்லுநர் மூலம் மட்டுமே செய்யவும்.',
  ],
  esphomeYamlSnippet: `sensor:
  - platform: ct_clamp
    sensor: adc_sensor
    name: "TN Home Current"
    update_interval: 5s
  - platform: total_daily_energy
    name: "TN Home Energy kWh"
    power_id: home_power
    unit_of_measurement: kWh`,
};
