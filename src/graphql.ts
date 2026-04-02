import { createSchema } from 'graphql-yoga'
import { GraphQLScalarType, Kind } from 'graphql'
import type { PrismaClient } from '@prisma/client'
import type {
  AppState,
  FoodDetailsLite,
  Goal,
  GroceryLineStatus,
  Household,
  NutrientTarget,
  PantryItem,
  PersonProfile,
  Recipe,
  ShoppingPreferences,
  Supplement,
  SupplementCategory,
  SourcingRule,
  Vendor,
  VendorProduct,
  WeightEntry,
  WeekPlan,
} from './types.js'
import { StateStore } from './store.js'
import { fdcGetFoodDetails, fdcSearchFoods } from './fdc.js'
import { normalizeFoodDetails } from './normalize.js'
import { resolveFdcApiKey } from './fdcKey.js'
import { computeNutritionWatchouts, generateBaselineTargets } from './targets.js'
import {
  defaultHousehold,
  normalizeHousehold,
  normalizeQuantity,
  normalizeVendorAvailability,
  normalizeVendorType,
  normalizeShoppingPreferences,
} from './household.js'
import { buildGroceryList } from './planner/grocery.js'
import { normalizeRecipeInput, normalizeWeekPlanInput } from './inputNormalize.js'
import { generateDefaultGoals, normalizeGoalsAny, upsertGoalsBySignature, macroGoalsFromBaselineTargets } from './goals.js'

export type Context = {
  prisma: PrismaClient
  store: StateStore
  envFdcApiKey?: string
}

const JSONObjectScalar = new GraphQLScalarType({
  name: 'JSONObject',
  description: 'Arbitrary JSON object',
  serialize(value) {
    return value
  },
  parseValue(value) {
    return value
  },
  parseLiteral(ast) {
    // We don’t currently accept JSONObject inputs in this schema.
    // This is enough to keep the server happy and serialize outputs.
    switch (ast.kind) {
      case Kind.STRING:
        try {
          return JSON.parse(ast.value)
        } catch {
          return null
        }
      case Kind.NULL:
        return null
      default:
        return null
    }
  },
})

const typeDefs = /* GraphQL */ `
  scalar JSONObject

  type NutrientAmount {
    nutrientId: Int!
    name: String!
    unitName: String!
    amount: Float!
  }

  type FoodDetailsLite {
    fdcId: Int!
    description: String!
    dataType: String
    brandOwner: String
    servingSize: Float
    servingSizeUnit: String
    foodNutrients: [NutrientAmount!]!
    lastFetchedISO: String!
  }

  # ----------------------------
  # Recipe (robust model)
  # ----------------------------

  type IngredientPrep {
    method: String
    heatLevel: String
    minutes: Int
    yieldFactor: Float
    retentionProfileId: String
    notes: String
  }

  input IngredientPrepInput {
    method: String
    heatLevel: String
    minutes: Int
    yieldFactor: Float
    retentionProfileId: String
    notes: String
  }

  type Ingredient {
    id: ID!
    fdcId: Int!
    description: String!
    grams: Float!

    groupId: ID
    canonicalId: String

    optional: Boolean
    notes: String
    prep: IngredientPrep
  }

  input IngredientInput {
    id: ID!
    fdcId: Int!
    description: String!
    grams: Float!

    groupId: ID
    canonicalId: String

    optional: Boolean
    notes: String
    prep: IngredientPrepInput
  }

  type RecipeIngredientGroup {
    id: ID!
    name: String!
    sortOrder: Int!
    notes: String
  }

  input RecipeIngredientGroupInput {
    id: ID
    name: String!
    sortOrder: Int
    notes: String
  }

  type RecipeStep {
    id: ID!
    sortOrder: Int!
    text: String!
    minutes: Int
    requiresCapabilities: [String!]!
    ingredientIds: [ID!]!
    tags: [String!]!
    notes: String
  }

  input RecipeStepInput {
    id: ID
    sortOrder: Int
    text: String!
    minutes: Int
    requiresCapabilities: [String!]
    ingredientIds: [ID!]
    tags: [String!]
    notes: String
  }

  type RecipeTimeEstimate {
    prepMinutes: Int
    cookMinutes: Int
    totalMinutes: Int
    activeMinutes: Int
    passiveMinutes: Int
    notes: String
  }

  input RecipeTimeEstimateInput {
    prepMinutes: Int
    cookMinutes: Int
    totalMinutes: Int
    activeMinutes: Int
    passiveMinutes: Int
    notes: String
  }

  type RecipeSource {
    url: String
    title: String
    author: String
    siteName: String
    importedAtISO: String
    notes: String
  }

  input RecipeSourceInput {
    url: String
    title: String
    author: String
    siteName: String
    importedAtISO: String
    notes: String
  }

  type RecipeExperience {
    cuisines: [String!]!
    flavors: [String!]!
    textures: [String!]!
    temperature: String
    tags: [String!]!
    notes: String
  }

  input RecipeExperienceInput {
    cuisines: [String!]
    flavors: [String!]
    textures: [String!]
    temperature: String
    tags: [String!]
    notes: String
  }

  type RecipeYield {
    servings: Float!
    servingName: String
    totalQuantity: Quantity
    isEstimated: Boolean!
    notes: String
  }

  input RecipeYieldInput {
    servings: Float
    servingName: String
    totalQuantity: QuantityInput
    isEstimated: Boolean
    notes: String
  }

  type Recipe {
    id: ID!
    name: String!
    description: String

    # meal-slot tags (canonical)
    tags: [String!]!

    # freeform metadata tags
    labels: [String!]!

    active: Boolean!
    createdISO: String
    updatedISO: String

    variantOfId: ID
    variantLabel: String

    requiredCapabilities: [String!]!
    time: RecipeTimeEstimate
    yield: RecipeYield!

    ingredientGroups: [RecipeIngredientGroup!]!
    ingredients: [Ingredient!]!
    steps: [RecipeStep!]!

    experience: RecipeExperience
    nutritionTags: [String!]!

    notes: String
    source: RecipeSource
  }

  input RecipeInput {
    id: ID!
    name: String!
    description: String

    tags: [String!]!
    labels: [String!]

    active: Boolean
    createdISO: String
    updatedISO: String

    variantOfId: ID
    variantLabel: String

    requiredCapabilities: [String!]
    time: RecipeTimeEstimateInput
    yield: RecipeYieldInput

    ingredientGroups: [RecipeIngredientGroupInput!]
    ingredients: [IngredientInput!]!
    steps: [RecipeStepInput!]

    experience: RecipeExperienceInput
    nutritionTags: [String!]

    notes: String
    source: RecipeSourceInput
  }

  # ----------------------------
  # Plan
  # ----------------------------

  type DayPlan {
    breakfastRecipeId: ID
    lunchRecipeId: ID
    dinnerRecipeId: ID
    snackRecipeIds: [ID!]!
  }

  type WeekPlan {
    id: ID!
    name: String!
    startDateISO: String!
    days: [DayPlan!]!
  }

  # ----------------------------
  # Legacy Targets (keep)
  # ----------------------------

  type NutrientTarget {
    nutrientId: Int!
    name: String!
    unitName: String!
    daily: Float!
    weeklyOverride: Float
  }

  input NutrientTargetInput {
    nutrientId: Int!
    name: String!
    unitName: String!
    daily: Float!
    weeklyOverride: Float
  }

  # ----------------------------
  # Goals (planner contract)
  # ----------------------------

  enum GoalType {
    nutrient
    foodGroup
    supplement
    other
  }

  enum GoalPeriod {
    daily
    weekly
  }

  enum GoalEnforcement {
    daily_strict
    weekly_total
    weekly_average
    hybrid
  }

  type Goal {
    id: ID!
    type: GoalType!
    key: String!

    name: String!
    unit: String!

    period: GoalPeriod!
    enforcement: GoalEnforcement!

    min: Float
    target: Float
    max: Float
    dailyFloor: Float

    hardMin: Boolean!
    hardMax: Boolean!

    weight: Float!
    tolerancePct: Float

    enabled: Boolean!

    source: String
    notes: String
  }

  input GoalInput {
    id: ID
    type: GoalType!
    key: String!

    name: String!
    unit: String!

    period: GoalPeriod!
    enforcement: GoalEnforcement!

    min: Float
    target: Float
    max: Float
    dailyFloor: Float

    hardMin: Boolean
    hardMax: Boolean

    weight: Float
    tolerancePct: Float

    enabled: Boolean

    source: String
    notes: String
  }

  # ----------------------------
  # Person
  # ----------------------------

  type PregnancyMode {
    enabled: Boolean!
    trimester: Int
    dueDateISO: String
    breastfeeding: Boolean
  }

  input PregnancyModeInput {
    enabled: Boolean!
    trimester: Int
    dueDateISO: String
    breastfeeding: Boolean
  }

  type PrePregnancyMode {
    enabled: Boolean!
    startDateISO: String
    notes: String
  }

  input PrePregnancyModeInput {
    enabled: Boolean!
    startDateISO: String
    notes: String
  }

  type WeightEntry {
    dateISO: String!
    weightLb: Float!
  }

  input WeightEntryInput {
    dateISO: String!
    weightLb: Float!
  }

  type Supplement {
    id: ID!
    name: String!
    category: String!
    dose: Float
    unit: String
    schedule: String
    notes: String
  }

  input SupplementInput {
    id: ID!
    name: String!
    category: String!
    dose: Float
    unit: String
    schedule: String
    notes: String
  }

  type EquipmentCare {
    dishwasherSafe: String!
    cleaningNeeds: [String!]!
    cleaningNotes: String
  }

  type EquipmentDefaults {
    unitSystem: String!
    tempUnit: String!
    kitchenLocation: String
    care: EquipmentCare
  }

  type KitchenEquipmentItem {
    id: ID!
    parentId: ID

    name: String!
    officialName: String
    manufacturer: String
    model: String
    serialNumber: String
    kitchenLocation: String

    category: String!
    subtype: String
    categoryPath: [String!]!

    care: EquipmentCare

    quantity: Int
    quantityNote: String

    capabilities: [String!]!

    specs: JSONObject
    safety: JSONObject
    notes: String
  }

  type KitchenEquipmentCatalog {
    schemaVersion: String!
    generatedAtLocalDate: String!
    defaults: EquipmentDefaults!
    items: [KitchenEquipmentItem!]!
  }

  type PersonProfile {
    id: ID!
    name: String!

    sex: String
    dateOfBirthISO: String
    heightIn: Float
    currentWeightLb: Float
    targetWeightLb: Float
    activityLevel: String

    dietPattern: String
    dietNotes: String
    allergies: [String!]!
    supplements: [Supplement!]!
    weightLog: [WeightEntry!]!
    prePregnancy: PrePregnancyMode
    targetsGeneratedISO: String

    pregnancy: PregnancyMode
    notes: String

    nutrientTargets: [NutrientTarget!]!
    goals: [Goal!]!
    goalsGeneratedISO: String

    watchouts: [String!]!
  }

  input PersonProfileInput {
    id: ID!
    name: String!

    sex: String
    dateOfBirthISO: String
    heightIn: Float
    currentWeightLb: Float
    targetWeightLb: Float
    activityLevel: String

    dietPattern: String
    dietNotes: String
    allergies: [String!]
    supplements: [SupplementInput!]
    weightLog: [WeightEntryInput!]
    prePregnancy: PrePregnancyModeInput
    targetsGeneratedISO: String

    pregnancy: PregnancyModeInput
    notes: String

    nutrientTargets: [NutrientTargetInput!]
    goals: [GoalInput!]
    goalsGeneratedISO: String
  }

  # ----------------------------
  # Household + Grocery (Phase 1)
  # ----------------------------

  type Quantity {
    amount: Float!
    unit: String!
  }

  input QuantityInput {
    amount: Float!
    unit: String!
  }

  type VendorAvailability {
    daysOfWeek: [Int!]
    seasonMonths: [Int!]
    orderCutoffDayOfWeek: Int
    notes: String
  }

  input VendorAvailabilityInput {
    daysOfWeek: [Int!]
    seasonMonths: [Int!]
    orderCutoffDayOfWeek: Int
    notes: String
  }

  type Vendor {
    id: ID!
    name: String!
    type: String!
    notes: String
    availability: VendorAvailability
  }

  input VendorInput {
    id: ID!
    name: String!
    type: String!
    notes: String
    availability: VendorAvailabilityInput
  }

  type VendorProduct {
    id: ID!
    vendorId: ID!
    name: String!
    packageSize: Quantity
    gramsPerPackage: Float
    tags: [String!]!
    notes: String
  }

  input VendorProductInput {
    id: ID!
    vendorId: ID!
    name: String!
    packageSize: QuantityInput
    gramsPerPackage: Float
    tags: [String!]
    notes: String
  }

  type SourcingRuleOption {
    vendorProductId: ID!
    priority: Int
    gramsPerPackage: Float
  }

  input SourcingRuleOptionInput {
    vendorProductId: ID!
    priority: Int
    gramsPerPackage: Float
  }

  type SourcingRule {
    id: ID!
    fdcId: Int!
    options: [SourcingRuleOption!]!
    notes: String
  }

  input SourcingRuleInput {
    id: ID!
    fdcId: Int!
    options: [SourcingRuleOptionInput!]!
    notes: String
  }

  type PantryItem {
    id: ID!
    name: String!
    fdcId: Int
    vendorProductId: ID
    quantity: Quantity
    grams: Float
    notes: String
  }

  input PantryItemInput {
    id: ID!
    name: String!
    fdcId: Int
    vendorProductId: ID
    quantity: QuantityInput
    grams: Float
    notes: String
  }

  type ShoppingPreferences {
    vendorPriority: [ID!]!
    preferredPrepDay: String
    maxStoreRunsPerWeek: Int
    notes: String
  }

  input ShoppingPreferencesInput {
    vendorPriority: [ID!]!
    preferredPrepDay: String
    maxStoreRunsPerWeek: Int
    notes: String
  }

  type Household {
    equipment: KitchenEquipmentCatalog!
    vendors: [Vendor!]!
    vendorProducts: [VendorProduct!]!
    sourcingRules: [SourcingRule!]!
    pantry: [PantryItem!]!
    shoppingPreferences: ShoppingPreferences!
  }

  enum GroceryLineStatus {
    need
    have
    bought
    skip
  }

  type GroceryLine {
    key: ID!
    status: GroceryLineStatus!
    name: String!
    fdcId: Int
    totalGrams: Float
    haveGrams: Float
    needGrams: Float
    vendorId: ID
    vendorName: String
    vendorProductId: ID
    vendorProductName: String
    packagesToBuy: Int
    gramsPerPackage: Float
    usedBy: [String!]!
    notes: String
  }

  type GroceryVendorSection {
    vendorId: ID
    vendorName: String!
    lines: [GroceryLine!]!
  }

  type GroceryList {
    planId: ID!
    generatedISO: String!
    vendors: [GroceryVendorSection!]!
    warnings: [String!]!
  }

  type AppState {
    version: Int!
    apiKey: String
    selectedPersonId: ID
    people: [PersonProfile!]!
    recipes: [Recipe!]!
    plan: WeekPlan!
    foodCache: [FoodDetailsLite!]!

    household: Household!
  }

  type FoodSearchItem {
    fdcId: Int!
    description: String!
    dataType: String
    brandOwner: String
    publicationDate: String
  }

  type FdcStatus {
    hasApiKey: Boolean!
    source: String!
  }

  input NutrientAmountInput {
    nutrientId: Int!
    name: String!
    unitName: String!
    amount: Float!
  }

  input FoodDetailsLiteInput {
    fdcId: Int!
    description: String!
    dataType: String
    brandOwner: String
    servingSize: Float
    servingSizeUnit: String
    foodNutrients: [NutrientAmountInput!]!
    lastFetchedISO: String!
  }

  input DayPlanInput {
    breakfastRecipeId: ID
    lunchRecipeId: ID
    dinnerRecipeId: ID
    snackRecipeIds: [ID!]!
  }

  input WeekPlanInput {
    id: ID!
    name: String!
    startDateISO: String!
    days: [DayPlanInput!]!
  }

  type TargetGenerationResult {
    person: PersonProfile!
    generated: [NutrientTarget!]!
    watchouts: [String!]!
    notes: [String!]!
    debug: JSONObject
  }

  type GoalGenerationResult {
    person: PersonProfile!
    generated: [Goal!]!
    notes: [String!]!
    debug: JSONObject
  }

  type Query {
    appState: AppState!
    household: Household!
    groceryList(planId: ID): GroceryList!

    fdcStatus: FdcStatus!

    fdcSearchFoods(
      query: String!
      includeBranded: Boolean = false
      pageSize: Int = 25
      pageNumber: Int = 1
    ): [FoodSearchItem!]!

    fdcGetFoodDetails(fdcId: Int!): FoodDetailsLite!
  }

  type Mutation {
    setApiKey(apiKey: String!): Boolean!

    selectPerson(personId: ID): AppState!

    upsertPerson(person: PersonProfileInput!): PersonProfile!
    deletePerson(personId: ID!): Boolean!

    logWeight(personId: ID!, dateISO: String!, weightLb: Float!): PersonProfile!
    deleteWeightEntry(personId: ID!, dateISO: String!): PersonProfile!

    upsertSupplement(personId: ID!, supplement: SupplementInput!): PersonProfile!
    deleteSupplement(personId: ID!, supplementId: ID!): PersonProfile!

    generateTargets(personId: ID!, overwrite: Boolean = true, includeMicronutrients: Boolean = false): TargetGenerationResult!
    generateGoals(personId: ID!, overwrite: Boolean = true): GoalGenerationResult!

    upsertRecipe(recipe: RecipeInput!): Recipe!
    deleteRecipe(recipeId: ID!): Boolean!

    setPlan(plan: WeekPlanInput!): WeekPlan!

    cacheFood(food: FoodDetailsLiteInput!): FoodDetailsLite!
    cacheFoodByFdcId(fdcId: Int!): FoodDetailsLite!

    # Household CRUD
    setShoppingPreferences(prefs: ShoppingPreferencesInput!): ShoppingPreferences!

    upsertVendor(vendor: VendorInput!): Vendor!
    deleteVendor(vendorId: ID!): Boolean!

    upsertVendorProduct(product: VendorProductInput!): VendorProduct!
    deleteVendorProduct(productId: ID!): Boolean!

    upsertSourcingRule(rule: SourcingRuleInput!): SourcingRule!
    deleteSourcingRule(ruleId: ID!): Boolean!

    upsertPantryItem(item: PantryItemInput!): PantryItem!
    deletePantryItem(itemId: ID!): Boolean!

    # Grocery status persistence
    setGroceryLineStatus(key: ID!, status: GroceryLineStatus!): Boolean!
    clearGroceryLineStatuses: Boolean!

    resetAll: AppState!
  }
`

type SourcingRuleOptionNormalized = {
  vendorProductId: string
  priority?: number
  gramsPerPackage?: number
}

async function getFdcKey(ctx: Context) {
  return resolveFdcApiKey(ctx.envFdcApiKey, ctx.store)
}

function targetsRecordFromList(list: NutrientTarget[] | undefined): Record<string, NutrientTarget> {
  const out: Record<string, NutrientTarget> = {}
  for (const t of list ?? []) out[String(t.nutrientId)] = t
  return out
}

function normalizeWeightLogInput(v: any): WeightEntry[] {
  if (!Array.isArray(v)) return []
  return v
    .map((x: any) => ({
      dateISO: String(x?.dateISO ?? '').trim(),
      weightLb: Number(x?.weightLb),
    }))
    .filter((x: WeightEntry) => x.dateISO && Number.isFinite(x.weightLb))
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO))
}

function normalizeSupplementCategory(v: any): SupplementCategory {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'supplement') return 'supplement'
  if (s === 'vitamin') return 'vitamin'
  if (s === 'medication') return 'medication'
  return 'other'
}

function normalizeSupplementsInput(v: any): Supplement[] {
  if (!Array.isArray(v)) return []

  return v
    .map((x: any): Supplement | undefined => {
      const name = String(x?.name ?? '').trim()
      if (!name) return undefined

      const doseRaw = x?.dose == null ? undefined : Number(x.dose)
      const dose = Number.isFinite(doseRaw as number) ? (doseRaw as number) : undefined

      return {
        id: String(x?.id ?? '').trim() || crypto.randomUUID(),
        name,
        category: normalizeSupplementCategory(x?.category),
        dose,
        unit: x?.unit == null ? undefined : String(x.unit),
        schedule: x?.schedule == null ? undefined : String(x.schedule),
        notes: x?.notes == null ? undefined : String(x.notes),
      }
    })
    .filter((s): s is Supplement => Boolean(s))
}

function hasOwn(obj: any, key: string): boolean {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key)
}

function requireHousehold(s: AppState): Household {
  // Safety: if anything ever writes malformed state, don’t crash resolvers.
  if (s.household) return normalizeHousehold(s.household)
  return defaultHousehold()
}

function normalizeTags(v: any): string[] {
  if (!Array.isArray(v)) return []
  return v.map((x: any) => String(x)).filter(Boolean)
}

function normalizeGroceryLineStatus(v: any): GroceryLineStatus {
  const s = String(v ?? '').trim().toLowerCase()
  if (s === 'need' || s === 'have' || s === 'bought' || s === 'skip') return s as GroceryLineStatus
  return 'need'
}

export const schema = createSchema({
  typeDefs,
  resolvers: {
    JSONObject: JSONObjectScalar,
    AppState: {
      foodCache: (s: AppState) => Object.values(s.foodCache ?? {}),
      household: (s: AppState) => requireHousehold(s),
    },

    Household: {
      equipment: (h: Household) => h.equipment,
      vendors: (h: Household) => h.vendors ?? [],
      vendorProducts: (h: Household) => h.vendorProducts ?? [],
      sourcingRules: (h: Household) => h.sourcingRules ?? [],
      pantry: (h: Household) => h.pantry ?? [],
      shoppingPreferences: (h: Household) =>
        h.shoppingPreferences ?? normalizeShoppingPreferences(undefined, h.vendors ?? []),
    },

    KitchenEquipmentItem: {
      categoryPath: (i: any) => i.categoryPath ?? [],
      capabilities: (i: any) => i.capabilities ?? [],
    },

    VendorProduct: {
      tags: (p: VendorProduct) => p.tags ?? [],
    },

    Recipe: {
      tags: (r: Recipe) => r.tags ?? [],
      labels: (r: Recipe) => r.labels ?? [],
      requiredCapabilities: (r: Recipe) => r.requiredCapabilities ?? [],
      ingredientGroups: (r: Recipe) => r.ingredientGroups ?? [],
      ingredients: (r: Recipe) => r.ingredients ?? [],
      steps: (r: Recipe) => r.steps ?? [],
      nutritionTags: (r: Recipe) => r.nutritionTags ?? [],
      yield: (r: Recipe) =>
        r.yield ?? { servings: 2, servingName: 'serving', isEstimated: true, totalQuantity: undefined, notes: undefined },
    },

    PersonProfile: {
      nutrientTargets: (p: PersonProfile) => Object.values(p.nutrientTargets ?? {}),
      goals: (p: PersonProfile) => normalizeGoalsAny(p.goals ?? []),
      allergies: (p: PersonProfile) => p.allergies ?? [],
      supplements: (p: PersonProfile) => p.supplements ?? [],
      weightLog: (p: PersonProfile) => p.weightLog ?? [],
      watchouts: (p: PersonProfile) => computeNutritionWatchouts(p),
    },

    Query: {
      appState: async (_: any, __: any, ctx: Context): Promise<AppState> => {
        return ctx.store.getState({ includeFoodCache: true })
      },

      household: async (_: any, __: any, ctx: Context): Promise<Household> => {
        const s = await ctx.store.getState()
        return requireHousehold(s)
      },

      groceryList: async (_: any, args: any, ctx: Context) => {
        const s = await ctx.store.getState()
        const requestedPlanId = args.planId == null ? undefined : String(args.planId)
        if (requestedPlanId && requestedPlanId !== s.plan.id) {
          throw new Error(`Unknown planId "${requestedPlanId}". Current planId is "${s.plan.id}".`)
        }
        return buildGroceryList(s)
      },

      fdcStatus: async (_: any, __: any, ctx: Context) => {
        const { apiKey, source } = await getFdcKey(ctx)
        return { hasApiKey: Boolean(apiKey?.trim()), source }
      },

      fdcSearchFoods: async (_: any, args: any, ctx: Context) => {
        const { apiKey } = await getFdcKey(ctx)
        return fdcSearchFoods({
          apiKey,
          query: String(args.query),
          includeBranded: Boolean(args.includeBranded),
          pageSize: Number(args.pageSize ?? 25),
          pageNumber: Number(args.pageNumber ?? 1),
        })
      },

      fdcGetFoodDetails: async (_: any, args: any, ctx: Context): Promise<FoodDetailsLite> => {
        const { apiKey } = await getFdcKey(ctx)
        const raw = await fdcGetFoodDetails({ apiKey, fdcId: Number(args.fdcId) })
        return normalizeFoodDetails(raw)
      },
    },

    Mutation: {
      setApiKey: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const v = String(args.apiKey ?? '').trim()
        await ctx.store.setSetting('FDC_API_KEY', v)

        const s = await ctx.store.getState()
        s.apiKey = v
        await ctx.store.setState(s)

        return true
      },

      selectPerson: async (_: any, args: any, ctx: Context): Promise<AppState> => {
        const requested = args.personId == null ? undefined : String(args.personId)
        const s = await ctx.store.getState()

        if (!requested) {
          s.selectedPersonId = undefined
        } else {
          const exists = s.people.some(p => p.id === requested)
          s.selectedPersonId = exists ? requested : undefined
        }

        await ctx.store.setState(s)
        return s
      },

      upsertPerson: async (_: any, args: any, ctx: Context): Promise<PersonProfile> => {
        const input = args.person as any
        const id = String(input.id)
        const name = String(input.name)

        const s = await ctx.store.getState()
        const existing = s.people.find(p => p.id === id)

        const base: PersonProfile =
          existing ??
          ({
            id,
            name,
            allergies: [],
            supplements: [],
            weightLog: [],
            nutrientTargets: {},
            goals: [],
          } as any)

        const next: PersonProfile = { ...base, id, name }

        if (hasOwn(input, 'sex')) next.sex = input.sex == null ? undefined : String(input.sex)
        if (hasOwn(input, 'dateOfBirthISO')) next.dateOfBirthISO = input.dateOfBirthISO == null ? undefined : String(input.dateOfBirthISO)
        if (hasOwn(input, 'heightIn')) next.heightIn = input.heightIn == null ? undefined : Number(input.heightIn)
        if (hasOwn(input, 'currentWeightLb')) next.currentWeightLb = input.currentWeightLb == null ? undefined : Number(input.currentWeightLb)
        if (hasOwn(input, 'targetWeightLb')) next.targetWeightLb = input.targetWeightLb == null ? undefined : Number(input.targetWeightLb)
        if (hasOwn(input, 'activityLevel')) next.activityLevel = input.activityLevel == null ? undefined : String(input.activityLevel)

        if (hasOwn(input, 'dietPattern')) next.dietPattern = input.dietPattern == null ? undefined : String(input.dietPattern)
        if (hasOwn(input, 'dietNotes')) next.dietNotes = input.dietNotes == null ? undefined : String(input.dietNotes)

        if (hasOwn(input, 'allergies')) next.allergies = Array.isArray(input.allergies) ? input.allergies.map((x: any) => String(x)) : []
        if (hasOwn(input, 'supplements')) next.supplements = normalizeSupplementsInput(input.supplements)
        if (hasOwn(input, 'weightLog')) next.weightLog = normalizeWeightLogInput(input.weightLog)

        if (hasOwn(input, 'prePregnancy')) {
          next.prePregnancy =
            input.prePregnancy == null
              ? undefined
              : {
                  enabled: Boolean(input.prePregnancy.enabled),
                  startDateISO: input.prePregnancy.startDateISO == null ? undefined : String(input.prePregnancy.startDateISO),
                  notes: input.prePregnancy.notes == null ? undefined : String(input.prePregnancy.notes),
                }
        }

        if (hasOwn(input, 'pregnancy')) {
          next.pregnancy =
            input.pregnancy == null
              ? undefined
              : {
                  enabled: Boolean(input.pregnancy.enabled),
                  trimester: input.pregnancy.trimester ?? undefined,
                  dueDateISO: input.pregnancy.dueDateISO ?? undefined,
                  breastfeeding: input.pregnancy.breastfeeding ?? undefined,
                }
        }

        if (hasOwn(input, 'notes')) next.notes = input.notes == null ? undefined : String(input.notes)
        if (hasOwn(input, 'targetsGeneratedISO')) next.targetsGeneratedISO = input.targetsGeneratedISO == null ? undefined : String(input.targetsGeneratedISO)

        if (hasOwn(input, 'nutrientTargets')) {
          next.nutrientTargets = targetsRecordFromList(input.nutrientTargets ?? [])
        }

        if (hasOwn(input, 'goals')) {
          next.goals = normalizeGoalsAny(input.goals ?? [])
        }
        if (hasOwn(input, 'goalsGeneratedISO')) {
          next.goalsGeneratedISO = input.goalsGeneratedISO == null ? undefined : String(input.goalsGeneratedISO)
        }

        const exists = Boolean(existing)
        s.people = exists ? s.people.map(p => (p.id === id ? next : p)) : [...s.people, next]
        s.selectedPersonId = s.selectedPersonId ?? next.id

        await ctx.store.setState(s)
        return next
      },

      deletePerson: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const id = String(args.personId)
        const s = await ctx.store.getState()
        s.people = s.people.filter(p => p.id !== id)
        if (s.selectedPersonId === id) s.selectedPersonId = s.people[0]?.id
        await ctx.store.setState(s)
        return true
      },

      logWeight: async (_: any, args: any, ctx: Context): Promise<PersonProfile> => {
        const personId = String(args.personId)
        const dateISO = String(args.dateISO)
        const weightLb = Number(args.weightLb)

        if (!dateISO.trim() || !Number.isFinite(weightLb)) throw new Error('Invalid dateISO or weightLb.')

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const nextLog = [...(p.weightLog ?? []).filter(e => e.dateISO !== dateISO), { dateISO, weightLb }].sort((a, b) =>
          a.dateISO.localeCompare(b.dateISO),
        )

        const next: PersonProfile = { ...p, weightLog: nextLog, currentWeightLb: weightLb }
        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)
        return next
      },

      deleteWeightEntry: async (_: any, args: any, ctx: Context): Promise<PersonProfile> => {
        const personId = String(args.personId)
        const dateISO = String(args.dateISO)

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const nextLog = (p.weightLog ?? []).filter(e => e.dateISO !== dateISO)
        const next: PersonProfile = { ...p, weightLog: nextLog }
        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)
        return next
      },

      upsertSupplement: async (_: any, args: any, ctx: Context): Promise<PersonProfile> => {
        const personId = String(args.personId)
        const input = args.supplement as any

        const supp: Supplement = {
          id: String(input.id ?? '').trim() || crypto.randomUUID(),
          name: String(input.name ?? '').trim(),
          category: normalizeSupplementCategory(input.category),
          dose: input.dose == null ? undefined : Number(input.dose),
          unit: input.unit == null ? undefined : String(input.unit),
          schedule: input.schedule == null ? undefined : String(input.schedule),
          notes: input.notes == null ? undefined : String(input.notes),
        }

        if (!supp.name) throw new Error('Supplement name is required.')

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const existing = (p.supplements ?? []).some(x => x.id === supp.id)
        const nextSupps = existing
          ? (p.supplements ?? []).map(x => (x.id === supp.id ? supp : x))
          : [...(p.supplements ?? []), supp]

        const next: PersonProfile = { ...p, supplements: nextSupps }
        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)
        return next
      },

      deleteSupplement: async (_: any, args: any, ctx: Context): Promise<PersonProfile> => {
        const personId = String(args.personId)
        const supplementId = String(args.supplementId)

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const next: PersonProfile = { ...p, supplements: (p.supplements ?? []).filter(x => x.id !== supplementId) }
        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)
        return next
      },

      generateTargets: async (_: any, args: any, ctx: Context) => {
        const personId = String(args.personId)
        const overwrite = args.overwrite !== false
        const includeMicronutrients = Boolean(args.includeMicronutrients)

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const gen = generateBaselineTargets(p, { includeMicronutrients, now: new Date(), useGoalWeight: true })

        const nextTargets = { ...(p.nutrientTargets ?? {}) }
        for (const t of gen.targets) {
          const k = String(t.nutrientId)
          if (overwrite || nextTargets[k] == null) nextTargets[k] = t
        }

        // Sync macro goals to match new baseline targets without wiping other goals.
        const macroGoals = macroGoalsFromBaselineTargets(Object.values(nextTargets), { days: 7, source: 'baseline' })
        const mergedGoals = upsertGoalsBySignature({
          existing: p.goals ?? [],
          updates: macroGoals,
          overwriteExisting: overwrite,
        })

        const nowISO = new Date().toISOString()
        const next: PersonProfile = {
          ...p,
          nutrientTargets: nextTargets,
          targetsGeneratedISO: nowISO,
          goals: mergedGoals,
          goalsGeneratedISO: p.goalsGeneratedISO ?? nowISO,
        }

        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)

        return {
          person: next,
          generated: gen.targets,
          watchouts: gen.watchouts,
          notes: gen.notes,
          debug: gen.debug ?? null,
        }
      },

      generateGoals: async (_: any, args: any, ctx: Context) => {
        const personId = String(args.personId)
        const overwrite = args.overwrite !== false

        const s = await ctx.store.getState()
        const p = s.people.find(x => x.id === personId)
        if (!p) throw new Error('Person not found.')

        const baselineTargets = Object.values(p.nutrientTargets ?? {})
        const gen = generateDefaultGoals(p, { now: new Date(), baselineTargets, days: 7 })

        const nextGoals = overwrite
          ? gen.goals
          : upsertGoalsBySignature({ existing: p.goals ?? [], updates: gen.goals, overwriteExisting: false })

        const next: PersonProfile = {
          ...p,
          goals: nextGoals,
          goalsGeneratedISO: new Date().toISOString(),
        }

        s.people = s.people.map(x => (x.id === personId ? next : x))
        await ctx.store.setState(s)

        return {
          person: next,
          generated: gen.goals,
          notes: gen.notes,
          debug: gen.debug ?? null,
        }
      },

      upsertRecipe: async (_: any, args: any, ctx: Context): Promise<Recipe> => {
        const recipe = normalizeRecipeInput(args.recipe)

        if (!recipe.name.trim()) throw new Error('Recipe.name is required.')
        if (recipe.ingredients.length === 0) throw new Error('Recipe must have at least 1 ingredient.')
        if (!recipe.yield || !Number.isFinite(recipe.yield.servings) || recipe.yield.servings <= 0) {
          throw new Error('Recipe.yield.servings must be > 0.')
        }

        const s = await ctx.store.getState()
        const exists = s.recipes.some(r => r.id === recipe.id)
        s.recipes = exists ? s.recipes.map(r => (r.id === recipe.id ? recipe : r)) : [...s.recipes, recipe]

        await ctx.store.setState(s)
        return recipe
      },

      deleteRecipe: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const id = String(args.recipeId)
        const s = await ctx.store.getState()
        s.recipes = s.recipes.filter(r => r.id !== id)
        s.plan.days = s.plan.days.map(d => ({
          ...d,
          breakfastRecipeId: d.breakfastRecipeId === id ? undefined : d.breakfastRecipeId,
          lunchRecipeId: d.lunchRecipeId === id ? undefined : d.lunchRecipeId,
          dinnerRecipeId: d.dinnerRecipeId === id ? undefined : d.dinnerRecipeId,
          snackRecipeIds: d.snackRecipeIds.filter(x => x !== id),
        }))
        await ctx.store.setState(s)
        return true
      },

      setPlan: async (_: any, args: any, ctx: Context): Promise<WeekPlan> => {
        const plan = normalizeWeekPlanInput(args.plan)

        const s = await ctx.store.getState()
        s.plan = plan
        await ctx.store.setState(s)
        return plan
      },

      cacheFood: async (_: any, args: any, ctx: Context): Promise<FoodDetailsLite> => {
        const food = args.food as FoodDetailsLite
        await ctx.store.upsertFoodCache(food)
        return food
      },

      cacheFoodByFdcId: async (_: any, args: any, ctx: Context): Promise<FoodDetailsLite> => {
        const { apiKey } = await getFdcKey(ctx)
        const fdcId = Number(args.fdcId)

        const raw = await fdcGetFoodDetails({ apiKey, fdcId })
        const normalized = normalizeFoodDetails(raw)

        await ctx.store.upsertFoodCache(normalized)
        return normalized
      },

      // #region Household CRUD

      setShoppingPreferences: async (_: any, args: any, ctx: Context): Promise<ShoppingPreferences> => {
        const input = args.prefs as any
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const next = normalizeShoppingPreferences(input, h.vendors ?? [])
        s.household = { ...h, shoppingPreferences: next }

        await ctx.store.setState(s)
        return next
      },

      upsertVendor: async (_: any, args: any, ctx: Context): Promise<Vendor> => {
        const input = args.vendor as any
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const vendor: Vendor = {
          id: String(input.id),
          name: String(input.name),
          type: normalizeVendorType(input.type),
          notes: input.notes == null ? undefined : String(input.notes),
          availability: normalizeVendorAvailability(input.availability),
        }

        const exists = (h.vendors ?? []).some(v => v.id === vendor.id)
        const vendors = exists ? (h.vendors ?? []).map(v => (v.id === vendor.id ? vendor : v)) : [...(h.vendors ?? []), vendor]

        // Ensure priority list includes it
        const vp = h.shoppingPreferences?.vendorPriority ?? []
        const vendorPriority = vp.includes(vendor.id) ? vp : [...vp, vendor.id]

        s.household = {
          ...h,
          vendors,
          shoppingPreferences: { ...(h.shoppingPreferences ?? {}), vendorPriority },
        }

        await ctx.store.setState(s)
        return vendor
      },

      deleteVendor: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const vendorId = String(args.vendorId)
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const vendors = (h.vendors ?? []).filter(v => v.id !== vendorId)

        const removedProductIds = new Set((h.vendorProducts ?? []).filter(p => p.vendorId === vendorId).map(p => p.id))
        const vendorProducts = (h.vendorProducts ?? []).filter(p => p.vendorId !== vendorId)

        const sourcingRules = (h.sourcingRules ?? [])
          .map(r => ({
            ...r,
            options: (r.options ?? []).filter(o => !removedProductIds.has(o.vendorProductId)),
          }))
          .filter(r => (r.options ?? []).length > 0)

        const pantry = (h.pantry ?? []).map(pi =>
          pi.vendorProductId && removedProductIds.has(pi.vendorProductId) ? { ...pi, vendorProductId: undefined } : pi,
        )

        const vendorPriority = (h.shoppingPreferences?.vendorPriority ?? []).filter(id => id !== vendorId)

        s.household = {
          ...h,
          vendors,
          vendorProducts,
          sourcingRules,
          pantry,
          shoppingPreferences: { ...(h.shoppingPreferences ?? {}), vendorPriority },
        }

        await ctx.store.setState(s)
        return true
      },

      upsertVendorProduct: async (_: any, args: any, ctx: Context): Promise<VendorProduct> => {
        const input = args.product as any
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const vendorId = String(input.vendorId)
        const vendorExists = (h.vendors ?? []).some(v => v.id === vendorId)
        if (!vendorExists) throw new Error(`Vendor "${vendorId}" not found.`)

        const product: VendorProduct = {
          id: String(input.id),
          vendorId,
          name: String(input.name),
          packageSize: normalizeQuantity(input.packageSize),
          gramsPerPackage: input.gramsPerPackage == null ? undefined : Number(input.gramsPerPackage),
          tags: normalizeTags(input.tags),
          notes: input.notes == null ? undefined : String(input.notes),
        }

        const exists = (h.vendorProducts ?? []).some(p => p.id === product.id)
        const vendorProducts = exists
          ? (h.vendorProducts ?? []).map(p => (p.id === product.id ? product : p))
          : [...(h.vendorProducts ?? []), product]

        s.household = { ...h, vendorProducts }
        await ctx.store.setState(s)
        return product
      },

      deleteVendorProduct: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const productId = String(args.productId)
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const vendorProducts = (h.vendorProducts ?? []).filter(p => p.id !== productId)

        const sourcingRules = (h.sourcingRules ?? [])
          .map(r => ({
            ...r,
            options: (r.options ?? []).filter(o => o.vendorProductId !== productId),
          }))
          .filter(r => (r.options ?? []).length > 0)

        const pantry = (h.pantry ?? []).map(pi => (pi.vendorProductId === productId ? { ...pi, vendorProductId: undefined } : pi))

        s.household = { ...h, vendorProducts, sourcingRules, pantry }
        await ctx.store.setState(s)
        return true
      },

      upsertSourcingRule: async (_: any, args: any, ctx: Context): Promise<SourcingRule> => {
        const input = args.rule as any
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const id = String(input.id)
        const fdcId = Number(input.fdcId)
        if (!Number.isFinite(fdcId)) throw new Error('Invalid fdcId.')

        const optionsRaw = Array.isArray(input.options) ? input.options : []

        const options: SourcingRuleOptionNormalized[] = optionsRaw.map((o: any) => ({
          vendorProductId: String(o.vendorProductId),
          priority: o.priority == null ? undefined : Number(o.priority),
          gramsPerPackage: o.gramsPerPackage == null ? undefined : Number(o.gramsPerPackage),
        }))

        // Validate product ids exist
        const productIds = new Set((h.vendorProducts ?? []).map(p => p.id))
        for (const o of options) {
          if (!productIds.has(o.vendorProductId)) {
            throw new Error(`SourcingRule option references missing vendorProductId "${o.vendorProductId}".`)
          }
        }

        const rule: SourcingRule = {
          id,
          fdcId: Math.trunc(fdcId),
          options: options.map(o => ({
            vendorProductId: o.vendorProductId,
            priority: o.priority == null || !Number.isFinite(o.priority) ? undefined : Math.trunc(o.priority),
            gramsPerPackage: o.gramsPerPackage == null || !Number.isFinite(o.gramsPerPackage) ? undefined : o.gramsPerPackage,
          })),
          notes: input.notes == null ? undefined : String(input.notes),
        }

        const exists = (h.sourcingRules ?? []).some(r => r.id === rule.id)
        const sourcingRules = exists ? (h.sourcingRules ?? []).map(r => (r.id === rule.id ? rule : r)) : [...(h.sourcingRules ?? []), rule]

        s.household = { ...h, sourcingRules }
        await ctx.store.setState(s)
        return rule
      },

      deleteSourcingRule: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const ruleId = String(args.ruleId)
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const sourcingRules = (h.sourcingRules ?? []).filter(r => r.id !== ruleId)
        s.household = { ...h, sourcingRules }
        await ctx.store.setState(s)
        return true
      },

      upsertPantryItem: async (_: any, args: any, ctx: Context): Promise<PantryItem> => {
        const input = args.item as any
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const item: PantryItem = {
          id: String(input.id),
          name: String(input.name),
          fdcId: input.fdcId == null ? undefined : Number(input.fdcId),
          vendorProductId: input.vendorProductId == null ? undefined : String(input.vendorProductId),
          quantity: normalizeQuantity(input.quantity),
          grams: input.grams == null ? undefined : Number(input.grams),
          notes: input.notes == null ? undefined : String(input.notes),
        }

        if (item.vendorProductId) {
          const exists = (h.vendorProducts ?? []).some(p => p.id === item.vendorProductId)
          if (!exists) throw new Error(`PantryItem vendorProductId "${item.vendorProductId}" not found.`)
        }

        const exists = (h.pantry ?? []).some(p => p.id === item.id)
        const pantry = exists ? (h.pantry ?? []).map(p => (p.id === item.id ? item : p)) : [...(h.pantry ?? []), item]

        s.household = { ...h, pantry }
        await ctx.store.setState(s)
        return item
      },

      deletePantryItem: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const itemId = String(args.itemId)
        const s = await ctx.store.getState()
        const h = requireHousehold(s)

        const pantry = (h.pantry ?? []).filter(p => p.id !== itemId)
        s.household = { ...h, pantry }
        await ctx.store.setState(s)
        return true
      },

      // #endregion

      setGroceryLineStatus: async (_: any, args: any, ctx: Context): Promise<boolean> => {
        const key = String(args.key)
        const status = normalizeGroceryLineStatus(args.status)

        const s = await ctx.store.getState()
        s.grocery = s.grocery ?? { lineStatusByKey: {} }

        const next = { ...(s.grocery.lineStatusByKey ?? {}) }

        // Default is "need"; don't store that to reduce noise.
        next[key] = status

        s.grocery.lineStatusByKey = next
        await ctx.store.setState(s)
        return true
      },

      clearGroceryLineStatuses: async (_: any, __: any, ctx: Context): Promise<boolean> => {
        const s = await ctx.store.getState()
        s.grocery = { lineStatusByKey: {} }
        await ctx.store.setState(s)
        return true
      },

      resetAll: async (_: any, __: any, ctx: Context): Promise<AppState> => {
        return ctx.store.reset()
      },
    },
  },
})
