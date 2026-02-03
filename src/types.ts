export type Id = string

export type NutrientAmount = {
  nutrientId: number
  name: string
  unitName: string
  amount: number
}

export type FoodDetailsLite = {
  fdcId: number
  description: string
  dataType?: string
  brandOwner?: string
  servingSize?: number
  servingSizeUnit?: string
  foodNutrients: NutrientAmount[]
  lastFetchedISO: string
}

export type Ingredient = {
  id: Id
  fdcId: number
  description: string
  grams: number
}

export type RecipeTag = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export type Recipe = {
  id: Id
  name: string
  tags: RecipeTag[]
  ingredients: Ingredient[]
  notes?: string
}

export type DayPlan = {
  breakfastRecipeId?: Id
  lunchRecipeId?: Id
  dinnerRecipeId?: Id
  snackRecipeIds: Id[]
}

export type WeekPlan = {
  id: Id
  name: string
  startDateISO: string
  days: DayPlan[]
}

export type NutrientTarget = {
  nutrientId: number
  name: string
  unitName: string
  daily: number
  weeklyOverride?: number
}

export type PregnancyMode = {
  enabled: boolean
  trimester?: 1 | 2 | 3
  dueDateISO?: string
  breastfeeding?: boolean
}

export type PrePregnancyMode = {
  enabled: boolean
  startDateISO?: string
  notes?: string
}

export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'very' | 'athlete'

export type DietPattern = 'omnivore' | 'pescatarian' | 'vegetarian' | 'vegan' | 'mostlyVegan'

export type WeightEntry = {
  dateISO: string
  weightLb: number
}

export type SupplementCategory = 'supplement' | 'vitamin' | 'medication' | 'other'

export type Supplement = {
  id: Id
  name: string
  category: SupplementCategory
  dose?: number
  unit?: string
  schedule?: string
  notes?: string
}

export type PersonProfile = {
  id: Id
  name: string

  sex?: string
  dateOfBirthISO?: string
  heightIn?: number

  currentWeightLb?: number
  targetWeightLb?: number
  activityLevel?: ActivityLevel | string

  dietPattern?: DietPattern | string
  dietNotes?: string
  allergies: string[]
  supplements: Supplement[]
  weightLog: WeightEntry[]
  prePregnancy?: PrePregnancyMode
  targetsGeneratedISO?: string

  pregnancy?: PregnancyMode
  notes?: string

  nutrientTargets: Record<string, NutrientTarget>
}

/**
 * Household + sourcing model (Phase 1)
 */
export type Unit = 'g' | 'kg' | 'lb' | 'oz' | 'ml' | 'l' | 'count'

export type Quantity = {
  amount: number
  unit: Unit
}

export type VendorType = 'delivery' | 'market' | 'grocery' | 'other'

export type VendorAvailability = {
  daysOfWeek?: number[] // 0=Sunday..6=Saturday
  seasonMonths?: number[] // 1..12
  orderCutoffDayOfWeek?: number // 0..6
  notes?: string
}

export type Vendor = {
  id: Id
  name: string
  type: VendorType
  notes?: string
  availability?: VendorAvailability
}

export type VendorProduct = {
  id: Id
  vendorId: Id
  name: string
  packageSize?: Quantity
  gramsPerPackage?: number
  tags: string[]
  notes?: string
}

export type SourcingRuleOption = {
  vendorProductId: Id
  priority?: number
  gramsPerPackage?: number
}

export type SourcingRule = {
  id: Id
  fdcId: number
  options: SourcingRuleOption[]
  notes?: string
}

export type PantryItem = {
  id: Id
  name: string
  fdcId?: number
  vendorProductId?: Id
  quantity?: Quantity
  grams?: number
  notes?: string
}

export type ShoppingPreferences = {
  vendorPriority: Id[]
  preferredPrepDay?: string
  maxStoreRunsPerWeek?: number
  notes?: string
}

export type Household = {
  equipment: KitchenEquipmentCatalog

  vendors: Vendor[]
  vendorProducts: VendorProduct[]
  sourcingRules: SourcingRule[]
  pantry: PantryItem[]
  shoppingPreferences: ShoppingPreferences
}


export type GroceryLineStatus = 'need' | 'have' | 'bought' | 'skip'

export type GroceryState = {
  lineStatusByKey: Record<string, GroceryLineStatus>
}

export type AppState = {
  version: number
  apiKey?: string
  selectedPersonId?: Id
  people: PersonProfile[]
  recipes: Recipe[]
  plan: WeekPlan
  foodCache: Record<string, FoodDetailsLite>

  // NEW
  household: Household
  grocery: GroceryState
}

// src/types.ts

export type DishwasherSafe = 'yes' | 'no' | 'mixed' | 'unknown' | 'not_applicable'

export type EquipmentCare = {
  dishwasherSafe: DishwasherSafe
  cleaningNeeds: string[]
  cleaningNotes?: string | null
}

export type EquipmentDefaults = {
  unitSystem: 'us' | 'metric'
  tempUnit: 'F' | 'C'
  kitchenLocation?: string | null
  care?: EquipmentCare
}

export type KitchenEquipmentItem = {
  id: Id
  parentId?: Id

  // v1.1
  name: string                  // short display name
  officialName?: string         // exact / long product name
  manufacturer?: string | null
  model?: string | null
  serialNumber?: string | null
  kitchenLocation?: string | null

  category: string
  subtype?: string
  categoryPath?: string[]

  care?: EquipmentCare

  quantity?: number | null
  quantityNote?: string

  capabilities: string[]

  // keep these flexible
  specs?: Record<string, unknown>
  safety?: Record<string, unknown>
  notes?: string
}

export type KitchenEquipmentCatalog = {
  schemaVersion: string
  generatedAtLocalDate: string
  defaults: EquipmentDefaults
  items: KitchenEquipmentItem[]
}

