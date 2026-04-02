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

/**
 * -----------------------------
 * Recipe Model (robust, v1)
 * -----------------------------
 * Strong opinions baked in:
 * - Capabilities > equipment IDs (authoring is much easier)
 * - Yield is mandatory (planner needs "per serving" math)
 * - Steps exist even if minimal (prep plans + import pipeline)
 */

export type IngredientHeatLevel = 'none' | 'low' | 'medium' | 'high' | 'unknown'

export type IngredientPrep = {
  method?: string // "roasted", "boiled", "steamed", "raw", ...
  heatLevel?: IngredientHeatLevel
  minutes?: number
  yieldFactor?: number // cookedWeight / rawWeight (future)
  retentionProfileId?: string // future hook (nutrient retention)
  notes?: string
}

export type Ingredient = {
  id: Id
  fdcId: number
  description: string
  grams: number

  // organization + future-proofing
  groupId?: Id
  canonicalId?: string

  // UX + planning
  optional?: boolean
  notes?: string
  prep?: IngredientPrep
}

export type RecipeTag = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export type RecipeIngredientGroup = {
  id: Id
  name: string
  sortOrder: number
  notes?: string
}

export type RecipeStep = {
  id: Id
  sortOrder: number
  text: string

  minutes?: number
  requiresCapabilities: string[]
  ingredientIds: Id[]
  tags: string[]
  notes?: string
}

export type RecipeTimeEstimate = {
  prepMinutes?: number
  cookMinutes?: number
  totalMinutes?: number
  activeMinutes?: number
  passiveMinutes?: number
  notes?: string
}

export type RecipeSource = {
  url?: string
  title?: string
  author?: string
  siteName?: string
  importedAtISO?: string
  notes?: string
}

export type RecipeExperience = {
  cuisines: string[]
  flavors: string[]
  textures: string[]
  temperature?: string // "hot", "cold", "room", etc (freeform)
  tags: string[] // freeform (e.g. "comfort", "light", "crunchy")
  notes?: string
}

export type RecipeYield = {
  servings: number
  servingName?: string // "serving", "bowl", "smoothie", etc
  totalQuantity?: Quantity // optional: recipe yields X g/ml/count
  isEstimated: boolean
  notes?: string
}

export type Recipe = {
  id: Id
  name: string
  description?: string

  tags: RecipeTag[]          // meal slot eligibility (canonical)
  labels: string[]           // freeform metadata tags ("smoothie", "high-protein", "quick", ...)

  active: boolean
  createdISO?: string
  updatedISO?: string

  variantOfId?: Id
  variantLabel?: string

  requiredCapabilities: string[]
  time?: RecipeTimeEstimate
  yield: RecipeYield

  ingredientGroups: RecipeIngredientGroup[]
  ingredients: Ingredient[]
  steps: RecipeStep[]

  experience?: RecipeExperience
  nutritionTags: string[]    // freeform planner hints ("high_fiber", "iron_rich", ...)

  notes?: string
  source?: RecipeSource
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

/**
 * -----------------------------
 * Goals Model (planner contract)
 * -----------------------------
 */
export type GoalPeriod = 'daily' | 'weekly'
export type GoalEnforcement = 'daily_strict' | 'weekly_total' | 'weekly_average' | 'hybrid'

export type Goal = {
  id: Id
  type: GoalType
  key: string // e.g. "nutrient:1003", "foodGroup:legumes", "supplement:creatine"

  name: string
  unit: string

  period: GoalPeriod
  enforcement: GoalEnforcement

  min?: number
  target?: number
  max?: number

  // For weekly/hybrid goals: optional per-day floor (planner uses this)
  dailyFloor?: number

  hardMin: boolean
  hardMax: boolean

  weight: number
  tolerancePct?: number

  enabled: boolean

  source?: string // "baseline", "blueprint", "user", etc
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

  // Legacy (still used by current UI + baseline generation)
  nutrientTargets: Record<string, NutrientTarget>

  // New planner contract
  goals: Goal[]
  goalsGeneratedISO?: string
}

/**
 * Household + sourcing model (Phase 1)
 */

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

  // NEW-ish (already present)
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

export type Id = string;
export type ISODate = string;
export type ISODateTime = string;

export type NutritionMode =
  | 'standard'
  | 'longevity_focus'
  | 'fertility_focus'
  | 'performance_focus'
  | 'weight_loss'
  | 'custom';

export type DietaryPattern =
  | 'omnivore'
  | 'pescatarian'
  | 'vegetarian'
  | 'vegan'
  | 'flexitarian'
  | 'mediterranean'
  | 'keto'
  | 'custom';

export type FoodPreference = 'likes' | 'neutral' | 'dislikes' | 'avoid';
export type GoalType = 'macro' | 'micro' | 'behavior' | 'recipe' | 'custom' | 'nutrient' | 'foodGroup' | 'supplement' | 'other';
export type Severity = 'info' | 'warn' | 'error';

export type Unit = 'g' | 'kg' | 'lb' | 'oz' | 'ml' | 'l' | 'count';

export type Quantity = {
  amount: number;
  unit: Unit;
};

export type NutrientAmount = {
  nutrientId: number;
  name: string;
  unitName: string;
  amount: number;
};

// Used for SupplementProduct default dose (unit is free text: "g", "mg", "capsule", etc)
export type SupplementDose = {
  amount: number;
  unit: string;
};

export type SupplementTimingRules = {
  takeWithFood?: boolean;
  takeWithFat?: boolean;
  preferredMealSlots?: string[];
  avoidMealSlots?: string[];
  notes?: string;
};

export type SupplementProduct = {
  id: Id;
  name: string;
  category: SupplementCategory;
  defaultDose: SupplementDose;

  // Per 1 defaultDose
  nutrientsPerDose: NutrientAmount[];

  // Safety: max number of default doses per day (simple model)
  maxDosesPerDay?: number;

  timing?: SupplementTimingRules;
  notes?: string;
};

export type SupplementScheduleType = 'daily' | 'daysOfWeek' | 'interval' | 'asNeeded';

export type SupplementPlanItem = {
  id: Id;
  productId: Id;

  enabled: boolean;

  // Multiplier of product.defaultDose. e.g., 1 = one default dose, 0.5 = half, 2 = double.
  dose: number;

  scheduleType: SupplementScheduleType;

  // scheduleType === 'daysOfWeek': 0=Sun..6=Sat
  daysOfWeek?: number[];

  // scheduleType === 'interval': take every N days
  intervalDays?: number;
  startDateISO?: ISODate;

  // Optional rough timing
  mealSlot?: string;

  notes?: string;
};

export type SupplementPlan = {
  items: SupplementPlanItem[];
};

export type FoodDetailsLite = {
  fdcId: number;
  description: string;
  dataType?: string;
  brandOwner?: string;
  servingSize?: number;
  servingSizeUnit?: string;

  // Helpful for food grouping and display
  foodCategory?: string;

  // Nutrients are per 100g in FoodData Central datasets
  foodNutrients: NutrientAmount[];

  // Cache metadata
  lastFetchedISO: ISODateTime;
};

export type FoodSearchHit = {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  score: number;
};

export type DietaryConstraint = {
  id: Id;
  name: string;
  severity: Severity;
  notes?: string;
};

export type PreferenceItem = {
  foodName: string;
  preference: FoodPreference;
};

export type NutrientTarget = {
  nutrientId: number;
  name: string;
  unitName: string;
  daily: number;
  weeklyOverride?: number;
};

export type SupplementCategory = 'supplement' | 'vitamin' | 'medication' | 'other';

// Legacy supplement model (kept for backward compatibility)
export type Supplement = {
  id: Id;
  name: string;
  category: SupplementCategory;

  // free-form (legacy)
  dose?: number;
  unit?: string;
  schedule?: string;
  notes?: string;
};

export type PersonProfile = {
  id: Id;
  name: string;

  age?: number;
  sex?: 'male' | 'female' | 'other';
  heightCm?: number;
  weightKg?: number;
  activityLevel?: 'sedentary' | 'light' | 'moderate' | 'active';

  dietaryPattern: DietaryPattern;
  nutritionMode: NutritionMode;

  constraints: DietaryConstraint[];
  preferences: PreferenceItem[];

  // Targets are keyed by nutrientId string
  nutrientTargets: Record<string, NutrientTarget>;

  // Legacy (kept)
  supplements: Supplement[];

  // New structured plan
  supplementPlan: SupplementPlan;
};

export type Vendor = {
  id: Id;
  name: string;
  enabled: boolean;
};

export type VendorProduct = {
  id: Id;
  vendorId: Id;
  name: string;
  price?: number;
  size?: string;
  notes?: string;
};

export type Household = {
  vendors: Vendor[];
  vendorProducts: VendorProduct[];

  // Existing
  equipment: EquipmentItem[];

  // New: supplement catalog shared by household
  supplementProducts: SupplementProduct[];
};

export type EquipmentItem = {
  id: Id;
  name: string;
  enabled: boolean;
};

export type RecipeTag = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'high_protein' | 'high_fiber' | 'quick';

export type RecipeIngredient = {
  id: Id;
  name: string;
  fdcId: number;

  // Preferred field in recipes: exact grams
  grams?: number;

  // Back-compat
  quantity?: Quantity;

  notes?: string;
};

export type Recipe = {
  id: Id;
  name: string;
  tags: RecipeTag[];
  ingredients: RecipeIngredient[];
  notes?: string;

  // Servings (if you changed this model in the previous pass, the nutrition code also checks yieldServings/yield.servings)
  servings?: number;
};

export type DayPlan = {
  breakfastRecipeId?: Id;
  lunchRecipeId?: Id;
  dinnerRecipeId?: Id;
  snackRecipeIds: Id[];
};

export type WeekPlan = {
  id: Id;
  name: string;
  startDateISO: ISODate;
  days: DayPlan[];
};

export type AppState = {
  version: number;

  people: PersonProfile[];
  household: Household;

  recipes: Recipe[];
  weekPlans: WeekPlan[];

  // Derived: loaded by store when requested
  foodCache?: FoodDetailsLite[];
};

export type RecipeNutritionCacheEntry = {
  recipeId: Id;
  recipeName: string;
  servings: number;

  totalNutrients: NutrientAmount[];
  perServingNutrients: NutrientAmount[];

  foodGroupsTotal: any[];
  foodGroupsPerServing: any[];

  ingredientCoveragePct: number;
  computedAtISO: ISODateTime;
  recipeHash: string;
  warnings: string[];
};

