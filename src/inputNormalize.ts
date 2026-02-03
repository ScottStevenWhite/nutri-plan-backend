import { randomUUID } from 'node:crypto'
import type { DayPlan, Ingredient, Recipe, RecipeTag, WeekPlan } from './types.js'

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

function normalizeRecipeTag(v: any): RecipeTag | undefined {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'breakfast') return 'breakfast'
  if (s === 'lunch') return 'lunch'
  if (s === 'dinner') return 'dinner'
  if (s === 'snack') return 'snack'
  return undefined
}

function uniq<T>(xs: T[]): T[] {
  return Array.from(new Set(xs))
}

function normalizeTags(v: any): RecipeTag[] {
  if (!Array.isArray(v)) return []
  const tags = v.map(normalizeRecipeTag).filter(Boolean) as RecipeTag[]
  return uniq(tags)
}

function normalizeIngredientInput(v: any): Ingredient | undefined {
  if (!isObj(v)) return undefined

  const fdcId = asNum(v.fdcId)
  const grams = asNum(v.grams)
  const description = asStr(v.description)

  if (fdcId == null || !Number.isFinite(fdcId) || fdcId <= 0) return undefined
  if (grams == null || !Number.isFinite(grams) || grams <= 0) return undefined

  return {
    id: normalizeId(v.id),
    fdcId: Math.trunc(fdcId),
    description: description ?? `FDC ${Math.trunc(fdcId)}`,
    grams,
  }
}

export function normalizeRecipeInput(raw: any): Recipe {
  const obj = isObj(raw) ? raw : {}

  const id = normalizeId(obj.id)
  const name = asStr(obj.name) ?? 'Untitled recipe'
  const tags = normalizeTags(obj.tags)

  const ingredientsRaw = Array.isArray(obj.ingredients) ? obj.ingredients : []
  const ingredients = ingredientsRaw.map(normalizeIngredientInput).filter(Boolean) as Ingredient[]

  return {
    id,
    name,
    tags,
    ingredients,
    notes: obj.notes == null ? undefined : String(obj.notes),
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
