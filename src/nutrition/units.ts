export type NormalizedUnit = string;

const UNIT_ALIASES: Record<string, NormalizedUnit> = {
  kcal: "kcal",
  kilocalorie: "kcal",
  kilocalories: "kcal",
  calories: "kcal",
  calorie: "kcal",

  kj: "kj",
  kilojoule: "kj",
  kilojoules: "kj",

  g: "g",
  gram: "g",
  grams: "g",

  mg: "mg",
  milligram: "mg",
  milligrams: "mg",

  ug: "ug",
  "µg": "ug",
  mcg: "ug",
  microgram: "ug",
  micrograms: "ug",

  iu: "iu",
  "international unit": "iu",
  "international units": "iu",
};

export function normalizeUnitName(unitName: unknown): NormalizedUnit {
  const raw = String(unitName ?? "").trim();
  if (!raw) return "";
  const lower = raw.toLowerCase();
  return UNIT_ALIASES[lower] ?? lower;
}

function isMassUnit(u: string): u is "g" | "mg" | "ug" {
  return u === "g" || u === "mg" || u === "ug";
}

function isEnergyUnit(u: string): u is "kcal" | "kj" {
  return u === "kcal" || u === "kj";
}

export function convertAmount(amount: number, fromUnitRaw: string, toUnitRaw: string): number | undefined {
  if (!Number.isFinite(amount)) return undefined;

  const fromUnit = normalizeUnitName(fromUnitRaw);
  const toUnit = normalizeUnitName(toUnitRaw);
  if (!fromUnit || !toUnit) return undefined;

  if (fromUnit === toUnit) return amount;

  // Mass conversions
  if (isMassUnit(fromUnit) && isMassUnit(toUnit)) {
    const toGrams = (v: number, u: "g" | "mg" | "ug") => {
      if (u === "g") return v;
      if (u === "mg") return v / 1000;
      return v / 1_000_000;
    };
    const fromGrams = (g: number, u: "g" | "mg" | "ug") => {
      if (u === "g") return g;
      if (u === "mg") return g * 1000;
      return g * 1_000_000;
    };
    const grams = toGrams(amount, fromUnit);
    return fromGrams(grams, toUnit);
  }

  // Energy conversions
  if (isEnergyUnit(fromUnit) && isEnergyUnit(toUnit)) {
    // 1 kcal = 4.184 kJ
    if (fromUnit === "kcal" && toUnit === "kj") return amount * 4.184;
    if (fromUnit === "kj" && toUnit === "kcal") return amount / 4.184;
  }

  return undefined;
}
