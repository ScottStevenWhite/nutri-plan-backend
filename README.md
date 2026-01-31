# nutri-plan-backend

Local-only GraphQL backend for the Nutri Plan frontend.

## What this backend does (strong opinion)

- **Persist** meal plans + people + targets in a local SQLite DB (Prisma).
- **Proxy FoodData Central (FDC)** so the browser never needs the API key.
- Keep the DB schema stable by storing **one JSON AppState row** (plus small Setting rows).
  - Normalize later only if/when the model stabilizes.

## Seeded defaults: Scott + Ashley

This backend is intentionally “family-only”. On first run (and via migration), it seeds two default people:

- **Scott White** (male)
- **Ashley White** (female)

It also seeds:
- “mostly vegan” diet pattern + notes
- “trying to conceive” mode enabled (pre-pregnancy support mode)
- baseline macro targets (calories/protein/fiber)

## Setup

```bash
cp .env.example .env
# optionally set FDC_API_KEY in .env (recommended so browser never needs it)

npm install
npx prisma generate
npx prisma db push
npm run dev
````

GraphQL endpoint (GraphiQL enabled):

* [http://localhost:4000/graphql](http://localhost:4000/graphql)

## FDC API key handling

Key resolution order:

1. `.env` -> `FDC_API_KEY` (preferred)
2. DB Setting -> `FDC_API_KEY` (set via `setApiKey` mutation)
3. none

There is also a `fdcStatus` query that reports `{ hasApiKey, source }`.

## Energy normalization (important)

USDA Foundation Foods often uses energy nutrient IDs **2047/2048** instead of “Energy” **1008**.
To keep the frontend sane, backend normalization ensures **nutrientId 1008 (kcal)** exists in cached food nutrients when possible.

## Key operations

### Queries

* `appState`
* `fdcStatus`
* `fdcSearchFoods`
* `fdcGetFoodDetails`

### Mutations (core)

* `upsertPerson` (now patch-friendly: most fields optional)
* `selectPerson`
* `logWeight`, `deleteWeightEntry`
* `upsertSupplement`, `deleteSupplement`
* `generateTargets(personId, overwrite, includeMicronutrients)`
  Generates baseline macro targets:

  * Calories: maintenance at **goal weight** (Mifflin–St Jeor * activity factor)
  * Small kcal nudges if weight trend is flat/gaining/dropping too fast (when weight log exists)
  * Protein: scaled by activity; pregnancy + vegan-ish buffer
  * Fiber: sex baseline and 14g/1000kcal; pregnancy floor applied

### Mutations (existing)

* `upsertRecipe`, `deleteRecipe`
* `setPlan`
* `cacheFood`, `cacheFoodByFdcId`
* `resetAll`

## Frontend integration notes

* People now include:

  * `dietPattern`, `dietNotes`
  * `allergies[]`
  * `supplements[]`
  * `weightLog[]`
  * `prePregnancy`
  * computed `watchouts[]` hints for UI

* Implement “Generate targets” button by calling `generateTargets`.

* Implement pregnancy toggle + trimester selector by editing `person.pregnancy`.

## Development

```bash
npm run dev
```

If you ever want to fully reseed defaults:

* Call `resetAll` mutation (will restore Scott + Ashley + baseline targets).

