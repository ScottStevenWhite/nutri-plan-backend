import type { AppState, FoodDetailsLite, RecipeNutritionCacheEntry, WeekPlan } from "../types.js";
import { resolveFdcApiKey } from "../fdcKey.js";
import { fdcGetFoodsDetails } from "../fdc.js";
import { normalizeFoodDetails } from "../normalize.js";
import type { StateStore } from "../store.js";
import { computeRecipeNutrition, hashRecipeForNutrition, type RecipeNutritionComputed } from "../nutrition/recipeNutrition.js";
import { analyzePlan, type PlanAnalysis } from "../nutrition/planAnalysis.js";

function nowISO(): string {
  return new Date().toISOString();
}

function daysBetweenISO(aISO: string, bISO: string): number | undefined {
  const a = Date.parse(aISO);
  const b = Date.parse(bISO);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  const ms = b - a;
  return ms / (24 * 60 * 60 * 1000);
}

function isCacheStale(entry: RecipeNutritionCacheEntry, now: string, maxAgeDays: number): boolean {
  const d = daysBetweenISO(entry.computedAtISO, now);
  if (d === undefined) return true;
  return d > maxAgeDays;
}

function uniqueNumbers(xs: number[]): number[] {
  return Array.from(new Set(xs.filter((n) => Number.isFinite(n))));
}

export async function ensureFoodsCached(args: {
  store: StateStore;
  fdcApiKey: string;
  fdcIds: number[];
}): Promise<Record<string, FoodDetailsLite>> {
  const { store, fdcApiKey } = args;
  const fdcIds = uniqueNumbers(args.fdcIds);

  const existing = await store.getFoodCacheByIds(fdcIds);
  const missing = fdcIds.filter((id) => !existing[String(id)]);

  if (missing.length === 0) return existing;

  // Bulk fetch in chunks via /foods endpoint
  const foodsRaw = await fdcGetFoodsDetails({ apiKey: fdcApiKey, fdcIds: missing });
  const normalized: FoodDetailsLite[] = [];

  for (const raw of foodsRaw) {
    const norm = normalizeFoodDetails(raw);
    if (norm) normalized.push(norm);
  }

  await store.upsertManyFoodCache(normalized);

  // Return merged map
  const merged = { ...existing };
  for (const f of normalized) merged[String(f.fdcId)] = f;

  return merged;
}

export async function ensureRecipeNutritionCached(args: {
  store: StateStore;
  recipe: any;
  foodsByFdcId: Record<string, FoodDetailsLite>;
  cacheMaxAgeDays?: number;
}): Promise<RecipeNutritionCacheEntry> {
  const { store, recipe, foodsByFdcId, cacheMaxAgeDays = 365 } = args;

  const recipeId = String(recipe?.id ?? "");
  const recipeHash = hashRecipeForNutrition(recipe);
  const now = nowISO();

  const cached = await store.getRecipeNutritionCache(recipeId);
  if (cached && cached.recipeHash === recipeHash && !isCacheStale(cached, now, cacheMaxAgeDays)) {
    return cached;
  }

  const computed: RecipeNutritionComputed = computeRecipeNutrition(recipe, foodsByFdcId, now);
  const entry: RecipeNutritionCacheEntry = {
    recipeId: computed.recipeId,
    recipeName: computed.recipeName,
    servings: computed.servings,
    totalNutrients: computed.totalNutrients,
    perServingNutrients: computed.perServingNutrients,
    foodGroupsTotal: computed.foodGroupsTotal,
    foodGroupsPerServing: computed.foodGroupsPerServing,
    ingredientCoveragePct: computed.ingredientCoveragePct,
    computedAtISO: computed.computedAtISO,
    recipeHash: computed.recipeHash,
    warnings: computed.warnings,
  };

  await store.upsertRecipeNutritionCache(entry);
  return entry;
}

export async function getRecipeNutrition(args: { store: StateStore; recipeId: string; envFdcApiKey?: string }) {
  const { store, recipeId, envFdcApiKey } = args;

  const state = await store.getState({ includeFoodCache: false });
  const recipe = state.recipes.find((r) => r.id === recipeId);
  if (!recipe) throw new Error(`Recipe not found: ${recipeId}`);

  const apiKey = await resolveFdcApiKey(envFdcApiKey, store);
  if (!apiKey) throw new Error("Missing FDC API key (set FDC_API_KEY env var or save in settings).");

  const fdcIds: number[] = (recipe.ingredients ?? []).map((i: any) => Number(i?.fdcId)).filter((n) => Number.isFinite(n));
  const foodsByFdcId = await ensureFoodsCached({ store, fdcApiKey: apiKey, fdcIds });

  return ensureRecipeNutritionCached({ store, recipe, foodsByFdcId });
}

export async function getPlanAnalysis(args: {
  store: StateStore;
  envFdcApiKey?: string;
  planId?: string;
  personIds?: string[];
  includeAllNutrients?: boolean;
}): Promise<PlanAnalysis> {
  const { store, envFdcApiKey, planId, personIds, includeAllNutrients = false } = args;

  const state = await store.getState({ includeFoodCache: false });

  const plan: WeekPlan | undefined =
    (planId ? state.weekPlans.find((p) => p.id === planId) : undefined) ?? state.weekPlans[0];

  if (!plan) throw new Error("No week plan found.");

  const apiKey = await resolveFdcApiKey(envFdcApiKey, store);
  if (!apiKey) throw new Error("Missing FDC API key (set FDC_API_KEY env var or save in settings).");

  // Collect all recipes used in the plan
  const recipeIds = new Set<string>();
  for (const day of plan.days ?? []) {
    if (day.breakfastRecipeId) recipeIds.add(day.breakfastRecipeId);
    if (day.lunchRecipeId) recipeIds.add(day.lunchRecipeId);
    if (day.dinnerRecipeId) recipeIds.add(day.dinnerRecipeId);
    for (const s of day.snackRecipeIds ?? []) recipeIds.add(s);
  }

  const recipes = state.recipes.filter((r) => recipeIds.has(r.id));

  // Collect all ingredient fdcIds
  const fdcIds: number[] = [];
  for (const r of recipes) {
    for (const ing of r.ingredients ?? []) {
      const id = Number((ing as any)?.fdcId);
      if (Number.isFinite(id)) fdcIds.push(id);
    }
  }

  const foodsByFdcId = await ensureFoodsCached({ store, fdcApiKey: apiKey, fdcIds });

  // Ensure recipe caches
  const recipeNutritionById: Record<string, RecipeNutritionCacheEntry> = {};
  for (const r of recipes) {
    recipeNutritionById[r.id] = await ensureRecipeNutritionCached({ store, recipe: r, foodsByFdcId });
  }

  // People selection
  const people = personIds?.length ? state.people.filter((p) => personIds.includes(p.id)) : state.people;

  return analyzePlan({
    plan,
    recipesById: Object.fromEntries(state.recipes.map((r) => [r.id, r])),
    recipeNutritionById,
    people,
    supplementProducts: state.household.supplementProducts ?? [],
    includeAllNutrients,
    generatedISO: new Date().toISOString(),
  });
}
