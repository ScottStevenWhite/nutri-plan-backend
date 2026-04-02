import type {
  AppState,
  Goal,
  GroceryLineStatus,
  GroceryState,
  NutrientTarget,
  PersonProfile,
  Recipe,
  Supplement,
  SupplementCategory,
  WeightEntry,
} from './types.js'
import { defaultPeople, emptyState, STATE_VERSION } from './defaults.js'
import { generateBaselineTargets } from './targets.js'
import { normalizeHousehold } from './household.js'
import { defaultEquipmentCatalog, upgradeEquipment } from './equipmentSeed.js'
import { normalizeRecipeInput, normalizeWeekPlanInput } from './inputNormalize.js'
import { generateDefaultGoals, normalizeGoalsAny } from './goals.js'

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

function normalizeSupplementCategory(v: any): SupplementCategory {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'supplement') return 'supplement'
  if (s === 'vitamin') return 'vitamin'
  if (s === 'medication') return 'medication'
  return 'other'
}

function normalizeWeightLog(v: any): WeightEntry[] {
  if (!Array.isArray(v)) return []
  const out: WeightEntry[] = []
  for (const it of v) {
    const dateISO = asStr(it?.dateISO)
    const weightLb = asNum(it?.weightLb)
    if (!dateISO || weightLb == null) continue
    out.push({ dateISO, weightLb })
  }
  out.sort((a, b) => a.dateISO.localeCompare(b.dateISO))
  return out
}

function normalizeSupplements(v: any): Supplement[] {
  if (!Array.isArray(v)) return []
  const out: Supplement[] = []
  for (const it of v) {
    const id = asStr(it?.id) ?? crypto.randomUUID()
    const name = asStr(it?.name)
    if (!name) continue

    const dose = asNum(it?.dose)
    const unit = asStr(it?.unit)
    const schedule = asStr(it?.schedule)
    const notes = asStr(it?.notes)

    out.push({
      id,
      name,
      category: normalizeSupplementCategory(it?.category),
      dose,
      unit,
      schedule,
      notes,
    })
  }
  return out
}

function targetsRecordFromUnknown(v: any): Record<string, NutrientTarget> {
  const out: Record<string, NutrientTarget> = {}

  if (Array.isArray(v)) {
    for (const t of v) {
      const nutrientId = asNum(t?.nutrientId)
      const daily = asNum(t?.daily)
      if (nutrientId == null || daily == null) continue
      out[String(nutrientId)] = {
        nutrientId,
        name: asStr(t?.name) ?? '',
        unitName: asStr(t?.unitName) ?? '',
        daily,
        weeklyOverride: asNum(t?.weeklyOverride) ?? undefined,
      }
    }
    return out
  }

  if (isObj(v)) {
    for (const [k, t] of Object.entries(v)) {
      const nutrientId = asNum(t?.nutrientId) ?? asNum(k)
      const daily = asNum(t?.daily)
      if (nutrientId == null || daily == null) continue
      out[String(nutrientId)] = {
        nutrientId,
        name: asStr(t?.name) ?? '',
        unitName: asStr(t?.unitName) ?? '',
        daily,
        weeklyOverride: asNum(t?.weeklyOverride) ?? undefined,
      }
    }
  }

  return out
}

function normalizePerson(v: any): PersonProfile | undefined {
  const id = asStr(v?.id)
  const name = asStr(v?.name)
  if (!id || !name) return undefined

  const pregnancy = isObj(v?.pregnancy)
    ? {
        enabled: Boolean(v.pregnancy.enabled),
        trimester:
          v.pregnancy.trimester === 1 || v.pregnancy.trimester === 2 || v.pregnancy.trimester === 3
            ? v.pregnancy.trimester
            : undefined,
        dueDateISO: asStr(v.pregnancy.dueDateISO),
        breastfeeding: v.pregnancy.breastfeeding == null ? undefined : Boolean(v.pregnancy.breastfeeding),
      }
    : undefined

  const prePregnancy = isObj(v?.prePregnancy)
    ? {
        enabled: Boolean(v.prePregnancy.enabled),
        startDateISO: asStr(v.prePregnancy.startDateISO),
        notes: asStr(v.prePregnancy.notes),
      }
    : undefined

  const goals: Goal[] = normalizeGoalsAny(v?.goals)

  return {
    id,
    name,

    sex: asStr(v?.sex),
    dateOfBirthISO: asStr(v?.dateOfBirthISO),
    heightIn: asNum(v?.heightIn),
    currentWeightLb: asNum(v?.currentWeightLb),
    targetWeightLb: asNum(v?.targetWeightLb),
    activityLevel: asStr(v?.activityLevel),

    dietPattern: asStr(v?.dietPattern),
    dietNotes: asStr(v?.dietNotes),
    allergies: Array.isArray(v?.allergies) ? v.allergies.map((x: any) => String(x)) : [],
    supplements: normalizeSupplements(v?.supplements),
    weightLog: normalizeWeightLog(v?.weightLog),
    prePregnancy,
    targetsGeneratedISO: asStr(v?.targetsGeneratedISO),

    pregnancy,
    notes: asStr(v?.notes),

    nutrientTargets: targetsRecordFromUnknown(v?.nutrientTargets),

    goals,
    goalsGeneratedISO: asStr(v?.goalsGeneratedISO),
  }
}

function normalizeGroceryLineStatus(v: any): GroceryLineStatus | undefined {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'need' || s === 'have' || s === 'bought' || s === 'skip') return s as GroceryLineStatus
  return undefined
}

function normalizeGroceryState(v: any): GroceryState {
  const out: GroceryState = { lineStatusByKey: {} }

  if (!isObj(v)) return out
  if (!isObj(v.lineStatusByKey)) return out

  const entries = Object.entries(v.lineStatusByKey)
  for (const [k, rawStatus] of entries) {
    const status = normalizeGroceryLineStatus(rawStatus)
    if (!status) continue
    out.lineStatusByKey[String(k)] = status
  }

  return out
}

export function migrateState(raw: any): { state: AppState; changed: boolean } {
  const base = emptyState()

  if (!isObj(raw)) {
    const seeded = defaultPeople(new Date())
    return {
      state: { ...base, people: seeded, selectedPersonId: seeded[0]?.id },
      changed: true,
    }
  }

  let changed = false

  // Recipes: normalize into robust model
  const recipesRaw = Array.isArray(raw.recipes) ? raw.recipes : []
  const recipes: Recipe[] = recipesRaw.map(normalizeRecipeInput)

  // Plan: normalize (always 7 days)
  const plan = normalizeWeekPlanInput(raw.plan)

  const s: AppState = {
    ...base,
    version: STATE_VERSION,
    apiKey: asStr(raw.apiKey) ?? base.apiKey,
    selectedPersonId: asStr(raw.selectedPersonId),
    people: [],
    recipes,
    plan,
    foodCache: isObj(raw.foodCache) ? (raw.foodCache as any) : base.foodCache,

    household: normalizeHousehold(raw.household),
    grocery: normalizeGroceryState(raw.grocery),
  }

  // --- Equipment seed/upgrade ---
  const rawHousehold = isObj(raw.household) ? raw.household : undefined
  const rawEquipment = isObj(rawHousehold) ? (rawHousehold as any).equipment : undefined
  const ver = isObj(rawEquipment) ? String((rawEquipment as any).schemaVersion ?? '') : ''

  if (!isObj(rawEquipment)) {
    // equipment missing -> seed
    s.household = { ...s.household, equipment: defaultEquipmentCatalog() }
    changed = true
  } else if (ver === '1.0') {
    // old schema -> upgrade
    s.household = { ...s.household, equipment: upgradeEquipment(rawEquipment as any) }
    changed = true
  } else if (ver !== '1.1') {
    // unknown schema -> fall back to seed
    s.household = { ...s.household, equipment: defaultEquipmentCatalog() }
    changed = true
  }

  if (!raw.household) changed = true
  if (!raw.grocery) changed = true
  if (!raw.plan) changed = true
  if (!raw.recipes) changed = true

  const peopleRaw = Array.isArray(raw.people) ? raw.people : []
  const peopleNorm = peopleRaw.map(normalizePerson).filter(Boolean) as PersonProfile[]
  s.people = peopleNorm

  if (s.people.length === 0) {
    const seeded = defaultPeople(new Date())
    s.people = seeded
    s.selectedPersonId = seeded[0]?.id
    changed = true
  }

  if (!s.selectedPersonId || !s.people.some(p => p.id === s.selectedPersonId)) {
    s.selectedPersonId = s.people[0]?.id
    changed = true
  }

  if (typeof raw.version !== 'number' || raw.version !== STATE_VERSION) changed = true

  const now = new Date()

  // Ensure baseline nutrientTargets exist (legacy behavior)
  s.people = s.people.map(p => {
    if (p.nutrientTargets && Object.keys(p.nutrientTargets).length > 0) return p
    try {
      const gen = generateBaselineTargets(p, { now, useGoalWeight: true })
      const rec: Record<string, NutrientTarget> = {}
      for (const t of gen.targets) rec[String(t.nutrientId)] = t
      changed = true
      return { ...p, nutrientTargets: rec, targetsGeneratedISO: now.toISOString() }
    } catch {
      return p
    }
  })

  // Ensure goals exist (new planner contract)
  s.people = s.people.map(p => {
    if (Array.isArray(p.goals) && p.goals.length > 0) return p
    try {
      const baselineTargets = Object.values(p.nutrientTargets ?? {})
      const gen = generateDefaultGoals(p, { now, baselineTargets, days: 7 })
      changed = true
      return { ...p, goals: gen.goals, goalsGeneratedISO: now.toISOString() }
    } catch {
      // If we can't generate (missing sex/height/dob, etc), keep empty but defined
      if (!Array.isArray(p.goals)) {
        changed = true
        return { ...p, goals: [] }
      }
      return p
    }
  })

  return { state: s, changed }
}
