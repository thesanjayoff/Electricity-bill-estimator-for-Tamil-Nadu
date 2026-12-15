import { TariffCategoryCode, TariffSlab, TariffVersion } from './types';

export interface TariffValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

function validateSlabs(
  slabs: TariffSlab[],
  label: string,
  errors: string[],
  warnings: string[]
): void {
  if (!Array.isArray(slabs) || slabs.length === 0) {
    errors.push(`${label}: slab list cannot be empty.`);
    return;
  }

  let expectedFrom = 1;
  let prevRate = -1;

  for (let i = 0; i < slabs.length; i += 1) {
    const s = slabs[i];
    if (s.fromUnit !== expectedFrom) {
      errors.push(
        `${label} slab #${i + 1}: expected fromUnit=${expectedFrom}, got ${s.fromUnit} (slabs must be contiguous).`
      );
    }
    if (s.ratePerUnit < 0) {
      errors.push(`${label} slab #${i + 1}: ratePerUnit cannot be negative.`);
    }
    if (s.ratePerUnit < prevRate) {
      warnings.push(
        `${label} slab #${i + 1}: rate ₹${s.ratePerUnit} is lower than previous slab ₹${prevRate}.`
      );
    }
    prevRate = s.ratePerUnit;

    if (s.toUnit === null) {
      if (i !== slabs.length - 1) {
        errors.push(`${label} slab #${i + 1}: only the final slab may have toUnit=null.`);
      }
    } else {
      if (s.toUnit < s.fromUnit) {
        errors.push(`${label} slab #${i + 1}: toUnit (${s.toUnit}) < fromUnit (${s.fromUnit}).`);
      }
      expectedFrom = s.toUnit + 1;
    }
  }
}

export function validateTariffVersion(candidate: unknown): TariffValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!candidate || typeof candidate !== 'object') {
    return { valid: false, errors: ['Tariff payload must be a JSON object.'], warnings };
  }

  const t = candidate as Partial<TariffVersion>;
  const requiredStrings: Array<keyof TariffVersion> = [
    'id',
    'versionLabel',
    'orderNumber',
    'orderDate',
    'effectiveFrom',
    'sourceUrl',
    'retrievalDate',
    'verificationStatus',
    'changelogSummary',
  ];

  for (const field of requiredStrings) {
    if (typeof t[field] !== 'string' || String(t[field]).trim().length === 0) {
      errors.push(`Missing or invalid required metadata field: ${field}`);
    }
  }

  if (t.effectiveTo && t.effectiveFrom && t.effectiveTo < t.effectiveFrom) {
    errors.push(`effectiveTo (${t.effectiveTo}) cannot precede effectiveFrom (${t.effectiveFrom}).`);
  }

  if (!t.categories || !t.categories['LT-IA']) {
    errors.push('categories["LT-IA"] is required.');
    return { valid: false, errors, warnings };
  }

  const codes = Object.keys(t.categories) as TariffCategoryCode[];
  for (const code of codes) {
    const cat = t.categories[code];
    if (!cat || !Array.isArray(cat.schedules) || cat.schedules.length === 0) {
      errors.push(`Category ${code} must contain at least one schedule.`);
      continue;
    }
    if (cat.billingCycleDays <= 0) {
      errors.push(`Category ${code}: billingCycleDays must be positive.`);
    }
    for (const sched of cat.schedules) {
      validateSlabs(sched.approvedSlabs, `${code} [${sched.label}] approved`, errors, warnings);
      validateSlabs(sched.consumerSlabs, `${code} [${sched.label}] consumer`, errors, warnings);
      if (sched.freeUnits < 0) {
        errors.push(`${code} [${sched.label}]: freeUnits cannot be negative.`);
      }
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export interface TariffDiffItem {
  category: TariffCategoryCode;
  field: string;
  before: string;
  after: string;
}

export function diffTariffVersions(
  older: TariffVersion,
  newer: TariffVersion
): TariffDiffItem[] {
  const diffs: TariffDiffItem[] = [];
  const allCodes = new Set<TariffCategoryCode>([
    ...(Object.keys(older.categories) as TariffCategoryCode[]),
    ...(Object.keys(newer.categories) as TariffCategoryCode[]),
  ]);

  for (const code of allCodes) {
    const oldCat = older.categories[code];
    const newCat = newer.categories[code];
    if (!oldCat || !newCat) {
      diffs.push({
        category: code,
        field: 'category',
        before: oldCat ? 'present' : 'absent',
        after: newCat ? 'present' : 'absent',
      });
      continue;
    }

    const oldFixed = oldCat.fixedChargeBands.map((b) => `₹${b.ratePerKwBiMonthly}/kW`).join(', ');
    const newFixed = newCat.fixedChargeBands.map((b) => `₹${b.ratePerKwBiMonthly}/kW`).join(', ');
    if (oldFixed !== newFixed) {
      diffs.push({ category: code, field: 'fixedCharge', before: oldFixed, after: newFixed });
    }

    const maxSched = Math.max(oldCat.schedules.length, newCat.schedules.length);
    for (let i = 0; i < maxSched; i += 1) {
      const os = oldCat.schedules[i];
      const ns = newCat.schedules[i];
      if (!os || !ns) {
        diffs.push({
          category: code,
          field: `schedule[${i}]`,
          before: os?.label ?? 'none',
          after: ns?.label ?? 'none',
        });
        continue;
      }
      if (os.freeUnits !== ns.freeUnits) {
        diffs.push({
          category: code,
          field: `${ns.label} · freeUnits`,
          before: `${os.freeUnits} units`,
          after: `${ns.freeUnits} units`,
        });
      }
      const oldCons = os.consumerSlabs
        .map((s) => `${s.fromUnit}-${s.toUnit ?? '∞'}:₹${s.ratePerUnit}`)
        .join(' | ');
      const newCons = ns.consumerSlabs
        .map((s) => `${s.fromUnit}-${s.toUnit ?? '∞'}:₹${s.ratePerUnit}`)
        .join(' | ');
      if (oldCons !== newCons) {
        diffs.push({
          category: code,
          field: `${ns.label} · consumerSlabs`,
          before: oldCons,
          after: newCons,
        });
      }
      const oldApp = os.approvedSlabs
        .map((s) => `${s.fromUnit}-${s.toUnit ?? '∞'}:₹${s.ratePerUnit}`)
        .join(' | ');
      const newApp = ns.approvedSlabs
        .map((s) => `${s.fromUnit}-${s.toUnit ?? '∞'}:₹${s.ratePerUnit}`)
        .join(' | ');
      if (oldApp !== newApp) {
        diffs.push({
          category: code,
          field: `${ns.label} · approvedSlabs`,
          before: oldApp,
          after: newApp,
        });
      }
    }
  }

  return diffs;
}
