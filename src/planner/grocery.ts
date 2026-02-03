import type { AppState, GroceryLineStatus, Household, PantryItem, Quantity, SourcingRule, Vendor, VendorProduct } from '../types.js'

type IngredientNeed = {
  fdcId: number
  name: string
  totalGrams: number
  usedBy: Set<string>
}

export type GroceryLine = {
  key: string
  status: GroceryLineStatus

  name: string
  fdcId?: number

  totalGrams?: number
  haveGrams?: number
  needGrams?: number

  vendorId?: string
  vendorName?: string
  vendorProductId?: string
  vendorProductName?: string

  packagesToBuy?: number
  gramsPerPackage?: number

  usedBy: string[]
  notes?: string
}

export type GroceryVendorSection = {
  vendorId?: string
  vendorName: string
  lines: GroceryLine[]
}

export type GroceryList = {
  planId: string
  generatedISO: string
  vendors: GroceryVendorSection[]
  warnings: string[]
}

function quantityToGrams(q?: Quantity): number | undefined {
  if (!q) return undefined
  const amount = Number(q.amount)
  if (!Number.isFinite(amount)) return undefined

  switch (q.unit) {
    case 'g':
      return amount
    case 'kg':
      return amount * 1000
    case 'lb':
      return amount * 453.59237
    case 'oz':
      return amount * 28.349523125
    default:
      return undefined
  }
}

function pantryItemToGrams(item: PantryItem): number | undefined {
  if (typeof item.grams === 'number' && Number.isFinite(item.grams)) return item.grams
  return quantityToGrams(item.quantity)
}

function vendorPriority(h: Household): string[] {
  const pref = h.shoppingPreferences?.vendorPriority ?? []
  if (pref.length) return pref
  return (h.vendors ?? []).map(v => v.id)
}

function findVendor(h: Household, vendorId: string): Vendor | undefined {
  return (h.vendors ?? []).find(v => v.id === vendorId)
}

function findProduct(h: Household, productId: string): VendorProduct | undefined {
  return (h.vendorProducts ?? []).find(p => p.id === productId)
}

function findRule(h: Household, fdcId: number): SourcingRule | undefined {
  return (h.sourcingRules ?? []).find(r => r.fdcId === fdcId)
}

export function groceryLineKey(args: { fdcId: number; vendorProductId?: string }): string {
  return args.vendorProductId ? `vp:${args.vendorProductId}:fdc:${args.fdcId}` : `fdc:${args.fdcId}`
}

function chooseBestProduct(h: Household, fdcId: number): {
  vendor?: Vendor
  product?: VendorProduct
  gramsPerPackage?: number
  notes?: string
} {
  const rule = findRule(h, fdcId)
  if (!rule || !Array.isArray(rule.options) || rule.options.length === 0) return {}

  const priority = vendorPriority(h)

  const scored = rule.options
    .map(opt => {
      const product = findProduct(h, opt.vendorProductId)
      if (!product) return undefined
      const vendorId = product.vendorId
      const vendor = findVendor(h, vendorId)

      const vendorRank = priority.indexOf(vendorId)
      const vendorScore = vendorRank === -1 ? 9999 : vendorRank
      const optionScore = opt.priority ?? 9999

      const gramsPerPackage =
        opt.gramsPerPackage ??
        product.gramsPerPackage ??
        quantityToGrams(product.packageSize)

      return {
        vendor,
        product,
        vendorScore,
        optionScore,
        gramsPerPackage: typeof gramsPerPackage === 'number' && Number.isFinite(gramsPerPackage) ? gramsPerPackage : undefined,
      }
    })
    .filter(Boolean) as Array<{
      vendor?: Vendor
      product: VendorProduct
      vendorScore: number
      optionScore: number
      gramsPerPackage?: number
    }>

  if (!scored.length) return {}

  scored.sort((a, b) => {
    if (a.vendorScore !== b.vendorScore) return a.vendorScore - b.vendorScore
    if (a.optionScore !== b.optionScore) return a.optionScore - b.optionScore
    return a.product.name.localeCompare(b.product.name)
  })

  const chosen = scored[0]!
  return {
    vendor: chosen.vendor,
    product: chosen.product,
    gramsPerPackage: chosen.gramsPerPackage,
  }
}

export function buildGroceryList(state: AppState): GroceryList {
  const nowISO = new Date().toISOString()
  const plan = state.plan
  const recipes = state.recipes ?? []
  const recipeById = new Map(recipes.map(r => [r.id, r]))
  const h = state.household
  const warnings: string[] = []

  // 1) Expand plan -> ingredient needs
  const needByFdc = new Map<number, IngredientNeed>()

  function addRecipe(recipeId?: string) {
    if (!recipeId) return
    const r = recipeById.get(recipeId)
    if (!r) {
      warnings.push(`Plan references missing recipe id "${recipeId}".`)
      return
    }

    for (const ing of r.ingredients ?? []) {
      const fdcId = Number(ing.fdcId)
      const grams = Number(ing.grams)
      if (!Number.isFinite(fdcId) || !Number.isFinite(grams) || grams <= 0) continue

      const existing = needByFdc.get(fdcId)
      const name = String(ing.description ?? `FDC ${fdcId}`)
      if (!existing) {
        needByFdc.set(fdcId, {
          fdcId,
          name,
          totalGrams: grams,
          usedBy: new Set([r.name]),
        })
      } else {
        existing.totalGrams += grams
        existing.usedBy.add(r.name)
        // keep first name; it’s “good enough” for now
      }
    }
  }

  for (const day of plan.days ?? []) {
    addRecipe(day.breakfastRecipeId)
    addRecipe(day.lunchRecipeId)
    addRecipe(day.dinnerRecipeId)
    for (const rid of day.snackRecipeIds ?? []) addRecipe(rid)
  }

  // 2) Pantry subtraction (fdcId match only for now)
  const pantryByFdc = new Map<number, number>()
  for (const item of h.pantry ?? []) {
    if (item.fdcId == null) continue
    const grams = pantryItemToGrams(item)
    if (grams == null || grams <= 0) continue
    pantryByFdc.set(item.fdcId, (pantryByFdc.get(item.fdcId) ?? 0) + grams)
  }

  // 3) Build grocery lines
  const statusByKey = state.grocery?.lineStatusByKey ?? {}

  const lines: GroceryLine[] = []
  for (const n of needByFdc.values()) {
    const total = n.totalGrams
    const have = Math.min(total, pantryByFdc.get(n.fdcId) ?? 0)
    const need = Math.max(0, total - have)

    const sourcing = chooseBestProduct(h, n.fdcId)

    const vendorId = sourcing.product?.vendorId
    const vendor = vendorId ? findVendor(h, vendorId) : undefined

    const gramsPerPackage = sourcing.gramsPerPackage
    const packagesToBuy =
      need <= 0
        ? 0
        : gramsPerPackage != null && gramsPerPackage > 0
          ? Math.ceil(need / gramsPerPackage)
          : undefined

    const key = groceryLineKey({ fdcId: n.fdcId, vendorProductId: sourcing.product?.id })

    const defaultStatus: GroceryLineStatus = need <= 0 ? 'have' : 'need'
    const persisted = statusByKey[key]
    const status: GroceryLineStatus = persisted ?? defaultStatus

    if (!sourcing.product && need > 0) {
      warnings.push(`No sourcing rule/product for "${n.name}" (fdcId ${n.fdcId}).`)
    } else if (sourcing.product && need > 0 && packagesToBuy == null) {
      warnings.push(
        `Missing gramsPerPackage for "${sourcing.product.name}" (fdcId ${n.fdcId}). Add gramsPerPackage on product or sourcing option.`,
      )
    }

    lines.push({
      key,
      status,
      name: n.name,
      fdcId: n.fdcId,
      totalGrams: round1(total),
      haveGrams: round1(have),
      needGrams: round1(need),
      vendorId: vendor?.id,
      vendorName: vendor?.name,
      vendorProductId: sourcing.product?.id,
      vendorProductName: sourcing.product?.name,
      packagesToBuy,
      gramsPerPackage: gramsPerPackage == null ? undefined : round1(gramsPerPackage),
      usedBy: Array.from(n.usedBy.values()).sort(),
      notes: undefined,
    })
  }

  // 4) Group by vendor
  const priority = vendorPriority(h)
  const byVendor = new Map<string, GroceryLine[]>()
  const UNASSIGNED = '__unassigned__'

  for (const line of lines) {
    const vid = line.vendorId ?? UNASSIGNED
    const arr = byVendor.get(vid) ?? []
    arr.push(line)
    byVendor.set(vid, arr)
  }

  const sections: GroceryVendorSection[] = []
  const vendorIds = Array.from(byVendor.keys())

  vendorIds.sort((a, b) => {
    if (a === UNASSIGNED && b === UNASSIGNED) return 0
    if (a === UNASSIGNED) return 1
    if (b === UNASSIGNED) return -1

    const ai = priority.indexOf(a)
    const bi = priority.indexOf(b)
    const ar = ai === -1 ? 9999 : ai
    const br = bi === -1 ? 9999 : bi
    if (ar !== br) return ar - br
    return a.localeCompare(b)
  })

  for (const vid of vendorIds) {
    const group = byVendor.get(vid) ?? []
    group.sort((a, b) => a.name.localeCompare(b.name))

    if (vid === UNASSIGNED) {
      sections.push({
        vendorId: undefined,
        vendorName: 'Unassigned',
        lines: group,
      })
    } else {
      const vendor = findVendor(h, vid)
      sections.push({
        vendorId: vid,
        vendorName: vendor?.name ?? vid,
        lines: group,
      })
    }
  }

  return {
    planId: plan.id,
    generatedISO: nowISO,
    vendors: sections,
    warnings: uniq(warnings),
  }
}

function uniq(xs: string[]): string[] {
  return Array.from(new Set(xs))
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}
