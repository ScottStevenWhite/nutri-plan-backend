import { PrismaClient } from '@prisma/client'
import type { AppState, FoodDetailsLite, KitchenEquipmentCatalog } from './types.js'
import { defaultState } from './defaults.js'
import { migrateState } from './migrate.js'
import { defaultEquipmentCatalog, upgradeEquipment } from './equipmentSeed.js'

const STATE_ID = 1
const EQUIPMENT_ID = 1

type AnyObj = Record<string, any>

function isObj(v: any): v is AnyObj {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function safeJsonParse<T>(raw: string): T | undefined {
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

/**
 * Strip large/derived fields before persisting AppState.
 * - foodCache is persisted in FoodCache table
 * - household.equipment is persisted in EquipmentCatalog table
 */
function persistableState(state: AppState): AnyObj {
  const { foodCache: _foodCache, household, ...rest } = state as any
  const { equipment: _equipment, ...householdRest } = (household ?? {}) as any

  return {
    ...rest,
    // keep the shape stable but do not store data here anymore
    foodCache: {},
    household: householdRest,
  }
}

function normalizeEquipmentCatalogAny(raw: any): KitchenEquipmentCatalog {
  if (!isObj(raw)) return defaultEquipmentCatalog()

  const ver = String(raw.schemaVersion ?? '')
  if (ver === '1.0') return upgradeEquipment(raw as any)
  if (ver !== '1.1') return defaultEquipmentCatalog()

  // v1.1: ensure care fields are compatible (dishwasherFriendly -> dishwasherSafe)
  const items = Array.isArray(raw.items) ? raw.items : []
  const normalizedItems = items.map((it: any) => {
    if (!isObj(it)) return it

    const care = isObj(it.care) ? it.care : undefined
    if (!care) return it

    const dishwasherSafeRaw = (care as any).dishwasherSafe ?? (care as any).dishwasherFriendly
    const dishwasherSafe = String(dishwasherSafeRaw ?? 'unknown')

    const cleaningNeeds = Array.isArray(care.cleaningNeeds) ? care.cleaningNeeds.map((x: any) => String(x)) : []
    const cleaningNotes = care.cleaningNotes == null ? undefined : String(care.cleaningNotes)

    return {
      ...it,
      care: {
        dishwasherSafe,
        cleaningNeeds,
        cleaningNotes,
      },
    }
  })

  return {
    schemaVersion: '1.1',
    generatedAtLocalDate: String(raw.generatedAtLocalDate ?? ''),
    defaults: raw.defaults ?? { unitSystem: 'us', tempUnit: 'F' },
    items: normalizedItems,
  } as KitchenEquipmentCatalog
}

export class StateStore {
  constructor(private prisma: PrismaClient) {}

  // -----------------------
  // EquipmentCatalog table
  // -----------------------

  private async ensureEquipmentCatalog(seed?: KitchenEquipmentCatalog): Promise<KitchenEquipmentCatalog> {
    const existing = await this.prisma.equipmentCatalog.findUnique({ where: { id: EQUIPMENT_ID } })
    if (existing?.json) {
      const parsed = safeJsonParse<any>(existing.json)
      const normalized = normalizeEquipmentCatalogAny(parsed)
      const json = JSON.stringify(normalized)
      if (existing.json !== json) {
        await this.prisma.equipmentCatalog.update({ where: { id: EQUIPMENT_ID }, data: { json } })
      }
      return normalized
    }

    const catalog = seed ?? defaultEquipmentCatalog()
    await this.prisma.equipmentCatalog.upsert({
      where: { id: EQUIPMENT_ID },
      create: { id: EQUIPMENT_ID, json: JSON.stringify(catalog) },
      update: { json: JSON.stringify(catalog) },
    })
    return catalog
  }

  private async setEquipmentCatalog(next: KitchenEquipmentCatalog): Promise<void> {
    const json = JSON.stringify(next)
    const existing = await this.prisma.equipmentCatalog.findUnique({ where: { id: EQUIPMENT_ID } })
    if (existing && existing.json === json) return

    await this.prisma.equipmentCatalog.upsert({
      where: { id: EQUIPMENT_ID },
      create: { id: EQUIPMENT_ID, json },
      update: { json },
    })
  }

  // -----------------------
  // FoodCache table
  // -----------------------

  async upsertFoodCache(food: FoodDetailsLite): Promise<void> {
    const fdcId = Math.trunc(Number(food.fdcId))
    if (!Number.isFinite(fdcId)) throw new Error('Invalid FoodDetailsLite.fdcId')

    const json = JSON.stringify(food)

    await this.prisma.foodCache.upsert({
      where: { fdcId },
      create: { fdcId, json },
      update: { json },
    })
  }

  async getFoodCacheMap(): Promise<Record<string, FoodDetailsLite>> {
    const rows = await this.prisma.foodCache.findMany()
    const out: Record<string, FoodDetailsLite> = {}

    for (const r of rows) {
      const parsed = safeJsonParse<any>(r.json)
      if (!isObj(parsed)) continue
      const id = Math.trunc(Number(parsed.fdcId ?? r.fdcId))
      if (!Number.isFinite(id)) continue
      out[String(id)] = parsed as FoodDetailsLite
    }

    return out
  }

  async clearFoodCache(): Promise<void> {
    await this.prisma.foodCache.deleteMany({})
  }

  // -----------------------
  // Legacy migration helpers
  // -----------------------

  private async importLegacyFoodCacheIfPresent(parsedState: AnyObj): Promise<void> {
    if (!isObj(parsedState.foodCache)) return
    const entries = Object.values(parsedState.foodCache)
    if (!entries.length) return

    // import then clear
    const tx: any[] = []

    for (const v of entries) {
      if (!isObj(v)) continue
      const fdcId = Math.trunc(Number(v.fdcId))
      if (!Number.isFinite(fdcId)) continue
      tx.push(
        this.prisma.foodCache.upsert({
          where: { fdcId },
          create: { fdcId, json: JSON.stringify(v) },
          update: { json: JSON.stringify(v) },
        }),
      )
    }

    if (tx.length) await this.prisma.$transaction(tx)
    parsedState.foodCache = {}
  }

  private async importLegacyEquipmentIfPresent(parsedState: AnyObj): Promise<void> {
    const eq = isObj(parsedState.household) && isObj((parsedState.household as any).equipment)
      ? (parsedState.household as any).equipment
      : undefined

    // If equipment was embedded in AppState previously, seed EquipmentCatalog from it (only if table is empty).
    if (eq) {
      const existing = await this.prisma.equipmentCatalog.findUnique({ where: { id: EQUIPMENT_ID } })
      if (!existing?.json) {
        const normalized = normalizeEquipmentCatalogAny(eq)
        await this.prisma.equipmentCatalog.upsert({
          where: { id: EQUIPMENT_ID },
          create: { id: EQUIPMENT_ID, json: JSON.stringify(normalized) },
          update: { json: JSON.stringify(normalized) },
        })
      }

      // remove from state json going forward
      delete (parsedState.household as any).equipment
    }
  }

  // -----------------------
  // AppState (JSON row)
  // -----------------------

  async getState(opts?: { includeFoodCache?: boolean }): Promise<AppState> {
    const includeFoodCache = Boolean(opts?.includeFoodCache)

    const row = await this.prisma.appState.findUnique({ where: { id: STATE_ID } })

    // First run: seed defaults + equipment table
    if (!row) {
      const state = defaultState()
      const equipment = await this.ensureEquipmentCatalog(state.household.equipment)

      // attach equipment (returned in-memory)
      state.household = { ...state.household, equipment }

      // persist stripped state
      await this.prisma.appState.create({
        data: { id: STATE_ID, json: JSON.stringify(persistableState(state)) },
      })

      state.foodCache = includeFoodCache ? await this.getFoodCacheMap() : {}
      return state
    }

    const parsed = safeJsonParse<any>(row.json)
    if (!isObj(parsed)) {
      const state = defaultState()
      const equipment = await this.ensureEquipmentCatalog(state.household.equipment)
      state.household = { ...state.household, equipment }

      await this.prisma.appState.update({
        where: { id: STATE_ID },
        data: { json: JSON.stringify(persistableState(state)) },
      })

      state.foodCache = includeFoodCache ? await this.getFoodCacheMap() : {}
      return state
    }

    // one-time migrations from legacy embedded blobs
    await this.importLegacyFoodCacheIfPresent(parsed)
    await this.importLegacyEquipmentIfPresent(parsed)

    // Ensure legacy blobs don’t re-inflate state again
    if (isObj(parsed.household) && 'equipment' in parsed.household) delete (parsed.household as any).equipment

    // Run normal AppState migration
    const { state } = migrateState(parsed)

    // Attach equipment from table
    const equipment = await this.ensureEquipmentCatalog(state.household?.equipment)
    state.household = { ...(state.household as any), equipment }

    // Attach food cache only when requested
    state.foodCache = includeFoodCache ? await this.getFoodCacheMap() : {}

    // Persist migrated/stripped state if it differs
    const nextJson = JSON.stringify(persistableState(state))
    if (nextJson !== row.json) {
      await this.prisma.appState.update({
        where: { id: STATE_ID },
        data: { json: nextJson },
      })
    }

    return state
  }

  async setState(next: AppState): Promise<AppState> {
    // Persist equipment separately
    if (next.household?.equipment) await this.setEquipmentCatalog(next.household.equipment)

    const json = JSON.stringify(persistableState(next))

    const existing = await this.prisma.appState.findUnique({ where: { id: STATE_ID } })
    if (existing && existing.json === json) return next

    await this.prisma.appState.upsert({
      where: { id: STATE_ID },
      create: { id: STATE_ID, json },
      update: { json },
    })

    return next
  }

  async reset(): Promise<AppState> {
    // Clear caches
    await this.clearFoodCache()

    // Reset equipment to seed
    const seededEquipment = defaultEquipmentCatalog()
    await this.setEquipmentCatalog(seededEquipment)

    // Reset state json
    const state = defaultState()
    state.foodCache = {}
    state.household = { ...state.household, equipment: seededEquipment }

    await this.setState(state)
    return state
  }

  // Settings unchanged
  async getSetting(key: string): Promise<string | undefined> {
    const row = await this.prisma.setting.findUnique({ where: { key } })
    return row?.value
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    })
  }
}
