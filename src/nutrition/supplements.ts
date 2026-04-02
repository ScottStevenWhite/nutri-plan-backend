import type {
  NutrientAmount,
  PersonProfile,
  SupplementPlanItem,
  SupplementProduct,
  SupplementDose,
} from "../types.js";
import { parseISODateToUTCDate, diffDaysUTC } from "./date.js";
import { scaleNutrientList } from "./vector.js";

export type SupplementIntake = {
  productId: string;
  productName: string;
  doseMultiplier: number;
  defaultDose: SupplementDose;
  nutrients: NutrientAmount[];
  warnings: string[];
};

export function supplementAppliesOnDate(
  item: SupplementPlanItem,
  dayDateISO: string,
  planStartDateISO: string
): { applies: boolean; warnings: string[] } {
  const warnings: string[] = [];
  if (!item.enabled) return { applies: false, warnings };

  const scheduleType = item.scheduleType;
  if (scheduleType === "asNeeded") {
    // We can't infer usage. Don't count it.
    warnings.push(`Supplement item "${item.id}" is asNeeded; not counted in totals.`);
    return { applies: false, warnings };
  }

  if (scheduleType === "daily") return { applies: true, warnings };

  const day = parseISODateToUTCDate(dayDateISO);
  if (!day) {
    warnings.push(`Invalid dateISO "${dayDateISO}" while evaluating supplements.`);
    return { applies: false, warnings };
  }

  if (scheduleType === "daysOfWeek") {
    const dow = day.getUTCDay(); // 0=Sun..6=Sat
    const allowed = Array.isArray(item.daysOfWeek) ? item.daysOfWeek : [];
    return { applies: allowed.includes(dow), warnings };
  }

  if (scheduleType === "interval") {
    const startISO = item.startDateISO || planStartDateISO;
    const start = parseISODateToUTCDate(startISO);
    if (!start) {
      warnings.push(`Invalid interval startDateISO "${startISO}" for supplement item "${item.id}".`);
      return { applies: false, warnings };
    }
    const every = Number(item.intervalDays);
    if (!Number.isFinite(every) || every <= 0) {
      warnings.push(`Invalid intervalDays for supplement item "${item.id}".`);
      return { applies: false, warnings };
    }
    const daysSince = diffDaysUTC(start, day);
    if (daysSince < 0) return { applies: false, warnings };
    return { applies: daysSince % every === 0, warnings };
  }

  warnings.push(`Unknown scheduleType "${scheduleType}" for supplement item "${item.id}".`);
  return { applies: false, warnings };
}

export function computeSupplementIntakesForDay(args: {
  person: PersonProfile;
  productsById: Record<string, SupplementProduct>;
  dayDateISO: string;
  planStartDateISO: string;
}): { intakes: SupplementIntake[]; warnings: string[] } {
  const { person, productsById, dayDateISO, planStartDateISO } = args;

  const warnings: string[] = [];
  const planItems = person.supplementPlan?.items ?? [];

  const byProductDose: Record<string, number> = {};
  const intakes: SupplementIntake[] = [];

  for (const item of planItems) {
    const { applies, warnings: itemWarnings } = supplementAppliesOnDate(item, dayDateISO, planStartDateISO);
    if (itemWarnings.length) warnings.push(...itemWarnings);
    if (!applies) continue;

    const product = productsById[item.productId];
    if (!product) {
      warnings.push(`SupplementPlanItem "${item.id}" references missing productId="${item.productId}".`);
      continue;
    }

    const doseMultiplier = Number(item.dose);
    if (!Number.isFinite(doseMultiplier) || doseMultiplier <= 0) {
      warnings.push(`SupplementPlanItem "${item.id}" has invalid dose=${item.dose}.`);
      continue;
    }

    byProductDose[product.id] = (byProductDose[product.id] ?? 0) + doseMultiplier;

    const nutrients = scaleNutrientList(product.nutrientsPerDose ?? [], doseMultiplier);

    intakes.push({
      productId: product.id,
      productName: product.name,
      doseMultiplier,
      defaultDose: product.defaultDose,
      nutrients,
      warnings: [],
    });
  }

  // Safe max dose/day checks
  for (const [productId, totalDose] of Object.entries(byProductDose)) {
    const p = productsById[productId];
    if (!p) continue;
    const max = p.maxDosesPerDay;
    if (max !== undefined && Number.isFinite(max) && totalDose > max) {
      warnings.push(
        `Supplement "${p.name}" exceeds maxDosesPerDay (${totalDose} > ${max}) on ${dayDateISO}.`
      );
    }
  }

  return { intakes, warnings };
}
