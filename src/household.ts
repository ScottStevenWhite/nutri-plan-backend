import type {
    Household,
    PantryItem,
    Quantity,
    ShoppingPreferences,
    SourcingRule,
    SourcingRuleOption,
    Unit,
    Vendor,
    VendorAvailability,
    VendorProduct,
    VendorType,
} from './types.js'
import { defaultEquipmentCatalog } from './equipmentSeed.js'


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

function asIntArray(v: any): number[] | undefined {
    if (!Array.isArray(v)) return undefined
    const out = v.map(x => Number(x)).filter(x => Number.isFinite(x)) as number[]
    return out.length ? out : undefined
}

export const VENDOR_IDS = {
    AZURE: 'azure-standard',
    FARMERS_MARKET: 'carmel-farmers-market',
    KROGER: 'kroger',
    NIEMANN: 'niemann-harvest-market',
    FRESH_MARKET: 'the-fresh-market',
} as const

export function normalizeVendorType(v: any): VendorType {
    const s = String(v ?? '').trim().toLowerCase()
    if (s === 'delivery') return 'delivery'
    if (s === 'market') return 'market'
    if (s === 'grocery') return 'grocery'
    return 'other'
}

export function normalizeUnit(v: any): Unit {
    const s = String(v ?? '').trim().toLowerCase()

    // mass
    if (s === 'g' || s === 'gram' || s === 'grams') return 'g'
    if (s === 'kg' || s === 'kilogram' || s === 'kilograms') return 'kg'
    if (s === 'lb' || s === 'lbs' || s === 'pound' || s === 'pounds') return 'lb'
    if (s === 'oz' || s === 'ounce' || s === 'ounces') return 'oz'

    // volume (not convertible to grams without density, but still useful as metadata)
    if (s === 'ml' || s === 'milliliter' || s === 'milliliters') return 'ml'
    if (s === 'l' || s === 'liter' || s === 'liters') return 'l'

    // count / unknown
    if (s === 'count' || s === 'each' || s === 'ea' || s === 'ct') return 'count'

    return 'count'
}

export function normalizeQuantity(v: any): Quantity | undefined {
    if (!isObj(v)) return undefined
    const amount = asNum(v.amount)
    if (amount == null) return undefined
    const unit = normalizeUnit(v.unit)
    return { amount, unit }
}

export function normalizeVendorAvailability(v: any): VendorAvailability | undefined {
    if (!isObj(v)) return undefined
    const daysOfWeek = asIntArray(v.daysOfWeek)
    const seasonMonths = asIntArray(v.seasonMonths)
    const orderCutoffDayOfWeek = asNum(v.orderCutoffDayOfWeek)
    const notes = asStr(v.notes)

    const out: VendorAvailability = {}
    if (daysOfWeek?.length) out.daysOfWeek = daysOfWeek
    if (seasonMonths?.length) out.seasonMonths = seasonMonths
    if (orderCutoffDayOfWeek != null && Number.isFinite(orderCutoffDayOfWeek)) out.orderCutoffDayOfWeek = Math.trunc(orderCutoffDayOfWeek)
    if (notes) out.notes = notes

    return Object.keys(out).length ? out : undefined
}

export function defaultVendors(): Vendor[] {
    return [
        {
            id: VENDOR_IDS.AZURE,
            name: 'Azure Standard',
            type: 'delivery',
            notes: 'Bulk/staples. Best for dry goods and repeat items.',
            availability: { notes: 'Add cutoff/delivery cadence later.' },
        },
        {
            id: VENDOR_IDS.FARMERS_MARKET,
            name: "Carmel, IN Farmer's Market",
            type: 'market',
            notes: 'Seasonal produce, local items.',
            availability: { notes: 'Add day-of-week + seasonality later.' },
        },
        {
            id: VENDOR_IDS.KROGER,
            name: 'Kroger',
            type: 'grocery',
            notes: 'Default grocery fallback.',
        },
        {
            id: VENDOR_IDS.NIEMANN,
            name: 'Niemann Harvest Market',
            type: 'grocery',
            notes: 'Local grocery option.',
        },
        {
            id: VENDOR_IDS.FRESH_MARKET,
            name: 'The Fresh Market',
            type: 'grocery',
            notes: 'Higher-end grocery option.',
        },
    ]
}

export function defaultShoppingPreferences(): ShoppingPreferences {
    return {
        vendorPriority: [
            VENDOR_IDS.AZURE,
            VENDOR_IDS.FARMERS_MARKET,
            VENDOR_IDS.KROGER,
            VENDOR_IDS.NIEMANN,
            VENDOR_IDS.FRESH_MARKET,
        ],
        preferredPrepDay: 'Sunday',
        maxStoreRunsPerWeek: 2,
        notes: 'Default priority order; adjust as you learn what works.',
    }
}

export function defaultHousehold(): Household {
    return {
        equipment: defaultEquipmentCatalog(),
        vendors: defaultVendors(),
        vendorProducts: [],
        sourcingRules: [],
        pantry: [],
        shoppingPreferences: defaultShoppingPreferences(),
    }
}

export function normalizeShoppingPreferences(v: any, vendors: Vendor[]): ShoppingPreferences {
    const base = defaultShoppingPreferences()

    if (!isObj(v)) return base

    const vendorIds = new Set(vendors.map(x => x.id))
    const rawPriority = Array.isArray(v.vendorPriority) ? v.vendorPriority.map((x: any) => String(x)) : []
    const filtered = rawPriority.filter(id => vendorIds.has(id))

    const preferredPrepDay = asStr(v.preferredPrepDay) ?? base.preferredPrepDay
    const maxStoreRunsPerWeek = asNum(v.maxStoreRunsPerWeek)
    const notes = asStr(v.notes) ?? base.notes

    // If user cleared it or it's empty/invalid, fall back to default order.
    const vendorPriority = filtered.length ? filtered : base.vendorPriority

    return {
        vendorPriority,
        preferredPrepDay,
        maxStoreRunsPerWeek: maxStoreRunsPerWeek == null ? base.maxStoreRunsPerWeek : Math.trunc(maxStoreRunsPerWeek),
        notes,
    }
}

function normalizeVendor(v: any): Vendor | undefined {
    if (!isObj(v)) return undefined
    const id = asStr(v.id)
    const name = asStr(v.name)
    if (!id || !name) return undefined

    return {
        id,
        name,
        type: normalizeVendorType(v.type),
        notes: asStr(v.notes) ?? undefined,
        availability: normalizeVendorAvailability(v.availability),
    }
}

function normalizeVendorProduct(v: any, vendorIds: Set<string>): VendorProduct | undefined {
    if (!isObj(v)) return undefined
    const id = asStr(v.id)
    const vendorId = asStr(v.vendorId)
    const name = asStr(v.name)
    if (!id || !vendorId || !name) return undefined
    if (!vendorIds.has(vendorId)) return undefined

    const packageSize = normalizeQuantity(v.packageSize)
    const gramsPerPackage = asNum(v.gramsPerPackage)
    const tags = Array.isArray(v.tags) ? v.tags.map((x: any) => String(x)) : []

    return {
        id,
        vendorId,
        name,
        packageSize,
        gramsPerPackage: gramsPerPackage == null ? undefined : gramsPerPackage,
        tags,
        notes: asStr(v.notes) ?? undefined,
    }
}

function normalizeSourcingRuleOption(v: any): SourcingRuleOption | undefined {
    if (!isObj(v)) return undefined
    const vendorProductId = asStr(v.vendorProductId)
    if (!vendorProductId) return undefined

    const priority = asNum(v.priority)
    const gramsPerPackage = asNum(v.gramsPerPackage)

    return {
        vendorProductId,
        priority: priority == null ? undefined : Math.trunc(priority),
        gramsPerPackage: gramsPerPackage == null ? undefined : gramsPerPackage,
    }
}

function normalizeSourcingRule(v: any): SourcingRule | undefined {
    if (!isObj(v)) return undefined
    const id = asStr(v.id)
    const fdcId = asNum(v.fdcId)
    if (!id || fdcId == null) return undefined

    const options = Array.isArray(v.options) ? v.options.map(normalizeSourcingRuleOption).filter(Boolean) : []
    return {
        id,
        fdcId: Math.trunc(fdcId),
        options: options as SourcingRuleOption[],
        notes: asStr(v.notes) ?? undefined,
    }
}

function normalizePantryItem(v: any): PantryItem | undefined {
    if (!isObj(v)) return undefined
    const id = asStr(v.id)
    const name = asStr(v.name)
    if (!id || !name) return undefined

    const fdcId = asNum(v.fdcId)
    const vendorProductId = asStr(v.vendorProductId)
    const grams = asNum(v.grams)
    const quantity = normalizeQuantity(v.quantity)

    return {
        id,
        name,
        fdcId: fdcId == null ? undefined : Math.trunc(fdcId),
        vendorProductId: vendorProductId ?? undefined,
        grams: grams == null ? undefined : grams,
        quantity,
        notes: asStr(v.notes) ?? undefined,
    }
}

/**
 * Normalize household from persisted JSON and ensure default vendors/prefs exist.
 * This is intentionally conservative: it fills missing pieces but doesn't invent catalog data.
 */
export function normalizeHousehold(raw: any): Household {
    const base = defaultHousehold()

    if (!isObj(raw)) return base

    // Vendors: overlay onto defaults by id
    const rawVendors = Array.isArray(raw.vendors) ? raw.vendors.map(normalizeVendor).filter(Boolean) : []
    const byId = new Map<string, Vendor>()
    for (const v of base.vendors) byId.set(v.id, v)
    for (const v of rawVendors as Vendor[]) {
        const prior = byId.get(v.id)
        byId.set(v.id, prior ? { ...prior, ...v } : v)
    }

    // Keep default order + any extras at end
    const defaultsOrder = base.vendors.map(v => v.id)
    const normalizedVendors = [
        ...defaultsOrder.map(id => byId.get(id)!).filter(Boolean),
        ...Array.from(byId.values()).filter(v => !defaultsOrder.includes(v.id)),
    ]

    const vendorIds = new Set(normalizedVendors.map(v => v.id))

    // Vendor products
    const rawProducts = Array.isArray(raw.vendorProducts) ? raw.vendorProducts : []
    const vendorProducts = rawProducts
        .map((p: any) => normalizeVendorProduct(p, vendorIds))
        .filter(Boolean) as VendorProduct[]

    const productIds = new Set(vendorProducts.map(p => p.id))

    // Sourcing rules (drop options pointing to missing products)
    const rawRules = Array.isArray(raw.sourcingRules) ? raw.sourcingRules : []

    const sourcingRules = rawRules
        .map(normalizeSourcingRule)
        .filter((r): r is SourcingRule => Boolean(r))
        .map(r => ({
            ...r,
            options: (r.options ?? []).filter(o => productIds.has(o.vendorProductId)),
        }))
        .filter((r): r is SourcingRule => (r.options ?? []).length > 0)

    // Pantry
    const rawPantry = Array.isArray(raw.pantry) ? raw.pantry : []
    const pantry = rawPantry.map(normalizePantryItem).filter(Boolean) as PantryItem[]

    const shoppingPreferences = normalizeShoppingPreferences(raw.shoppingPreferences, normalizedVendors)

    const equipment = isObj(raw?.equipment) ? (raw.equipment as any) : defaultEquipmentCatalog()

    return {
        equipment,
        vendors: normalizedVendors,
        vendorProducts,
        sourcingRules,
        pantry,
        shoppingPreferences,
    }
}
