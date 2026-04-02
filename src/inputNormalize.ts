import { randomUUID } from 'node:crypto'
import type {
  DayPlan,
  Ingredient,
  IngredientPrep,
  IngredientHeatLevel,
  Recipe,
  RecipeExperience,
  RecipeIngredientGroup,
  RecipeSource,
  RecipeStep,
  RecipeTag,
  RecipeTimeEstimate,
  RecipeYield,
  WeekPlan,
} from './types.js'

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

function asInt(v: any): number | undefined {
  const n = asNum(v)
  if (n == null) return undefined
  return Math.trunc(n)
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

function todayISO(): string {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function normalizeDateISO(v: any): string {
  const s = asStr(v)
  if (!s) return todayISO()
  // strict YYYY-MM-DD
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return todayISO()
  return s
}

function normalizeId(v: any): string {
  return asStr(v) ?? randomUUID()
}

function normalizeOptionalId(v: any): string | undefined {
  return asStr(v) ?? undefined
}

function uniq<T>(xs: T[]): T[] {
  return Array.from(new Set(xs))
}

function normalizeStringArray(v: any): string[] {
  if (!Array.isArray(v)) return []
  return uniq(v.map((x: any) => String(x).trim()).filter(Boolean))
}

function normalizeRecipeTag(v: any): RecipeTag | undefined {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'breakfast') return 'breakfast'
  if (s === 'lunch') return 'lunch'
  if (s === 'dinner') return 'dinner'
  if (s === 'snack') return 'snack'
  return undefined
}

function normalizeMealTags(v: any): RecipeTag[] {
  if (!Array.isArray(v)) return []
  const tags = v.map(normalizeRecipeTag).filter(Boolean) as RecipeTag[]
  return uniq(tags)
}

function normalizeHeatLevel(v: any): IngredientHeatLevel | undefined {
  const s = String(v ?? '').trim().toLowerCase()
  if (!s) return undefined
  if (s === 'none') return 'none'
  if (s === 'low') return 'low'
  if (s === 'medium') return 'medium'
  if (s === 'high') return 'high'
  if (s === 'unknown') return 'unknown'
  return undefined
}

function normalizeIngredientPrep(v: any): IngredientPrep | undefined {
  if (!isObj(v)) return undefined

  const method = asStr(v.method)
  const heatLevel = normalizeHeatLevel(v.heatLevel)
  const minutes = asInt(v.minutes)
  const yieldFactor = asNum(v.yieldFactor)
  const retentionProfileId = asStr(v.retentionProfileId)
  const notes = asStr(v.notes)

  const out: IngredientPrep = {}
  if (method) out.method = method
  if (heatLevel) out.heatLevel = heatLevel
  if (minutes != null && minutes >= 0) out.minutes = minutes
  if (yieldFactor != null && Number.isFinite(yieldFactor) && yieldFactor > 0) out.yieldFactor = yieldFactor
  if (retentionProfileId) out.retentionProfileId = retentionProfileId
  if (notes) out.notes = notes

  return Object.keys(out).length ? out : undefined
}

function normalizeIngredientInput(v: any): Ingredient | undefined {
  if (!isObj(v)) return undefined

  const fdcId = asNum(v.fdcId)
  const grams = asNum(v.grams)
  const description = asStr(v.description)

  if (fdcId == null || !Number.isFinite(fdcId) || fdcId <= 0) return undefined
  if (grams == null || !Number.isFinite(grams) || grams <= 0) return undefined

  const groupId = asStr(v.groupId)
  const canonicalId = asStr(v.canonicalId)

  const optional = asBool(v.optional)
  const notes = v.notes == null ? undefined : String(v.notes)

  const prep = normalizeIngredientPrep(v.prep)

  return {
    id: normalizeId(v.id),
    fdcId: Math.trunc(fdcId),
    description: description ?? `FDC ${Math.trunc(fdcId)}`,
    grams,

    groupId: groupId ?? undefined,
    canonicalId: canonicalId ?? undefined,

    optional: optional ?? undefined,
    notes: notes == null ? undefined : String(notes),
    prep,
  }
}

function normalizeIngredientGroups(v: any): RecipeIngredientGroup[] {
  if (!Array.isArray(v)) return []
  const out: RecipeIngredientGroup[] = []

  for (let i = 0; i < v.length; i++) {
    const it = v[i]
    if (!isObj(it)) continue
    const name = asStr(it.name)
    if (!name) continue
    const id = asStr(it.id) ?? randomUUID()
    const sortOrder = asInt(it.sortOrder) ?? i
    const notes = asStr(it.notes)

    out.push({
      id,
      name,
      sortOrder,
      notes: notes ?? undefined,
    })
  }

  out.sort((a, b) => a.sortOrder - b.sortOrder)
  return out
}

function normalizeRecipeStep(v: any, index: number): RecipeStep | undefined {
  if (!isObj(v)) return undefined
  const text = asStr(v.text)
  if (!text) return undefined

  const id = asStr(v.id) ?? randomUUID()
  const sortOrder = asInt(v.sortOrder) ?? index
  const minutes = asInt(v.minutes)
  const requiresCapabilities = normalizeStringArray(v.requiresCapabilities)
  const ingredientIds = normalizeStringArray(v.ingredientIds)
  const tags = normalizeStringArray(v.tags)
  const notes = asStr(v.notes)

  return {
    id,
    sortOrder,
    text,
    minutes: minutes == null ? undefined : minutes,
    requiresCapabilities,
    ingredientIds,
    tags,
    notes: notes ?? undefined,
  }
}

function normalizeSteps(v: any): RecipeStep[] {
  if (!Array.isArray(v)) return []
  const steps = v.map((x: any, i: number) => normalizeRecipeStep(x, i)).filter(Boolean) as RecipeStep[]
  steps.sort((a, b) => a.sortOrder - b.sortOrder)
  return steps
}

function normalizeRecipeTime(v: any): RecipeTimeEstimate | undefined {
  if (!isObj(v)) return undefined

  const prepMinutes = asInt(v.prepMinutes)
  const cookMinutes = asInt(v.cookMinutes)
  const totalMinutes = asInt(v.totalMinutes)
  const activeMinutes = asInt(v.activeMinutes)
  const passiveMinutes = asInt(v.passiveMinutes)
  const notes = asStr(v.notes)

  const out: RecipeTimeEstimate = {}
  if (prepMinutes != null && prepMinutes >= 0) out.prepMinutes = prepMinutes
  if (cookMinutes != null && cookMinutes >= 0) out.cookMinutes = cookMinutes
  if (totalMinutes != null && totalMinutes >= 0) out.totalMinutes = totalMinutes
  if (activeMinutes != null && activeMinutes >= 0) out.activeMinutes = activeMinutes
  if (passiveMinutes != null && passiveMinutes >= 0) out.passiveMinutes = passiveMinutes
  if (notes) out.notes = notes

  return Object.keys(out).length ? out : undefined
}

function normalizeRecipeSource(v: any): RecipeSource | undefined {
  if (!isObj(v)) return undefined

  const url = asStr(v.url)
  const title = asStr(v.title)
  const author = asStr(v.author)
  const siteName = asStr(v.siteName)
  const importedAtISO = asStr(v.importedAtISO)
  const notes = asStr(v.notes)

  const out: RecipeSource = {}
  if (url) out.url = url
  if (title) out.title = title
  if (author) out.author = author
  if (siteName) out.siteName = siteName
  if (importedAtISO) out.importedAtISO = importedAtISO
  if (notes) out.notes = notes

  return Object.keys(out).length ? out : undefined
}

function normalizeRecipeExperience(v: any): RecipeExperience | undefined {
  if (!isObj(v)) return undefined

  const cuisines = normalizeStringArray(v.cuisines)
  const flavors = normalizeStringArray(v.flavors)
  const textures = normalizeStringArray(v.textures)
  const temperature = asStr(v.temperature)
  const tags = normalizeStringArray(v.tags)
  const notes = asStr(v.notes)

  const out: RecipeExperience = {
    cuisines,
    flavors,
    textures,
    temperature: temperature ?? undefined,
    tags,
    notes: notes ?? undefined,
  }

  // If everything is empty, return undefined
  const hasAny =
    cuisines.length || flavors.length || textures.length || Boolean(temperature) || tags.length || Boolean(notes)
  return hasAny ? out : undefined
}

function normalizeRecipeYield(v: any): RecipeYield {
  if (!isObj(v)) {
    return { servings: 2, isEstimated: true, servingName: 'serving', totalQuantity: undefined, notes: undefined }
  }

  const servings = asNum(v.servings)
  const servingName = asStr(v.servingName)
  const isEstimated = asBool(v.isEstimated)
  const notes = asStr(v.notes)

  // totalQuantity is optional; we accept shape but don't deeply validate units here
  const totalQuantity = isObj(v.totalQuantity)
    ? {
        amount: asNum(v.totalQuantity.amount) ?? 0,
        unit: String(v.totalQuantity.unit ?? 'count'),
      }
    : undefined

  const safeServings = servings != null && Number.isFinite(servings) && servings > 0 ? servings : 2

  return {
    servings: safeServings,
    servingName: servingName ?? 'serving',
    totalQuantity: totalQuantity?.amount ? (totalQuantity as any) : undefined,
    isEstimated: isEstimated ?? true,
    notes: notes ?? undefined,
  }
}

export function normalizeRecipeInput(raw: any): Recipe {
  const obj = isObj(raw) ? raw : {}

  const id = normalizeId(obj.id)
  const name = asStr(obj.name) ?? 'Untitled recipe'
  const description = asStr(obj.description)

  const tags = normalizeMealTags(obj.tags)
  const labels = normalizeStringArray(obj.labels)
  const nutritionTags = normalizeStringArray(obj.nutritionTags)

  const active = obj.active === false ? false : true

  const createdISO = asStr(obj.createdISO)
  const updatedISO = asStr(obj.updatedISO)

  const variantOfId = asStr(obj.variantOfId)
  const variantLabel = asStr(obj.variantLabel)

  const requiredCapabilities = normalizeStringArray(obj.requiredCapabilities)

  const time = normalizeRecipeTime(obj.time)
  const yieldInfo = normalizeRecipeYield(obj.yield)

  const ingredientGroups = normalizeIngredientGroups(obj.ingredientGroups)

  const ingredientsRaw = Array.isArray(obj.ingredients) ? obj.ingredients : []
  const ingredients = ingredientsRaw.map(normalizeIngredientInput).filter(Boolean) as Ingredient[]

  const steps = normalizeSteps(obj.steps)

  const experience = normalizeRecipeExperience(obj.experience)
  const source = normalizeRecipeSource(obj.source)

  return {
    id,
    name,
    description: description ?? undefined,

    tags,
    labels,

    active,
    createdISO: createdISO ?? undefined,
    updatedISO: updatedISO ?? undefined,

    variantOfId: variantOfId ?? undefined,
    variantLabel: variantLabel ?? undefined,

    requiredCapabilities,
    time,
    yield: yieldInfo,

    ingredientGroups,
    ingredients,
    steps,

    experience,
    nutritionTags,

    notes: obj.notes == null ? undefined : String(obj.notes),
    source,
  }
}

function normalizeDayPlanInput(v: any): DayPlan {
  const obj = isObj(v) ? v : {}

  const breakfastRecipeId = normalizeOptionalId(obj.breakfastRecipeId)
  const lunchRecipeId = normalizeOptionalId(obj.lunchRecipeId)
  const dinnerRecipeId = normalizeOptionalId(obj.dinnerRecipeId)

  const snacksRaw = Array.isArray(obj.snackRecipeIds) ? obj.snackRecipeIds : []
  const snackRecipeIds = uniq(snacksRaw.map((x: any) => String(x).trim()).filter(Boolean))

  return {
    breakfastRecipeId,
    lunchRecipeId,
    dinnerRecipeId,
    snackRecipeIds,
  }
}

export function normalizeWeekPlanInput(raw: any): WeekPlan {
  const obj = isObj(raw) ? raw : {}

  const id = normalizeId(obj.id)
  const name = asStr(obj.name) ?? 'This Week'
  const startDateISO = normalizeDateISO(obj.startDateISO)

  const daysRaw = Array.isArray(obj.days) ? obj.days : []
  const daysNorm = daysRaw.map(normalizeDayPlanInput)

  // Hard rule: always 7 days.
  const blank: DayPlan = { snackRecipeIds: [] }
  const days = Array.from({ length: 7 }, (_, i) => daysNorm[i] ?? { ...blank })

  return { id, name, startDateISO, days }
}
