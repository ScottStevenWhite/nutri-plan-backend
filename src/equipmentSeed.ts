// src/equipmentSeed.ts
import type {
  DishwasherSafe,
  EquipmentCare,
  KitchenEquipmentCatalog,
  KitchenEquipmentItem,
} from './types.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

type EquipmentFileV10 = {
  schemaVersion: string
  generatedAtLocalDate: string
  defaults: any
  items: any[]
}

const BRAND_MAP: Array<{
  brand: string
  manufacturer?: string
  match: RegExp
  modelHint?: RegExp
}> = [
  { brand: 'DCS', manufacturer: 'DCS', match: /\bDCS\b/i },
  { brand: 'LG', manufacturer: 'LG', match: /\bLG\b/i },
  { brand: 'Ninja', manufacturer: 'Ninja', match: /\bNinja\b/i },
  { brand: 'Breville', manufacturer: 'Breville', match: /\bBreville\b/i, modelHint: /\bBFP\d+\w*\b/i },
  { brand: 'Braun', manufacturer: 'Braun', match: /\bBraun\b/i },
  { brand: 'Instant Pot', manufacturer: 'Instant Pot', match: /\bInstant\s+Pot\b/i },
  { brand: 'Tribest', manufacturer: 'Tribest', match: /\bTribest\b/i, modelHint: /\bSB-\d+\b/i },
  { brand: 'Haier', manufacturer: 'Haier', match: /\bHaier\b/i, modelHint: /\bHNSE\d+\w*\b/i },
  { brand: 'Frigidaire', manufacturer: 'Frigidaire', match: /\bFrigidaire\b/i },
  { brand: 'Cuisinart', manufacturer: 'Cuisinart', match: /\bCuisinart\b/i },
  { brand: 'FoodSaver', manufacturer: 'FoodSaver', match: /\bFoodSaver\b/i, modelHint: /\bV\d{3,4}\w*\b/i },
  { brand: 'Joseph Joseph', manufacturer: 'Joseph Joseph', match: /\bJoseph\s+Joseph\b/i },
  { brand: 'Hydro Flask', manufacturer: 'Hydro Flask', match: /\bHydroflask\b|\bHydro\s+Flask\b/i },
  { brand: 'Zoku', manufacturer: 'Zoku', match: /\bZOKU\b/i },
  { brand: 'OXO', manufacturer: 'OXO', match: /\bOXO\b/i },
]

function shortenDisplayName(official: string): string {
  return official
    .split(' (')[0]
    .split(' |')[0]
    .split(' - ')[0]
    .split(':')[0]
    .trim()
}

function deriveManufacturerAndModel(officialName: string): { manufacturer: string | null; model: string | null } {
  for (const b of BRAND_MAP) {
    if (b.match.test(officialName)) {
      const model = b.modelHint?.exec(officialName)?.[0] ?? null
      return { manufacturer: b.manufacturer ?? b.brand, model }
    }
  }
  return { manufacturer: null, model: null }
}

function deriveCategoryPath(category: string, subtype?: string): string[] {
  const c = String(category ?? '').toLowerCase()
  const s = String(subtype ?? '').toLowerCase()

  if (c.includes('appliance') && s === 'range') return ['appliance', 'major', 'range']
  if (c.includes('appliance') && s === 'microwave') return ['appliance', 'countertop', 'microwave']
  if (c.includes('appliance') && s.includes('refrigerator')) return ['appliance', 'major', 'refrigeration']
  if (c.includes('appliance') && s === 'freezer') return ['appliance', 'major', 'freezer']
  if (c.includes('appliance') && s.includes('food_processor')) return ['appliance', 'countertop', 'food_processor']
  if (c.includes('appliance') && s.includes('blender')) return ['appliance', 'countertop', 'blender']

  if (c.includes('cutlery')) return ['tools', 'cutlery', s || 'other']
  if (c.includes('cookware')) return ['cookware', s || 'other']
  if (c.includes('bakeware')) return ['bakeware', s || 'other']
  if (c.includes('storage')) return ['storage', s || 'other']
  if (c.includes('drinkware')) return ['drinkware', s || 'other']
  if (c.includes('cleaning')) return ['cleaning', s || 'other']
  if (c.includes('safety')) return ['safety', s || 'other']
  if (c.includes('attachment')) return ['accessories', 'attachment', s || 'other']
  if (c.includes('appliance_component')) return ['appliance', 'component', s || 'other']

  if (c.includes('tool_set') || c.includes('utensil_set') || c.includes('container_set')) return ['set', s || 'misc']
  if (c.includes('tool')) return ['tools', s || 'other']

  return ['other']
}

function deriveCare(item: KitchenEquipmentItem): EquipmentCare {
  const catPath = item.categoryPath ?? []
  const official = item.officialName ?? item.name

  // Appliances: dishwasher concept doesn’t apply
  if (catPath[0] === 'appliance') {
    return { dishwasherSafe: 'not_applicable', cleaningNeeds: ['wipe_exterior', 'clean_after_use'] }
  }

  // Knives + wood: default to "no"
  if (String(item.category).toLowerCase().includes('cutlery') || /wooden/i.test(official)) {
    return { dishwasherSafe: 'no', cleaningNeeds: ['hand_wash', 'dry_immediately', 'avoid_abrasives'] }
  }

  // Common “dishwasher OK” heuristics
  if (/pyrex/i.test(official) || /stainless/i.test(official) || /glasslock/i.test(official)) {
    return { dishwasherSafe: 'yes', cleaningNeeds: ['dishwasher_ok', 'clean_after_use'] }
  }

  return { dishwasherSafe: 'unknown', cleaningNeeds: ['clean_after_use'] }
}

export function upgradeEquipment(input: EquipmentFileV10): KitchenEquipmentCatalog {
  const defaultsCare: EquipmentCare =
    input.defaults?.care ?? { dishwasherSafe: 'unknown', cleaningNeeds: ['clean_after_use'] }

  const upgraded: KitchenEquipmentCatalog = {
    schemaVersion: '1.1',
    generatedAtLocalDate: String(input.generatedAtLocalDate ?? ''),
    defaults: {
      ...input.defaults,
      kitchenLocation: input.defaults?.kitchenLocation ?? null,
      care: defaultsCare,
      unitSystem: input.defaults?.unitSystem === 'metric' ? 'metric' : 'us',
      tempUnit: input.defaults?.tempUnit === 'C' ? 'C' : 'F',
    },
    items: (input.items ?? []).map((it: any) => {
      const officialName = it.officialName ?? it.name
      const name = it.officialName ? it.name : shortenDisplayName(String(officialName ?? ''))

      const { manufacturer, model } = deriveManufacturerAndModel(String(officialName ?? ''))
      const categoryPath = it.categoryPath ?? deriveCategoryPath(it.category, it.subtype)

      const base: KitchenEquipmentItem = {
        ...it,
        name: String(name ?? '').trim(),
        officialName: officialName == null ? undefined : String(officialName),
        manufacturer: it.manufacturer ?? manufacturer,
        model: it.model ?? model,
        serialNumber: it.serialNumber ?? undefined,
        kitchenLocation: it.kitchenLocation ?? null,
        categoryPath,
        care: it.care ?? undefined,
        capabilities: Array.isArray(it.capabilities) ? it.capabilities.map((x: any) => String(x)) : [],
      }

      // If no care explicitly, derive it.
      if (!base.care) base.care = deriveCare(base)

      // Major appliances: reserve serialNumber as null (NOT "Unknown")
      const isMajorAppliance = base.categoryPath?.[0] === 'appliance' && base.categoryPath?.[1] === 'major'
      if (base.serialNumber === undefined && isMajorAppliance) base.serialNumber = null

      // Clean manufacturer/model nulls
      if (base.manufacturer === undefined) base.manufacturer = null
      if (base.model === undefined) base.model = null

      return base
    }),
  }

  return upgraded
}

/**
 * Return a fresh clone each time so state mutations never mutate the module constant.
 */
const SEED_PATH = fileURLToPath(new URL('./data/kitchen_equipment_v1_1.json', import.meta.url))

function loadSeed(): KitchenEquipmentCatalog {
  const raw = JSON.parse(readFileSync(SEED_PATH, 'utf8'))
  const ver = String(raw?.schemaVersion ?? '')

  if (ver === '1.1') return raw as KitchenEquipmentCatalog
  if (ver === '1.0') return upgradeEquipment(raw)
  throw new Error(`Unsupported kitchen equipment seed schemaVersion "${ver}"`)
}

const SEEDED = loadSeed()

export function defaultEquipmentCatalog(): KitchenEquipmentCatalog {
  // deep clone so nobody mutates the module constant
  return structuredClone(SEEDED)
}
