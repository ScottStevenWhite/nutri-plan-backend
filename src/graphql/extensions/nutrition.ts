import type { YogaInitialContext } from "graphql-yoga";
import { getPlanAnalysis, getRecipeNutrition } from "../../planner/nutrition.js";

export const nutritionTypeDefs = /* GraphQL */ `
  type FoodGroupTotal {
    id: ID!
    name: String!
    grams: Float!
    servings: Float
  }

  type RecipeNutrition {
    recipeId: ID!
    recipeName: String!
    servings: Int!

    totalNutrients: [NutrientAmount!]!
    perServingNutrients: [NutrientAmount!]!

    foodGroupsTotal: [FoodGroupTotal!]!
    foodGroupsPerServing: [FoodGroupTotal!]!

    ingredientCoveragePct: Float!
    computedAtISO: String!
    recipeHash: String!
    warnings: [String!]!
  }

  type MealAnalysis {
    slot: String!
    recipeId: ID
    recipeName: String
    servingsConsumed: Float!
    nutrients: [NutrientAmount!]!
    foodGroups: [FoodGroupTotal!]!
    warnings: [String!]!
  }

  type DayAnalysis {
    dayIndex: Int!
    dateISO: String!
    meals: [MealAnalysis!]!
    supplements: [SupplementIntake!]!
    totalNutrients: [NutrientAmount!]!
    totalFoodGroups: [FoodGroupTotal!]!
    warnings: [String!]!
  }

  type GoalCoverage {
    nutrientId: Int!
    name: String!
    unitName: String!
    targetDaily: Float!
    targetWeekly: Float!
    actualDailyAvg: Float!
    actualWeekly: Float!
    pctOfTarget: Float!
    status: String!
    warnings: [String!]!
  }

  type PersonPlanAnalysis {
    personId: ID!
    personName: String!
    dayAnalyses: [DayAnalysis!]!
    weekTotals: [NutrientAmount!]!
    weekFoodGroups: [FoodGroupTotal!]!
    goalCoverage: [GoalCoverage!]!
    warnings: [String!]!
  }

  type PlanAnalysis {
    planId: ID!
    startDateISO: String!
    days: Int!
    generatedISO: String!
    people: [PersonPlanAnalysis!]!
    warnings: [String!]!
  }

  extend type Query {
    recipeNutrition(recipeId: ID!): RecipeNutrition!
    planAnalysis(planId: ID, personIds: [ID!], includeAllNutrients: Boolean = false): PlanAnalysis!
  }
`;

export const nutritionResolvers = {
  Query: {
    recipeNutrition: async (_: unknown, args: { recipeId: string }, ctx: YogaInitialContext) => {
      return getRecipeNutrition({ store: ctx.store, recipeId: args.recipeId, envFdcApiKey: process.env.FDC_API_KEY });
    },
    planAnalysis: async (
      _: unknown,
      args: { planId?: string; personIds?: string[]; includeAllNutrients?: boolean },
      ctx: YogaInitialContext
    ) => {
      return getPlanAnalysis({
        store: ctx.store,
        envFdcApiKey: process.env.FDC_API_KEY,
        planId: args.planId,
        personIds: args.personIds,
        includeAllNutrients: args.includeAllNutrients ?? false,
      });
    },
  },
};
