import type { NutrientAmount } from "../types.js";
import { convertAmount, normalizeUnitName } from "./units.js";

export type NutrientVector = Map<number, NutrientAmount>;

export function createNutrientVector(): NutrientVector {
  return new Map<number, NutrientAmount>();
}

export function addNutrientAmount(
  vec: NutrientVector,
  amt: NutrientAmount,
  warnings?: string[]
): void {
  const nutrientId = Number(amt.nutrientId);
  if (!Number.isFinite(nutrientId)) return;

  const amount = Number(amt.amount);
  if (!Number.isFinite(amount)) return;

  const name = String(amt.name ?? "").trim() || `Nutrient ${nutrientId}`;
  const unitName = normalizeUnitName(amt.unitName);

  const existing = vec.get(nutrientId);
  if (!existing) {
    vec.set(nutrientId, { nutrientId, name, unitName, amount });
    return;
  }

  const existingUnit = normalizeUnitName(existing.unitName);
  if (existingUnit === unitName) {
    existing.amount += amount;
    vec.set(nutrientId, existing);
    return;
  }

  const converted = convertAmount(amount, unitName, existingUnit);
  if (converted !== undefined) {
    existing.amount += converted;
    vec.set(nutrientId, existing);
    return;
  }

  // Try the other direction (rare, but lets us converge on a better canonical unit)
  const convertedExisting = convertAmount(existing.amount, existingUnit, unitName);
  if (convertedExisting !== undefined) {
    vec.set(nutrientId, { nutrientId, name, unitName, amount: convertedExisting + amount });
    warnings?.push(
      `Unit mismatch for nutrientId=${nutrientId}; converted existing ${existingUnit} -> ${unitName} to sum safely.`
    );
    return;
  }

  warnings?.push(
    `Unit mismatch for nutrientId=${nutrientId}; cannot convert "${existingUnit}" <-> "${unitName}". Keeping first value only.`
  );
}

export function addScaledNutrients(
  vec: NutrientVector,
  nutrients: NutrientAmount[],
  factor: number,
  warnings?: string[]
): void {
  if (!Number.isFinite(factor)) return;
  for (const n of nutrients) {
    addNutrientAmount(
      vec,
      {
        nutrientId: n.nutrientId,
        name: n.name,
        unitName: n.unitName,
        amount: Number(n.amount) * factor,
      },
      warnings
    );
  }
}

export function nutrientVectorToList(vec: NutrientVector): NutrientAmount[] {
  return Array.from(vec.values()).sort((a, b) => a.nutrientId - b.nutrientId);
}

export function scaleNutrientList(list: NutrientAmount[], factor: number): NutrientAmount[] {
  if (!Number.isFinite(factor)) return list.map((n) => ({ ...n }));
  return list.map((n) => ({
    nutrientId: n.nutrientId,
    name: n.name,
    unitName: n.unitName,
    amount: Number(n.amount) * factor,
  }));
}

export function getNutrientAmount(list: NutrientAmount[], nutrientId: number): NutrientAmount | undefined {
  return list.find((n) => n.nutrientId === nutrientId);
}
