import type {
  NutrientAmount,
  PersonProfile,
  SupplementProduct,
  WeekPlan,
  DayPlan,
  Recipe,
  RecipeNutritionCacheEntry,
} from "../types.js";
import { parseISODateToUTCDate, addDaysUTC, formatUTCDateISO } from "./date.js";
import { createNutrientVector, addScaledNutrients, nutrientVectorToList } from "./vector.js";
import { mergeFoodGroups, type FoodGroupAmount } from "./foodGroups.js";
import { computeSupplementIntakesForDay } from "./supplements.js";
import { TRACKED_NUTRIENT_IDS_PHASE1 } from "./nutrientCatalog.js";

export type MealAnalysis = {
  slot: string;
  recipeId?: string;
  recipeName?: string;
  servingsConsumed: number;
  nutrients: NutrientAmount[];
  foodGroups: FoodGroupAmount[];
  warnings: string[];
};

export type DayAnalysis = {
  dayIndex: number;
  dateISO: string;
  meals: MealAnalysis[];
  supplements: {
    productId: string;
    productName: string;
    doseMultiplier: number;
    defaultDose: { amount: number; unit: string };
    nutrients: NutrientAmount[];
    warnings: string[];
  }[];
  totalNutrients: NutrientAmount[];
  totalFoodGroups: FoodGroupAmount[];
  warnings: string[];
};

export type GoalCoverage = {
  nutrientId: number;
  name: string;
  unitName: string;
  targetDaily: number;
  targetWeekly: number;
  actualDailyAvg: number;
  actualWeekly: number;
  pctOfTarget: number;
  status: "below" | "within" | "above";
  warnings: string[];
};

export type PersonPlanAnalysis = {
  personId: string;
  personName: string;
  dayAnalyses: DayAnalysis[];
  weekTotals: NutrientAmount[];
  weekFoodGroups: FoodGroupAmount[];
  goalCoverage: GoalCoverage[];
  warnings: string[];
};

export type PlanAnalysis = {
  planId: string;
  startDateISO: string;
  days: number;
  generatedISO: string;
  people: PersonPlanAnalysis[];
  warnings: string[];
};

function pickNutrients(list: NutrientAmount[], ids: number[]): NutrientAmount[] {
  const set = new Set(ids);
  return list.filter((n) => set.has(n.nutrientId));
}

function unionTrackedIdsForPerson(person: PersonProfile, includeAll: boolean): number[] {
  if (includeAll) return [];
  const ids = new Set<number>(TRACKED_NUTRIENT_IDS_PHASE1);
  // Include person target nutrients too
  for (const key of Object.keys(person.nutrientTargets ?? {})) {
    const id = Number(key);
    if (Number.isFinite(id)) ids.add(id);
  }
  return Array.from(ids.values());
}

function findAmount(list: NutrientAmount[], nutrientId: number): NutrientAmount | undefined {
  return list.find((n) => n.nutrientId === nutrientId);
}

function computeGoalCoverageForPerson(args: {
  person: PersonProfile;
  weekTotals: NutrientAmount[];
  days: number;
}): GoalCoverage[] {
  const { person, weekTotals, days } = args;
  const coverages: GoalCoverage[] = [];

  const targets = person.nutrientTargets ?? {};
  for (const [k, t] of Object.entries(targets)) {
    const nutrientId = Number(k);
    if (!Number.isFinite(nutrientId)) continue;

    const warnings: string[] = [];
    const targetDaily = Number(t.daily);
    const targetWeekly = t.weeklyOverride !== undefined ? Number(t.weeklyOverride) : targetDaily * days;

    const actual = findAmount(weekTotals, nutrientId);
    const actualWeekly = actual ? Number(actual.amount) : 0;

    if (!actual) {
      warnings.push(`No reported nutrientId=${nutrientId} present in computed totals (may be missing in FDC data).`);
    }

    const actualDailyAvg = days > 0 ? actualWeekly / days : 0;

    const pct = targetWeekly > 0 ? actualWeekly / targetWeekly : 0;
    let status: GoalCoverage["status"] = "within";
    if (pct < 0.9) status = "below";
    if (pct > 1.1) status = "above";

    coverages.push({
      nutrientId,
      name: actual?.name ?? t.name ?? `Nutrient ${nutrientId}`,
      unitName: actual?.unitName ?? t.unitName ?? "",
      targetDaily,
      targetWeekly,
      actualDailyAvg,
      actualWeekly,
      pctOfTarget: pct,
      status,
      warnings,
    });
  }

  return coverages.sort((a, b) => a.nutrientId - b.nutrientId);
}

export function analyzePlan(args: {
  plan: WeekPlan;
  recipesById: Record<string, Recipe>;
  recipeNutritionById: Record<string, RecipeNutritionCacheEntry>;
  people: PersonProfile[];
  supplementProducts: SupplementProduct[];
  includeAllNutrients?: boolean;
  generatedISO: string;
}): PlanAnalysis {
  const { plan, recipeNutritionById, people, supplementProducts, includeAllNutrients = false, generatedISO } = args;

  const warnings: string[] = [];
  const startDateISO = plan.startDateISO;
  const start = parseISODateToUTCDate(startDateISO);
  if (!start) warnings.push(`Plan startDateISO "${startDateISO}" is invalid. Day dates may be wrong.`);

  const productsById: Record<string, SupplementProduct> = {};
  for (const p of supplementProducts) productsById[p.id] = p;

  const days = Array.isArray(plan.days) ? plan.days.length : 0;

  const peopleAnalyses: PersonPlanAnalysis[] = people.map((person) => {
    const personWarnings: string[] = [];
    const dayAnalyses: DayAnalysis[] = [];

    const trackedIds = unionTrackedIdsForPerson(person, includeAllNutrients);

    // We'll aggregate week totals via a vector
    const weekVec = createNutrientVector();
    let weekFoodGroups: FoodGroupAmount[] = [];

    for (let dayIndex = 0; dayIndex < days; dayIndex++) {
      const dayPlan: DayPlan = plan.days[dayIndex];
      const date = start ? addDaysUTC(start, dayIndex) : undefined;
      const dateISO = date ? formatUTCDateISO(date) : `${startDateISO}+${dayIndex}`;

      const dayWarnings: string[] = [];
      const dayVec = createNutrientVector();
      let dayFoodGroups: FoodGroupAmount[] = [];

      const meals: MealAnalysis[] = [];

      const addRecipeServing = (slot: string, recipeId?: string) => {
        const mWarnings: string[] = [];
        if (!recipeId) {
          meals.push({
            slot,
            servingsConsumed: 0,
            nutrients: [],
            foodGroups: [],
            warnings: [],
          });
          return;
        }

        const rn = recipeNutritionById[recipeId];
        if (!rn) {
          mWarnings.push(`Missing recipe nutrition cache for recipeId="${recipeId}".`);
          meals.push({
            slot,
            recipeId,
            servingsConsumed: 1,
            nutrients: [],
            foodGroups: [],
            warnings: mWarnings,
          });
          dayWarnings.push(...mWarnings);
          return;
        }

        // One serving per person per scheduled recipe (portion plan v0 skipped)
        addScaledNutrients(dayVec, rn.perServingNutrients, 1, dayWarnings);
        dayFoodGroups = mergeFoodGroups(dayFoodGroups, rn.foodGroupsPerServing ?? []);

        meals.push({
          slot,
          recipeId,
          recipeName: rn.recipeName,
          servingsConsumed: 1,
          nutrients: includeAllNutrients ? rn.perServingNutrients : pickNutrients(rn.perServingNutrients, trackedIds),
          foodGroups: rn.foodGroupsPerServing ?? [],
          warnings: rn.warnings ?? [],
        });
      };

      addRecipeServing("breakfast", dayPlan.breakfastRecipeId);
      addRecipeServing("lunch", dayPlan.lunchRecipeId);
      addRecipeServing("dinner", dayPlan.dinnerRecipeId);

      const snacks = Array.isArray(dayPlan.snackRecipeIds) ? dayPlan.snackRecipeIds : [];
      for (let i = 0; i < snacks.length; i++) addRecipeServing(`snack_${i + 1}`, snacks[i]);

      // Supplements
      const { intakes, warnings: suppWarnings } = computeSupplementIntakesForDay({
        person,
        productsById,
        dayDateISO: dateISO,
        planStartDateISO: startDateISO,
      });
      if (suppWarnings.length) dayWarnings.push(...suppWarnings);

      for (const intake of intakes) {
        addScaledNutrients(dayVec, intake.nutrients, 1, dayWarnings);
      }

      const dayTotalsAll = nutrientVectorToList(dayVec);
      const dayTotals = includeAllNutrients ? dayTotalsAll : pickNutrients(dayTotalsAll, trackedIds);

      // Add to week
      addScaledNutrients(weekVec, dayTotalsAll, 1, personWarnings);
      weekFoodGroups = mergeFoodGroups(weekFoodGroups, dayFoodGroups);

      dayAnalyses.push({
        dayIndex,
        dateISO,
        meals,
        supplements: intakes.map((x) => ({
          productId: x.productId,
          productName: x.productName,
          doseMultiplier: x.doseMultiplier,
          defaultDose: x.defaultDose,
          nutrients: includeAllNutrients ? x.nutrients : pickNutrients(x.nutrients, trackedIds),
          warnings: x.warnings ?? [],
        })),
        totalNutrients: dayTotals,
        totalFoodGroups: dayFoodGroups,
        warnings: dayWarnings,
      });
    }

    const weekTotalsAll = nutrientVectorToList(weekVec);
    const weekTotals = includeAllNutrients ? weekTotalsAll : pickNutrients(weekTotalsAll, unionTrackedIdsForPerson(person, includeAllNutrients) || []);

    const goalCoverage = computeGoalCoverageForPerson({ person, weekTotals: weekTotalsAll, days });

    // Legacy supplements warning (if present)
    const legacySupps = person.supplements ?? [];
    if ((person.supplementPlan?.items?.length ?? 0) > 0 && legacySupps.length > 0) {
      personWarnings.push(
        `Person "${person.name}" has legacy supplements as well as structured supplementPlan. Legacy supplements are ignored in math.`
      );
    } else if ((person.supplementPlan?.items?.length ?? 0) === 0 && legacySupps.length > 0) {
      personWarnings.push(
        `Person "${person.name}" has only legacy supplements. Add a structured supplementPlan to include supplements in math.`
      );
    }

    return {
      personId: person.id,
      personName: person.name,
      dayAnalyses,
      weekTotals,
      weekFoodGroups,
      goalCoverage,
      warnings: personWarnings,
    };
  });

  return {
    planId: plan.id,
    startDateISO: plan.startDateISO,
    days,
    generatedISO,
    people: peopleAnalyses,
    warnings,
  };
}
