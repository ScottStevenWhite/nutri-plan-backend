import type { FoodDetailsLite, NutrientAmount } from './types.js'

type AnyJson = any

// Foundation Foods often uses:
// 2047 = Metabolizable Energy (Atwater General Factor)
// 2048 = Metabolizable Energy (Atwater Specific Factor)
// while 1008 ("Energy") may be missing.
// We canonicalize so the app always has nutrientId 1008 for calories.
const ENERGY_KCAL = 1008
const ENERGY_ATWATER_GENERAL = 2047
const ENERGY_ATWATER_SPECIFIC = 2048
const ENERGY_KJ = 1062

export function normalizeFoodDetails(food: AnyJson): FoodDetailsLite {
  const now = new Date().toISOString()
  const fdcId = Number(food?.fdcId)
  const description = String(food?.description ?? `FDC ${fdcId}`)
  const dataType = food?.dataType ? String(food.dataType) : undefined
  const brandOwner = food?.brandOwner ? String(food.brandOwner) : undefined
  const servingSize = typeof food?.servingSize === 'number' ? food.servingSize : undefined
  const servingSizeUnit = food?.servingSizeUnit ? String(food.servingSizeUnit) : undefined

  const foodNutrientsRaw = Array.isArray(food?.foodNutrients) ? food.foodNutrients : []
  const nutrients: NutrientAmount[] = foodNutrientsRaw
    .map((n: AnyJson) => {
      const nutrient = n?.nutrient ?? n
      const nutrientId = Number(nutrient?.id ?? n?.nutrientId)
      const name = String(nutrient?.name ?? n?.name ?? '')
      const unitName = String(nutrient?.unitName ?? n?.unitName ?? '')
      const amount = Number(n?.amount ?? n?.value ?? NaN)
      if (!Number.isFinite(nutrientId) || !name || !Number.isFinite(amount)) return undefined
      return { nutrientId, name, unitName, amount }
    })
    .filter(Boolean) as NutrientAmount[]

  const byId = new Map<number, NutrientAmount>()
  for (const n of nutrients) {
    const existing = byId.get(n.nutrientId)
    byId.set(n.nutrientId, existing ? { ...existing, amount: existing.amount + n.amount } : n)
  }

  // Canonicalize calories as nutrientId 1008 (kcal).
  if (!byId.has(ENERGY_KCAL)) {
    const src = byId.get(ENERGY_ATWATER_GENERAL) ?? byId.get(ENERGY_ATWATER_SPECIFIC)
    if (src && src.unitName.toLowerCase() === 'kcal') {
      byId.set(ENERGY_KCAL, { nutrientId: ENERGY_KCAL, name: 'Energy', unitName: 'kcal', amount: src.amount })
    } else {
      const kj = byId.get(ENERGY_KJ)
      if (kj && kj.unitName.toLowerCase() === 'kj') {
        byId.set(ENERGY_KCAL, { nutrientId: ENERGY_KCAL, name: 'Energy', unitName: 'kcal', amount: kj.amount / 4.184 })
      }
    }
  }

  return {
    fdcId,
    description,
    dataType,
    brandOwner,
    servingSize,
    servingSizeUnit,
    foodNutrients: Array.from(byId.values()).sort((a, b) => a.nutrientId - b.nutrientId),
    lastFetchedISO: now,
  }
}
