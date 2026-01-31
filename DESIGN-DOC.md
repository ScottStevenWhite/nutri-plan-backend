# Nutri Plan Backend Design Doc v0

## Household-first meal planning with sourcing, prep, and supplements

### Status

* **Audience:** Backend + frontend devs
* **Scope:** Backend data model + GraphQL contract + computation pipeline
* **Not doing yet:** Full DRIs, perfect cooking yield/retention, price scraping, barcode/UPC

---

## 1) Goals and non-goals

### Goals (what “done” looks like)

For Scott + Ashley, for a given week:

1. Produce a **Plan Bundle**:

   * 7 breakfasts, 7 lunches, 7 dinners (+ snacks)
   * suggested **portion multipliers per person**
   * nutrition analysis vs targets (deficits highlighted, not hidden)

2. Produce a **Sourced Grocery List**:

   * aggregated quantities
   * subtract pantry “already have”
   * vendor-aware line items and where to buy them:

     * Azure Standard (bulk/staples)
     * Carmel farmer’s market (produce/seasonal)
     * Grocery stores (Kroger, The Fresh Market, Niemann Harvest Market)

3. Produce a **Meal Prep Plan**:

   * prep tasks scheduled (e.g., Sunday prep + midweek top-up)
   * uses available equipment
   * prep tasks reference recipes/components so cooking later is faster

4. Treat **supplements/meds** as planned consumables:

   * track schedule + compliance
   * optionally contribute nutrients to totals (prenatal, etc.)

### Non-goals (for now)

* “I ate this at 12:17pm” logging
* Real-time pricing, web scraping store inventories
* Lab-grade nutrition accuracy (yield/retention factors)
* Multi-tenant auth

---

## 2) Core idea: Plan Bundle is the unit of work

A “week plan” alone isn’t enough. The backend should be able to generate and/or persist a **bundle**:

**PlanBundle**

* `weekPlan` (meals assigned)
* `portionPlan` (per-person scaling suggestions)
* `groceryList` (sourced + checkable)
* `prepPlan` (tasks, equipment)
* `analysis` (nutrition summary + warnings)

The UI can still treat `weekPlan` as primary, but backend should produce the full bundle.

---

## 3) Data model: what we store vs derive

### Strong opinion: store user-controlled state, derive computed artifacts

* **Store:** people, recipes, pantry inventory, equipment list, vendor catalog (or mappings), preferences, supplement plans, plan selection.
* **Derive:** nutrient totals, grocery aggregation, prep task suggestions, vendor “best match” recommendations.

### Storage strategy

You’re already using “single AppState JSON row”. Keep that for user state **until it becomes painful**.

But vendor catalogs can get large. Two options:

**Option A (fast iteration):** store vendor catalog + mappings inside AppState JSON
**Option B (scales better):** store vendor catalog + product search tables in Prisma models, keep mappings + chosen items in AppState

I recommend **B** once you import Azure Standard catalogs (they’ll explode the JSON row and cause big writes).

---

## 4) New backend concepts

### 4.1 Household profile (shared resources)

Add a `household` object to AppState:

**Household**

* `equipment: KitchenEquipment[]`
* `vendors: Vendor[]` (logical vendors; catalog may be elsewhere)
* `shoppingPreferences: ShoppingPreferences`
* `pantry: PantryItem[]`

**KitchenEquipment**

* `id`, `name`
* `capabilities[]` (e.g., `blend`, `bake`, `pressureCook`, `airFry`, `stovetop`, `grill`)
* `notes`

**ShoppingPreferences**

* vendor priority order
* max store runs/week (e.g., 1)
* preferred “prep day” (e.g., Sunday)
* “Azure staples”: prefer Azure for dry goods, etc.

### 4.2 Vendor, product, and mapping

We need two layers:

**Vendor** (source)

* `id` (`azure-standard`, `carmel-farmers-market`, `kroger`, `fresh-market`, `niemann-harvest`)
* `type` (`delivery`, `market`, `grocery`)
* `availability` rules

  * farmers market: `daysOfWeek`, `seasonMonths`
  * azure: `orderCutoffDay`, `deliveryWindow` (you’ll define)
* `notes`

**VendorProduct** (an actual purchasable item)

* `id`, `vendorId`
* `name`
* `packageSize` (amount + unit)
* optional: `price`, `url`, `department`
* optional: `tags` (`staple`, `produce`, `frozen`, etc.)

**Food↔Product mapping**
Because recipes are based on FDC foods (nutrients), but shopping uses products.

Create a mapping table (or AppState array) like:

**SourcingRule**

* `id`
* `fdcId` (or “canonical ingredient id”, see below)
* `productOptions: { vendorProductId, gramsPerPackage?, priority }[]`
* notes

If you don’t want to bind to FDC IDs (because FDC search choices change), introduce a stable concept:

**CanonicalIngredient**

* `id` (e.g. `rolled-oats`, `tofu-firm`, `blueberries`)
* `name`
* `defaultFdcId` (optional)
* used by recipes and sourcing

That’s cleaner long-term, but you can start with FDC IDs.

### 4.3 Pantry inventory

**PantryItem**

* `id`
* `linkedVendorProductId?` or `fdcId?` or plain `name`
* `quantity` + `unit`
* optional: `expiresISO`
* optional: `notes`

Important: pantry is “available supply” to subtract from grocery needs.

### 4.4 Recipe upgrades (prep + equipment + steps)

Your current Recipe is ingredient grams only. To get prep plans and equipment usage, add:

**Recipe**

* `steps: RecipeStep[]`
* `prepSteps: RecipeStep[]` (optional; can be merged into `steps` with a flag)
* `requiredEquipmentIds: string[]`
* `yieldServings?: number` (or `defaultServings=2`)
* `active?: boolean` (so you can hide “not using anymore” recipes)

**RecipeStep**

* `id`
* `text`
* `minutes?: number`
* `equipmentIds?: string[]`
* `dependsOnStepIds?: string[]` (optional, advanced)

### 4.5 Supplements as consumables

You already have `supplements[]` but they don’t affect totals yet.

Split definition vs schedule:

**SupplementProduct**

* `id`, `name`, `category`
* optional: `nutrientsPerDose: NutrientAmount[]` (prenatal etc.)
* optional: `notes`

**SupplementPlanItem**

* `productId`
* `dose`
* `unit`
* `schedule` (simple strings at first: `daily`, `mon/wed/fri`, etc.)
* `enabled`

In AppState you can keep it flattened if you want, but conceptually this separation matters.

---

## 5) The “portion problem” (don’t dodge it)

If the plan is one set of recipes, but two people have different calorie targets, you need a way to represent:

* same recipe
* different amounts eaten

### Minimal viable solution (recommended)

Keep WeekPlan as-is (recipe IDs), but backend returns a **portion suggestion** object:

**PortionPlan (derived)**

* per `dayIndex` + `mealSlot` + `personId`:

  * `multiplier` (e.g. Scott 1.15x, Ashley 0.85x)

This avoids a massive frontend refactor early while enabling accurate analysis + grocery math.

Later you can persist this if you want the user to override.

---

## 6) Computation pipeline

### 6.1 Recipe nutrition

Already:

* ingredient grams * (food per100g) sum

Add:

* optional recipe-level “servings”
* compute “per serving” nutrients so portion scaling is sane

**Compute**

* `recipeTotalNutrients`
* `recipePerServingNutrients = total / servings`

### 6.2 Plan totals (per person)

Inputs:

* `weekPlan` recipe ids
* `portionPlan` multipliers
* `supplementPlan` schedule → nutrient contributions
* `targets` (existing)

Outputs:

* per person:

  * per day totals
  * per week totals
  * deficits/overages vs targets

### 6.3 Scoring function (used by planner)

This matters because it drives plan generation.

Strong opinion: **deficits should be penalized much harder than overages** for most nutrients (especially protein/fiber/micronutrients). Calories are special: over target consistently is bad.

A pragmatic scoring approach:

* For each nutrient target:

  * deficit penalty: `(max(0, target - actual) / target)^2 * weight`
  * over penalty: `(max(0, actual - target) / target) * smallerWeight`
* Calories get a tighter band (e.g., 95–105% weekly)
* Add penalties:

  * too many unique ingredients (shopping complexity)
  * too many unique recipes (prep complexity)
  * equipment conflicts (if you model schedule)
* Add bonuses:

  * uses pantry items
  * respects vendor preference

---

## 7) Plan generation strategy

You’re tempted to jump to “optimizer picks all meals perfectly.” Don’t. Start with a **heuristic generator** that works with small recipe sets.

### Inputs

* eligible recipes filtered by:

  * meal tag (breakfast/lunch/dinner/snack)
  * diet pattern (mostly vegan)
  * equipment available
  * “active” recipes only
* person targets (generated + user overrides)
* constraints:

  * variety (max repeats)
  * time/prep budget (simple at first)
  * sourcing preferences (Azure vs stores)

### Outputs

* `ProposedWeekPlan`
* `PortionPlan` suggestion
* `Analysis` + warnings

### Algorithm v0 (works now)

1. Start with a blank week.
2. For each meal slot (e.g., breakfast):

   * score each candidate recipe by “how much it fixes current deficits”
   * pick best, with repeat penalties
3. After full week, run local improvements:

   * try swapping one meal for another if score improves
4. Compute portion multipliers:

   * scale per person to align weekly calories first
   * then re-score and adjust if protein/fiber deficits appear

This is not “perfect,” but it will produce plausible plans quickly.

### Algorithm v1 (later)

Move to a real constraint solver (ILP/CP-SAT) *only after*:

* you have enough recipes and accurate per-serving nutrition
* you can define hard constraints clearly

---

## 8) Grocery list generation

This becomes deterministic and reliable if you do it right.

### Steps

1. Expand week plan → list of (recipeId, servings/person multiplier)
2. Convert to ingredient demand:

   * sum grams per `fdcId` (or canonical ingredient)
3. Subtract pantry:

   * pantry item conversions are hard; start by subtracting only when you have a direct match
4. Source selection:

   * use `SourcingRule` to map ingredient → vendor products
   * choose based on vendor priority + availability
5. Convert grams needed → packages to buy

   * round up packages
   * track “leftover grams” (useful for pantry after purchase)

### Output structure

**GroceryList**

* grouped by `vendorId`
* lines with:

  * `ingredientName`
  * `neededGrams`
  * `chosenVendorProduct`
  * `packagesToBuy`
  * `status`: `need | have | bought | skip`

Also generate a “Procurement plan”:

* Azure order list (with cutoff date you define)
* farmer’s market list (Saturday run)
* Kroger run list

---

## 9) Meal prep plan generation

You don’t need fancy modeling to get value.

### v0: Template-based prep

Given the week’s recipes:

* detect repeated ingredients/components:

  * chopped onions/peppers
  * cooked rice/quinoa
  * roasted veg tray
  * sauces/dressings
* produce a list of prep tasks
* attach required equipment

**PrepTask**

* title
* steps
* equipmentIds
* time estimate (optional)
* “used by” recipes

Schedule:

* default to `Sunday prep`
* optional midweek “top up” if tasks exceed threshold

### v1: Component graph (later)

Introduce “prep components” that recipes can reference explicitly. Powerful, but more schema and UI.

---

## 10) GraphQL API changes (proposed)

You can keep `appState` as your primary query, but for these features you’ll want some targeted operations.

### New Queries

* `planBundle(planId: ID!): PlanBundle!` (derived view)
* `planAnalysis(planId: ID!, personIds: [ID!]): PlanAnalysis!`
* `groceryList(planId: ID!): GroceryList!`
* `prepPlan(planId: ID!): PrepPlan!`
* `vendors: [Vendor!]!`
* `vendorProducts(vendorId: ID!, query: String): [VendorProduct!]!`

### New Mutations

* `upsertHousehold(household: HouseholdInput!): Household!`
* `upsertVendor(...)`
* `upsertVendorProduct(...)` / `importVendorCatalog(...)`
* `upsertSourcingRule(...)`
* `upsertPantryItem(...)`
* `setGroceryLineStatus(listId, lineId, status)`
* `generateGroceryList(planId): GroceryList!`
* `generatePrepPlan(planId): PrepPlan!`
* `generatePlanProposal(options): PlanBundlePreview!`
* `applyPlanProposal(previewId or payload): PlanBundle!`

Strong opinion: **do not** make `generatePlanProposal` automatically overwrite their plan. Make it a preview + apply. You’ll want trust and control here.

---

## 11) Backend module layout (recommended)

Add a `src/planner/` directory and keep it clean:

* `src/planner/calc.ts` — nutrient math (recipes, days, weeks)
* `src/planner/score.ts` — scoring function
* `src/planner/generatePlan.ts` — plan generation heuristic
* `src/planner/grocery.ts` — grocery aggregation + sourcing
* `src/planner/prep.ts` — prep task generation
* `src/planner/types.ts` — internal types for proposals/results

GraphQL resolvers should be thin wrappers around these modules.

---

## 12) Phased implementation plan

### Phase 1: Make grocery lists real

* Add `household` with vendors + pantry + sourcing rules
* Add `generateGroceryList(planId)`
* Add check-off state
* No plan generation yet—just make the existing plan produce a killer grocery list

### Phase 2: Make prep plans useful

* Add recipe steps + equipment requirements
* Add `generatePrepPlan(planId)`

### Phase 3: Add “plan proposal” generator

* Start with breakfast only or 3-day plan to prove it works
* Then full week
* Return `portionPlan` suggestions + analysis

### Phase 4: Supplements contribute to totals

* Add nutrient contributions per supplement (starting with prenatal)
* Apply schedule to daily/weekly totals
* Add “supplement checklist” view (frontend)

---

## 13) Risks / wrong turns to avoid

1. **Trying to solve the full optimizer too early.**
   You’ll burn time and still not have good results because your recipe library + nutrient mapping won’t be mature.

2. **Not modeling portions at all.**
   That guarantees bad per-person accuracy.

3. **Treating vendor sourcing as “just a label.”**
   If Azure vs farmer’s market vs Kroger doesn’t affect quantities and shopping runs, it won’t feel real.

4. **Letting the planner overwrite user choices silently.**
   This app is plan-first; the user must stay in control.

---


