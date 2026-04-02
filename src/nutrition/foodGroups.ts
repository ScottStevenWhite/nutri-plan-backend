import type { FoodDetailsLite } from "../types.js";

export type FoodGroupId =
  | "vegetables"
  | "fruits"
  | "legumes"
  | "whole_grains"
  | "refined_grains"
  | "nuts_seeds"
  | "oils_fats"
  | "dairy"
  | "eggs"
  | "meat"
  | "fish"
  | "beverages"
  | "sweets"
  | "other";

export type FoodGroup = {
  id: FoodGroupId;
  name: string;
  gramsPerServing?: number;
};

export const FOOD_GROUPS: FoodGroup[] = [
  { id: "vegetables", name: "Vegetables", gramsPerServing: 75 },
  { id: "fruits", name: "Fruits", gramsPerServing: 150 },
  { id: "legumes", name: "Legumes", gramsPerServing: 90 },
  { id: "whole_grains", name: "Whole grains", gramsPerServing: 40 },
  { id: "refined_grains", name: "Refined grains", gramsPerServing: 40 },
  { id: "nuts_seeds", name: "Nuts & seeds", gramsPerServing: 30 },
  { id: "oils_fats", name: "Oils & fats", gramsPerServing: 14 },
  { id: "dairy", name: "Dairy", gramsPerServing: 240 },
  { id: "eggs", name: "Eggs", gramsPerServing: 50 },
  { id: "meat", name: "Meat", gramsPerServing: 85 },
  { id: "fish", name: "Fish", gramsPerServing: 85 },
  { id: "beverages", name: "Beverages", gramsPerServing: 240 },
  { id: "sweets", name: "Sweets", gramsPerServing: 30 },
  { id: "other", name: "Other" },
];

export type FoodGroupAmount = {
  id: FoodGroupId;
  name: string;
  grams: number;
  servings?: number;
};

function groupMeta(id: FoodGroupId): FoodGroup {
  return FOOD_GROUPS.find((g) => g.id === id) ?? { id, name: id };
}

export function classifyFoodGroup(food: FoodDetailsLite): FoodGroupId {
  const cat = String(food.foodCategory ?? "").toLowerCase();
  const desc = String(food.description ?? "").toLowerCase();
  const text = `${cat} ${desc}`;

  const has = (...kw: string[]) => kw.some((k) => text.includes(k));

  // Specific protein-ish
  if (has("fish", "salmon", "tuna", "cod", "sardine", "seafood", "shrimp")) return "fish";
  if (has("beef", "pork", "chicken", "turkey", "meat", "lamb", "bacon", "sausage", "ham")) return "meat";
  if (has("egg")) return "eggs";
  if (has("milk", "yogurt", "cheese", "dairy", "whey", "casein")) return "dairy";

  // Plant groups
  if (has("vegetable", "greens", "spinach", "kale", "broccoli", "cauliflower", "pepper", "onion", "garlic", "tomato"))
    return "vegetables";
  if (has("fruit", "berries", "strawberry", "blueberry", "banana", "apple", "orange", "grape", "mango", "pineapple"))
    return "fruits";
  if (has("legume", "lentil", "chickpea", "bean", "edamame", "tofu", "tempeh", "pea", "hummus"))
    return "legumes";
  if (has("nut", "almond", "walnut", "cashew", "pecan", "pistachio", "seed", "chia", "flax", "sesame", "hemp"))
    return "nuts_seeds";
  if (has("oil", "olive", "avocado oil", "canola", "sunflower oil", "fat", "butter", "ghee"))
    return "oils_fats";

  // Grains
  if (has("oat", "quinoa", "brown rice", "whole wheat", "wholegrain", "whole grain", "barley", "buckwheat"))
    return "whole_grains";
  if (has("bread", "pasta", "white rice", "flour", "tortilla", "cereal", "cracker", "grain")) return "refined_grains";

  // Other buckets
  if (has("beverage", "drink", "coffee", "tea", "juice", "soda")) return "beverages";
  if (has("sugar", "candy", "dessert", "cookie", "cake", "chocolate", "syrup", "honey")) return "sweets";

  return "other";
}

export function addFoodGroupAmount(
  list: FoodGroupAmount[],
  id: FoodGroupId,
  grams: number
): FoodGroupAmount[] {
  const meta = groupMeta(id);
  const idx = list.findIndex((x) => x.id === id);
  if (idx === -1) {
    const servings = meta.gramsPerServing ? grams / meta.gramsPerServing : undefined;
    return [...list, { id, name: meta.name, grams, servings }];
  }
  const next = [...list];
  next[idx] = {
    ...next[idx],
    grams: next[idx].grams + grams,
    servings: meta.gramsPerServing ? (next[idx].grams + grams) / meta.gramsPerServing : next[idx].servings,
  };
  return next;
}

export function mergeFoodGroups(a: FoodGroupAmount[], b: FoodGroupAmount[]): FoodGroupAmount[] {
  let out = [...a];
  for (const item of b) out = addFoodGroupAmount(out, item.id, item.grams);
  return out.sort((x, y) => x.id.localeCompare(y.id));
}

export function scaleFoodGroups(list: FoodGroupAmount[], factor: number): FoodGroupAmount[] {
  if (!Number.isFinite(factor)) return list.map((x) => ({ ...x }));
  return list.map((x) => ({
    ...x,
    grams: x.grams * factor,
    servings: x.servings === undefined ? undefined : x.servings * factor,
  }));
}
