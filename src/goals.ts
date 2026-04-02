// src/goals.ts
import type { Goal, GoalEnforcement, GoalPeriod, GoalType, NutrientTarget, PersonProfile } from './types.js'
import { generateBaselineTargets, NUTRIENT_IDS } from './targets.js'

type AnyObj = Record<string, any>

function isObj(v: any): v is AnyObj {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function asStr(v: any): string | undefined {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  return s ? s : undefined
}

function asNum(v: any): number | undefined {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : undefined
}

function asBool(v: any): boolean | undefined {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase()
    if (s === 'true') return true
    if (s === 'false') return false
  }
  return undefined
}

function uniqStr(xs: string[]): string[] {
  return Array.from(new Set(xs.map(x => String(x).trim()).filter(Boolean)))
}

function normalizeStringArray(v: any): string[] {
  if (!Array.isArray(v)) return []
  return uniqStr(v.map(x => String(x)))
}

export function goalKeyForNutrient(nutrientId: number): string {
  return `nutrient:${Math.trunc(Number(nutrientId))}`
}

export function goalKeyForFoodGroup(groupId: string): string {
  return `foodGroup:${String(groupId).trim().toLowerCase()}`
}

export function goalKeyForSupplement(supplementId: string): string {
  return `supplement:${String(supplementId).trim().toLowerCase()}`
}

export function defaultGoalId(key: string, period: GoalPeriod): string {
  // Deterministic id helps merges + history comparisons.
  return `goal:${key}:${period}`
}

export function normalizeGoalType(v: any): GoalType {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'nutrient') return 'nutrient'
  if (s === 'foodgroup' || s === 'food_group' || s === 'food-group') return 'foodGroup'
  if (s === 'supplement') return 'supplement'
  return 'other'
}

export function normalizeGoalPeriod(v: any): GoalPeriod {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'weekly' || s === 'week') return 'weekly'
  return 'daily'
}

export function normalizeGoalEnforcement(v: any): GoalEnforcement {
  const s = String(v ?? '').trim().toLowerCase()

  if (s === 'daily_strict' || s === 'daily-strict' || s === 'daily') return 'daily_strict'
  if (s === 'weekly_total' || s === 'weekly-total' || s === 'weekly') return 'weekly_total'
  if (s === 'weekly_average' || s === 'weekly-average') return 'weekly_average'
  if (s === 'hybrid') return 'hybrid'

  // sane default:
  return 'daily_strict'
}

export function goalSignature(g: Pick<Goal, 'key' | 'period'>): string {
  return `${g.key}__${g.period}`
}

export function normalizeGoalAny(v: any): Goal | undefined {
  if (!isObj(v)) return undefined

  const key = asStr(v.key)
  const name = asStr(v.name)
  const unit = asStr(v.unit)

  if (!key || !name || !unit) return undefined

  const period = normalizeGoalPeriod(v.period)
  const enforcement = normalizeGoalEnforcement(v.enforcement)

  const min = asNum(v.min)
  const target = asNum(v.target)
  const max = asNum(v.max)
  const dailyFloor = asNum(v.dailyFloor)

  const hardMin = asBool(v.hardMin) ?? false
  const hardMax = asBool(v.hardMax) ?? false
  const enabled = asBool(v.enabled) ?? true

  const weight = asNum(v.weight)
  const tolerancePct = asNum(v.tolerancePct)

  const id = asStr(v.id) ?? defaultGoalId(key, period)

  return {
    id,
    type: normalizeGoalType(v.type),
    key,
    name,
    unit,
    period,
    enforcement,

    min: min == null ? undefined : min,
    target: target == null ? undefined : target,
    max: max == null ? undefined : max,

    dailyFloor: dailyFloor == null ? undefined : dailyFloor,

    hardMin,
    hardMax,

    weight: weight == null ? 1 : weight,
    tolerancePct: tolerancePct == null ? undefined : tolerancePct,

    enabled,

    source: asStr(v.source) ?? undefined,
    notes: asStr(v.notes) ?? undefined,
  }
}

export function normalizeGoalsAny(v: any): Goal[] {
  if (!Array.isArray(v)) return []
  const out: Goal[] = []
  for (const it of v) {
    const g = normalizeGoalAny(it)
    if (!g) continue
    out.push(g)
  }

  // De-dupe by signature (keep first)
  const seen = new Set<string>()
  const deduped: Goal[] = []
  for (const g of out) {
    const sig = goalSignature(g)
    if (seen.has(sig)) continue
    seen.add(sig)
    deduped.push(g)
  }

  return deduped
}

function findDailyTarget(targets: NutrientTarget[], nutrientId: number): number | undefined {
  const t = targets.find(x => Number(x.nutrientId) === Number(nutrientId))
  const daily = t?.daily
  return typeof daily === 'number' && Number.isFinite(daily) ? daily : undefined
}

function roundTo(n: number, step: number): number {
  if (!Number.isFinite(n) || !Number.isFinite(step) || step <= 0) return n
  return Math.round(n / step) * step
}

export function upsertGoalsBySignature(args: {
  existing: Goal[]
  updates: Goal[]
  overwriteExisting?: boolean
}): Goal[] {
  const overwriteExisting = Boolean(args.overwriteExisting)

  const existing = Array.isArray(args.existing) ? args.existing : []
  const updates = Array.isArray(args.updates) ? args.updates : []

  const bySig = new Map<string, Goal>()
  for (const g of existing) bySig.set(goalSignature(g), g)

  // Preserve existing order, but replace when overwriting
  const next = [...existing]

  function replaceInPlace(sig: string, g: Goal) {
    const idx = next.findIndex(x => goalSignature(x) === sig)
    if (idx >= 0) next[idx] = g
    else next.push(g)
  }

  for (const g of updates) {
    const sig = goalSignature(g)
    const prior = bySig.get(sig)
    if (!prior) {
      bySig.set(sig, g)
      next.push(g)
      continue
    }

    if (overwriteExisting) {
      bySig.set(sig, g)
      replaceInPlace(sig, g)
    }
  }

  // Ensure no dupes
  const seen = new Set<string>()
  return next.filter(g => {
    const sig = goalSignature(g)
    if (seen.has(sig)) return false
    seen.add(sig)
    return true
  })
}

export type GoalGenerationArgs = {
  now?: Date
  baselineTargets?: NutrientTarget[]
  days?: number
}

export type GoalGenerationResult = {
  goals: Goal[]
  notes: string[]
  debug?: Record<string, unknown>
}

/**
 * Macro goals derived from baseline targets.
 * This is the "always-on" substrate for the planner.
 */
export function macroGoalsFromBaselineTargets(
  targets: NutrientTarget[],
  args?: { days?: number; source?: string },
): Goal[] {
  const days = args?.days ?? 7
  const source = args?.source ?? 'baseline'

  const kcal = findDailyTarget(targets, NUTRIENT_IDS.ENERGY_KCAL)
  const proteinG = findDailyTarget(targets, NUTRIENT_IDS.PROTEIN_G)
  const fiberG = findDailyTarget(targets, NUTRIENT_IDS.FIBER_G)

  const out: Goal[] = []

  if (kcal != null) {
    const weekly = kcal * days
    const target = roundTo(weekly, 10)
    const min = roundTo(target * 0.95, 10)
    const max = roundTo(target * 1.05, 10)

    out.push({
      id: defaultGoalId(goalKeyForNutrient(NUTRIENT_IDS.ENERGY_KCAL), 'weekly'),
      type: 'nutrient',
      key: goalKeyForNutrient(NUTRIENT_IDS.ENERGY_KCAL),
      name: 'Energy',
      unit: 'kcal',
      period: 'weekly',
      enforcement: 'weekly_total',
      min,
      target,
      max,
      dailyFloor: undefined,
      hardMin: false,
      hardMax: false,
      weight: 3,
      tolerancePct: 0.05,
      enabled: true,
      source,
      notes: 'Weekly energy band derived from baseline daily calories.',
    })
  }

  if (proteinG != null) {
    const target = roundTo(proteinG, 1)
    const min = roundTo(target, 1)

    out.push({
      id: defaultGoalId(goalKeyForNutrient(NUTRIENT_IDS.PROTEIN_G), 'daily'),
      type: 'nutrient',
      key: goalKeyForNutrient(NUTRIENT_IDS.PROTEIN_G),
      name: 'Protein',
      unit: 'g',
      period: 'daily',
      enforcement: 'daily_strict',
      min,
      target,
      max: undefined,
      dailyFloor: undefined,
      hardMin: true,
      hardMax: false,
      weight: 4,
      tolerancePct: 0.1,
      enabled: true,
      source,
      notes: 'Protein daily minimum derived from baseline target.',
    })
  }

  if (fiberG != null) {
    const target = roundTo(fiberG, 1)
    const min = roundTo(target, 1)

    out.push({
      id: defaultGoalId(goalKeyForNutrient(NUTRIENT_IDS.FIBER_G), 'daily'),
      type: 'nutrient',
      key: goalKeyForNutrient(NUTRIENT_IDS.FIBER_G),
      name: 'Fiber, total dietary',
      unit: 'g',
      period: 'daily',
      enforcement: 'daily_strict',
      min,
      target,
      max: undefined,
      dailyFloor: undefined,
      hardMin: true,
      hardMax: false,
      weight: 2,
      tolerancePct: 0.15,
      enabled: true,
      source,
      notes: 'Fiber daily minimum derived from baseline target.',
    })
  }

  return out
}

/**
 * Generate a "good enough to optimize" default goal set.
 * Today this is macro-first, with a framework for food groups and supplements.
 *
 * You can later replace/overlay this with Blueprint goals (stored in DB or a JSON seed)
 * without changing the planner contract.
 */
export function generateDefaultGoals(person: PersonProfile, args?: GoalGenerationArgs): GoalGenerationResult {
  const now = args?.now ?? new Date()
  const days = args?.days ?? 7

  const baselineTargets =
    Array.isArray(args?.baselineTargets) && args!.baselineTargets!.length
      ? args!.baselineTargets!
      : generateBaselineTargets(person, { now, useGoalWeight: true }).targets

  const macroGoals = macroGoalsFromBaselineTargets(baselineTargets, { days, source: 'baseline' })

  // Framework: food group goals (planner will enforce once you have food-group classification).
  // These defaults are deliberately conservative and can be tuned per household.
  const foodGroupGoals: Goal[] = [
    {
      id: defaultGoalId(goalKeyForFoodGroup('vegetables'), 'daily'),
      type: 'foodGroup',
      key: goalKeyForFoodGroup('vegetables'),
      name: 'Vegetables',
      unit: 'servings',
      period: 'daily',
      enforcement: 'daily_strict',
      min: 3,
      target: 5,
      max: undefined,
      dailyFloor: undefined,
      hardMin: false,
      hardMax: false,
      weight: 1,
      tolerancePct: 0.2,
      enabled: false, // enable once food-group classification exists
      source: 'starter',
      notes: 'Enable once food-group classification is implemented.',
    },
    {
      id: defaultGoalId(goalKeyForFoodGroup('fruits'), 'daily'),
      type: 'foodGroup',
      key: goalKeyForFoodGroup('fruits'),
      name: 'Fruits',
      unit: 'servings',
      period: 'daily',
      enforcement: 'daily_strict',
      min: 1,
      target: 2,
      max: undefined,
      dailyFloor: undefined,
      hardMin: false,
      hardMax: false,
      weight: 0.75,
      tolerancePct: 0.25,
      enabled: false,
      source: 'starter',
      notes: 'Enable once food-group classification is implemented.',
    },
    {
      id: defaultGoalId(goalKeyForFoodGroup('legumes'), 'daily'),
      type: 'foodGroup',
      key: goalKeyForFoodGroup('legumes'),
      name: 'Legumes',
      unit: 'servings',
      period: 'daily',
      enforcement: 'weekly_average',
      min: 0.5,
      target: 1,
      max: undefined,
      dailyFloor: 0,
      hardMin: false,
      hardMax: false,
      weight: 0.75,
      tolerancePct: 0.3,
      enabled: false,
      source: 'starter',
      notes: 'Enable once food-group classification is implemented.',
    },
    {
      id: defaultGoalId(goalKeyForFoodGroup('whole_grains'), 'daily'),
      type: 'foodGroup',
      key: goalKeyForFoodGroup('whole_grains'),
      name: 'Whole grains',
      unit: 'servings',
      period: 'daily',
      enforcement: 'weekly_average',
      min: 0.5,
      target: 1,
      max: undefined,
      dailyFloor: 0,
      hardMin: false,
      hardMax: false,
      weight: 0.5,
      tolerancePct: 0.35,
      enabled: false,
      source: 'starter',
      notes: 'Enable once food-group classification is implemented.',
    },
  ]

  const goals = normalizeGoalsAny([...macroGoals, ...foodGroupGoals])

  return {
    goals,
    notes: [
      'Generated macro goals from baseline targets (Energy weekly band, Protein/Fiber daily mins).',
      'Added disabled food-group goals as framework (enable once food-group classification exists).',
    ],
    debug: {
      generatedAtISO: now.toISOString(),
      days,
      baselineTargets: baselineTargets.map(t => ({ nutrientId: t.nutrientId, daily: t.daily })),
    },
  }
}
