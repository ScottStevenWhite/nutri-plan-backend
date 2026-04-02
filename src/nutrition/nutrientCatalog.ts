// These USDA nutrient IDs are widely used in FoodData Central analysis tooling and examples.
// (Energy 1008, Protein 1003, Fat 1004, Carbs 1005, Fiber 1079, etc.)
export const NUTRIENT_IDS = {
  energy: 1008,
  protein: 1003,
  fat: 1004,
  carbohydrate: 1005,
  fiber: 1079,
  sugar: 2000,

  calcium: 1087,
  iron: 1089,
  magnesium: 1090,
  potassium: 1092,
  sodium: 1093,
  zinc: 1095,

  vitamin_a: 1106, // Vitamin A (commonly RAE)
  vitamin_c: 1162,
  vitamin_d: 1114,
  folate: 1177,
  vitamin_b12: 1178,
  choline: 1180,
} as const;

export const TRACKED_NUTRIENT_IDS_PHASE1: number[] = [
  NUTRIENT_IDS.energy,
  NUTRIENT_IDS.protein,
  NUTRIENT_IDS.fat,
  NUTRIENT_IDS.carbohydrate,
  NUTRIENT_IDS.fiber,
  NUTRIENT_IDS.sugar,

  NUTRIENT_IDS.calcium,
  NUTRIENT_IDS.iron,
  NUTRIENT_IDS.magnesium,
  NUTRIENT_IDS.potassium,
  NUTRIENT_IDS.sodium,
  NUTRIENT_IDS.zinc,

  NUTRIENT_IDS.vitamin_a,
  NUTRIENT_IDS.vitamin_c,
  NUTRIENT_IDS.vitamin_d,
  NUTRIENT_IDS.folate,
  NUTRIENT_IDS.vitamin_b12,
  NUTRIENT_IDS.choline,
];
