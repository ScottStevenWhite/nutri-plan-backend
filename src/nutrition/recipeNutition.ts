import { createHash } from "node:crypto";
import type { FoodDetailsLite, NutrientAmount } from "../types.js";
import { toGrams } from "../units.js";
import { classifyFoodGroup, addFoodGroupAmount, scaleFoodGroups, type FoodGroupAmount } from "./foodGroups.js";
import { createNutrientVector, addScaledNutrients, nutrientVectorToList, scaleNutrientList } from "./vector.js";

export type RecipeNutritionComputed = {
  recipeId: string;
  recipeName: string;
  servings: number;

  totalNutrients: NutrientAmount[];
  perServingNutrients: NutrientAmount[];

  foodGroupsTotal: FoodGroupAmount[];
  foodGroupsPerServing: FoodGroupAmount[];

  ingredientCoveragePct: number;
  computedAtISO: string;
  recipeHash: string;
  warnings: string[];
};

function safeNumber(x: unknown): number | undefined {
  const n = Number(x);
  return Number.isFinite(n) ? n : undefined;
}

export function getRecipeServings(recipe: any): number {
  const candidates = [
    safeNumber(recipe?.servings),
    safeNumber(recipe?.yieldServings),
    safeNumber(recipe?.yield?.servings),
    safeNumber(recipe?.makesServings),
  ].filter((n): n is number => typeof n === "number");

  const s = candidates[0];
  return s && s > 0 ? Math.round(s) : 2;
}

function ingredientGrams(ing: any): number | undefined {
  const direct = safeNumber(ing?.grams);
  if (direct !== undefined && direct > 0) return direct;

  const q = ing?.quantity;
  if (!q) return undefined;
  const g = toGrams(q);
  return g !== undefined && g > 0 ? g : undefined;
}

export function hashRecipeForNutrition(recipe: any): string {
  const servings = getRecipeServings(recipe);
  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  const normalized = ingredients.map((ing: any) => ({
    fdcId: Number(ing?.fdcId) || null,
    grams: ingredientGrams(ing) ?? null,
  }));
  const payload = {
    id: String(recipe?.id ?? ""),
    name: String(recipe?.name ?? ""),
    servings,
    ingredients: normalized,
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function computeRecipeNutrition(
  recipe: any,
  foodsByFdcId: Record<string, FoodDetailsLite>,
  computedAtISO: string
): RecipeNutritionComputed {
  const warnings: string[] = [];
  const recipeId = String(recipe?.id ?? "");
  const recipeName = String(recipe?.name ?? "Untitled Recipe");
  const servings = getRecipeServings(recipe);

  const vec = createNutrientVector();
  let fg: FoodGroupAmount[] = [];

  const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
  let totalGrams = 0;
  let coveredGrams = 0;

  for (const ing of ingredients) {
    const fdcId = Number(ing?.fdcId);
    if (!Number.isFinite(fdcId)) {
      warnings.push(`Ingredient missing fdcId in recipe "${recipeName}".`);
      continue;
    }

    const grams = ingredientGrams(ing);
    if (grams === undefined) {
      warnings.push(`Ingredient fdcId=${fdcId} missing grams/quantity in recipe "${recipeName}".`);
      continue;
    }

    totalGrams += grams;

    const food = foodsByFdcId[String(fdcId)];
    if (!food) {
      warnings.push(`Missing food details in cache for fdcId=${fdcId} (recipe "${recipeName}").`);
      continue;
    }

    coveredGrams += grams;

    // Nutrients are per 100g. Scale by grams/100.
    addScaledNutrients(vec, food.foodNutrients ?? [], grams / 100, warnings);

    // Food group grams (simple, heuristic)
    const group = classifyFoodGroup(food);
    fg = addFoodGroupAmount(fg, group, grams);
  }

  const ingredientCoveragePct = totalGrams > 0 ? coveredGrams / totalGrams : 0;
  if (totalGrams === 0) warnings.push(`Recipe "${recipeName}" has 0g total ingredient mass (cannot compute nutrition).`);
  if (ingredientCoveragePct < 0.999 && totalGrams > 0) {
    warnings.push(
      `Recipe "${recipeName}" nutrition coverage is ${(ingredientCoveragePct * 100).toFixed(
        1
      )}% by ingredient weight. Some ingredients were skipped.`
    );
  }

  if (!Number.isFinite(servings) || servings <= 0) {
    warnings.push(`Recipe "${recipeName}" servings is invalid; defaulting to 2.`);
  }

  const totalNutrients = nutrientVectorToList(vec);
  const perServingNutrients = scaleNutrientList(totalNutrients, 1 / servings);

  const foodGroupsTotal = fg.sort((a, b) => a.id.localeCompare(b.id));
  const foodGroupsPerServing = scaleFoodGroups(foodGroupsTotal, 1 / servings);

  return {
    recipeId,
    recipeName,
    servings,
    totalNutrients,
    perServingNutrients,
    foodGroupsTotal,
    foodGroupsPerServing,
    ingredientCoveragePct,
    computedAtISO,
    recipeHash: hashRecipeForNutrition(recipe),
    warnings,
  };
}
