import type { ActivityLevel, NutrientTarget, PersonProfile, WeightEntry } from './types.js'

/**
 * Canonical nutrient IDs we use for targets + dashboard.
 * We normalize foods to include Energy as nutrientId 1008 even if Foundation Foods uses 2047/2048.
 */
export const NUTRIENT_IDS = {
  ENERGY_KCAL: 1008,
  PROTEIN_G: 1003,
  FIBER_G: 1079,
} as const

export type TargetGenerationArgs = {
  now?: Date
  includeMicronutrients?: boolean
  useGoalWeight?: boolean
}

export type TargetGenerationResult = {
  targets: NutrientTarget[]
  watchouts: string[]
  notes: string[]
  debug?: Record<string, unknown>
}

function lbToKg(lb: number): number {
  return lb * 0.45359237
}

function inToCm(inches: number): number {
  return inches * 2.54
}

function roundTo(n: number, step: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(step) || step <= 0) return n
  return Math.round(n / step) * step
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

function parseSex(sex?: string): 'male' | 'female' | undefined {
  const s = (sex ?? '').trim().toLowerCase()
  if (!s) return undefined
  if (['m', 'male', 'man'].includes(s)) return 'male'
  if (['f', 'female', 'woman'].includes(s)) return 'female'
  return undefined
}

function parseActivityLevel(level?: string): ActivityLevel {
  const s = (level ?? '').trim().toLowerCase()
  if (s === 'sedentary') return 'sedentary'
  if (s === 'light') return 'light'
  if (s === 'moderate') return 'moderate'
  if (s === 'very') return 'very'
  if (s === 'athlete') return 'athlete'
  // Default: you explicitly said “light lifestyle” for now
  return 'light'
}

function activityFactor(level: ActivityLevel): number {
  switch (level) {
    case 'sedentary':
      return 1.2
    case 'light':
      return 1.375
    case 'moderate':
      return 1.55
    case 'very':
      return 1.725
    case 'athlete':
      return 1.9
  }
}

function proteinMultiplier(level: ActivityLevel): number {
  // Strong opinion: protein should NOT be “RDA minimal” if you’re trying to preserve lean mass
  // while drifting down to goal weight. This is still conservative.
  switch (level) {
    case 'sedentary':
      return 1.2
    case 'light':
      return 1.4
    case 'moderate':
      return 1.6
    case 'very':
      return 1.7
    case 'athlete':
      return 1.8
  }
}

function yearsOld(dobISO: string, now: Date): number | undefined {
  const dob = new Date(dobISO)
  if (!Number.isFinite(dob.getTime())) return undefined
  let age = now.getFullYear() - dob.getFullYear()
  const m = now.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1
  return age >= 0 && age < 130 ? age : undefined
}

function mifflinStJeorBmr(sex: 'male' | 'female', weightKg: number, heightCm: number, ageYears: number): number {
  // Mifflin-St Jeor:
  // male:   10*kg + 6.25*cm - 5*age + 5
  // female: 10*kg + 6.25*cm - 5*age - 161
  const base = 10 * weightKg + 6.25 * heightCm - 5 * ageYears
  return sex === 'male' ? base + 5 : base - 161
}

function weightTrendLbPerWeek(weightLog: WeightEntry[], now: Date, lookbackDays = 28): number | undefined {
  if (!Array.isArray(weightLog) || weightLog.length < 2) return undefined

  const cutoff = new Date(now)
  cutoff.setDate(cutoff.getDate() - lookbackDays)

  const pts = weightLog
    .map(e => ({
      t: new Date(e.dateISO).getTime(),
      w: Number(e.weightLb),
    }))
    .filter(p => Number.isFinite(p.t) && Number.isFinite(p.w) && p.t >= cutoff.getTime() && p.t <= now.getTime())
    .sort((a, b) => a.t - b.t)

  if (pts.length < 2) return undefined

  // Linear regression slope (w vs day)
  const t0 = pts[0]!.t
  const xs = pts.map(p => (p.t - t0) / (1000 * 60 * 60 * 24)) // days
  const ys = pts.map(p => p.w)

  const n = xs.length
  const xBar = xs.reduce((a, b) => a + b, 0) / n
  const yBar = ys.reduce((a, b) => a + b, 0) / n

  let num = 0
  let den = 0
  for (let i = 0; i < n; i++) {
    const dx = xs[i]! - xBar
    num += dx * (ys[i]! - yBar)
    den += dx * dx
  }
  if (den === 0) return undefined

  const slopeLbPerDay = num / den
  return slopeLbPerDay * 7
}

export function computeNutritionWatchouts(person: PersonProfile): string[] {
  const set = new Set<string>()

  const diet = (person.dietPattern ?? '').toString().trim().toLowerCase()
  const veganLike = diet === 'vegan' || diet === 'mostlyvegan'
  const vegetarianLike = veganLike || diet === 'vegetarian'

  if (veganLike) {
    ;[
      'Vitamin B12',
      'Iodine',
      'Iron',
      'Zinc',
      'Calcium',
      'Vitamin D',
      'Omega-3 (EPA/DHA)',
      'Choline',
    ].forEach(x => set.add(x))
  } else if (vegetarianLike) {
    ;['Vitamin B12', 'Iron', 'Zinc', 'Omega-3 (EPA/DHA)', 'Iodine'].forEach(x => set.add(x))
  }

  const trying = Boolean(person.prePregnancy?.enabled)
  const preg = Boolean(person.pregnancy?.enabled)

  if (trying || preg) {
    ;['Folate/Folic acid', 'Iodine', 'Iron', 'Choline', 'Omega-3 (DHA)'].forEach(x => set.add(x))
  }

  if (preg) {
    ;['Vitamin D', 'Calcium', 'Protein adequacy'].forEach(x => set.add(x))
  }

  return Array.from(set.values())
}

export function generateBaselineTargets(person: PersonProfile, args?: TargetGenerationArgs): TargetGenerationResult {
  const now = args?.now ?? new Date()
  const useGoalWeight = args?.useGoalWeight ?? true

  const sex = parseSex(person.sex)
  const level = parseActivityLevel(person.activityLevel?.toString())
  const heightIn = typeof person.heightIn === 'number' ? person.heightIn : undefined
  const dobISO = person.dateOfBirthISO

  const lastLogged = person.weightLog?.slice(-1)[0]?.weightLb

  const weightLb = useGoalWeight
    ? (person.targetWeightLb ?? person.currentWeightLb ?? lastLogged)
    : (person.currentWeightLb ?? person.targetWeightLb ?? lastLogged)


  if (!sex) throw new Error(`Missing/invalid sex for ${person.name}. Expected "male" or "female".`)
  if (!heightIn || !Number.isFinite(heightIn)) throw new Error(`Missing/invalid heightIn for ${person.name}.`)
  if (!dobISO) throw new Error(`Missing dateOfBirthISO for ${person.name}.`)
  if (!weightLb || !Number.isFinite(weightLb)) throw new Error(`Missing target/current weight for ${person.name}.`)

  const age = yearsOld(dobISO, now)
  if (age == null) throw new Error(`Invalid dateOfBirthISO for ${person.name}: "${dobISO}".`)

  const weightKg = lbToKg(weightLb)
  const heightCm = inToCm(heightIn)

  const bmr = mifflinStJeorBmr(sex, weightKg, heightCm, age)
  const tdee = bmr * activityFactor(level)

  // Base calories = “maintenance at goal weight” (your stated intent)
  let kcal = tdee

  // Pregnancy energy bump (common guidance: +0 / +340 / +452)
  if (person.pregnancy?.enabled) {
    const tri = person.pregnancy.trimester
    if (tri === 2) kcal += 340
    if (tri === 3) kcal += 452
  }

  // Feedback loop from trend (if logging exists).
  // Strong opinion: make small corrections; don’t whip-saw.
  const trend = weightTrendLbPerWeek(person.weightLog ?? [], now)
  let kcalAdjustment = 0
  if (trend != null) {
    if (trend > 0.25) kcalAdjustment = -150 // gaining
    else if (trend >= -0.25 && trend <= 0.25) kcalAdjustment = -100 // flat
    else if (trend < -1.5) kcalAdjustment = +150 // dropping too fast
  }
  kcal += kcalAdjustment

  // Floors (don’t be stupid-low by accident)
  const floor = sex === 'male' ? 1500 : 1200
  kcal = clamp(kcal, floor, 4500)
  kcal = roundTo(kcal, 10)

  // Protein
  let proteinG = proteinMultiplier(level) * weightKg

  // Pregnancy protein bump (simple first-pass)
  if (person.pregnancy?.enabled) proteinG += 25

  // Vegan-ish buffer (digestibility + “oops I under-ate protein” reality)
  const diet = (person.dietPattern ?? '').toString().trim().toLowerCase()
  if (diet === 'vegan' || diet === 'mostlyvegan') proteinG *= 1.1

  proteinG = roundTo(proteinG, 1)

  // Fiber
  // Use a hybrid: sex baseline and “14g / 1000 kcal” rule-of-thumb.
  const baseFiber = sex === 'male' ? 38 : 25
  const perKcal = (kcal / 1000) * 14
  let fiberG = Math.max(baseFiber, perKcal)

  // Pregnancy AI commonly referenced: 28g/day (don’t let it fall below that)
  if (person.pregnancy?.enabled) fiberG = Math.max(fiberG, 28)

  fiberG = roundTo(fiberG, 1)

  const targets: NutrientTarget[] = [
    { nutrientId: NUTRIENT_IDS.ENERGY_KCAL, name: 'Energy', unitName: 'kcal', daily: kcal },
    { nutrientId: NUTRIENT_IDS.PROTEIN_G, name: 'Protein', unitName: 'g', daily: proteinG },
    { nutrientId: NUTRIENT_IDS.FIBER_G, name: 'Fiber, total dietary', unitName: 'g', daily: fiberG },
  ]

  const notes: string[] = [
    'Calories are estimated as maintenance at goal weight using Mifflin–St Jeor * activity factor.',
    'Trend-based adjustment uses small kcal nudges based on recent weight log slope.',
    'Protein is scaled by activity level, with a vegan-ish buffer and pregnancy bump when enabled.',
  ]

  if (args?.includeMicronutrients) {
    notes.push('Micronutrients: not generated yet (planned once DRIs are imported).')
  }

  return {
    targets,
    watchouts: computeNutritionWatchouts(person),
    notes,
    debug: {
      sex,
      activityLevel: level,
      ageYears: age,
      weightLbUsed: weightLb,
      bmr: roundTo(bmr, 1),
      tdee: roundTo(tdee, 1),
      kcalAdjustment,
      weightTrendLbPerWeek: trend ?? null,
    },
  }
}
