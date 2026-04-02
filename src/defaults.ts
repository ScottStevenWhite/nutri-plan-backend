import type { AppState, DayPlan, PersonProfile, WeekPlan } from './types.js'
import { generateBaselineTargets } from './targets.js'
import { defaultHousehold } from './household.js'
import { generateDefaultGoals } from './goals.js'
import { randomUUID } from 'node:crypto'

export const STATE_VERSION = 4

export const SCOTT_ID = 'scott-white'
export const ASHLEY_ID = 'ashley-white'

export function todayISO(): string {
  const d = new Date()
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function uid(): string {
  return randomUUID()
}

function emptyWeek(): WeekPlan {
  const blankDay: DayPlan = { snackRecipeIds: [] }
  return {
    id: uid(),
    name: 'This Week',
    startDateISO: todayISO(),
    days: Array.from({ length: 7 }, () => ({ ...blankDay })),
  }
}

export function emptyState(): AppState {
  return {
    version: STATE_VERSION,
    apiKey: '',
    selectedPersonId: undefined,
    people: [],
    recipes: [],
    plan: emptyWeek(),
    foodCache: {},
    household: defaultHousehold(),
    grocery: { lineStatusByKey: {} },
  }
}

function targetsToRecord(list: ReturnType<typeof generateBaselineTargets>['targets']) {
  const out: Record<string, any> = {}
  for (const t of list ?? []) out[String(t.nutrientId)] = t
  return out
}

export function defaultPeople(now = new Date()): PersonProfile[] {
  const today = todayISO()

  const scottBase: PersonProfile = {
    id: SCOTT_ID,
    name: 'Scott White',
    sex: 'male',
    dateOfBirthISO: '1988-09-15',
    heightIn: 68,
    currentWeightLb: 185,
    targetWeightLb: 155,
    activityLevel: 'light',
    dietPattern: 'mostlyVegan',
    dietNotes: 'Mostly vegan. Exceptions: honey, occasional eggs and dairy (low frequency).',
    allergies: [],
    supplements: [
      { id: 'creatine', name: 'Creatine', category: 'supplement', notes: 'Set your dose + schedule.' },
      { id: 'ashwagandha', name: 'Ashwagandha', category: 'supplement', notes: 'Set your dose + schedule.' },
      { id: 'tadalafil', name: 'Tadalafil', category: 'medication', notes: 'As prescribed. Track dose if you want.' },
    ],
    weightLog: [{ dateISO: today, weightLb: 185 }],
    prePregnancy: { enabled: true, startDateISO: today, notes: 'Trying to conceive (support mode; no pregnancy calorie bump).' },
    pregnancy: { enabled: false },
    nutrientTargets: {},
    goals: [],
    notes: '',
  }

  const ashleyBase: PersonProfile = {
    id: ASHLEY_ID,
    name: 'Ashley White',
    sex: 'female',
    dateOfBirthISO: '1995-01-19',
    heightIn: 64,
    currentWeightLb: 135,
    targetWeightLb: 120,
    activityLevel: 'light',
    dietPattern: 'mostlyVegan',
    dietNotes: 'Mostly vegan. Exceptions: honey, occasional eggs and dairy (low frequency).',
    allergies: [],
    supplements: [
      { id: 'prenatal', name: 'Prenatal vitamin', category: 'vitamin', notes: 'Track brand + dose if desired.' },
      { id: 'creatine', name: 'Creatine', category: 'supplement', notes: 'Set your dose + schedule.' },
      { id: 'ashwagandha', name: 'Ashwagandha', category: 'supplement', notes: 'Set your dose + schedule.' },
    ],
    weightLog: [{ dateISO: today, weightLb: 135 }],
    prePregnancy: { enabled: true, startDateISO: today, notes: 'Trying to conceive (support mode; no pregnancy calorie bump).' },
    pregnancy: { enabled: false, trimester: undefined },
    nutrientTargets: {},
    goals: [],
    notes: '',
  }

  const scottGen = generateBaselineTargets(scottBase, { now })
  const ashleyGen = generateBaselineTargets(ashleyBase, { now })

  scottBase.nutrientTargets = targetsToRecord(scottGen.targets)
  scottBase.targetsGeneratedISO = now.toISOString()

  ashleyBase.nutrientTargets = targetsToRecord(ashleyGen.targets)
  ashleyBase.targetsGeneratedISO = now.toISOString()

  // New: goals (planner contract)
  const scottGoals = generateDefaultGoals(scottBase, { now, baselineTargets: scottGen.targets, days: 7 })
  scottBase.goals = scottGoals.goals
  scottBase.goalsGeneratedISO = now.toISOString()

  const ashleyGoals = generateDefaultGoals(ashleyBase, { now, baselineTargets: ashleyGen.targets, days: 7 })
  ashleyBase.goals = ashleyGoals.goals
  ashleyBase.goalsGeneratedISO = now.toISOString()

  return [scottBase, ashleyBase]
}

export function defaultState(): AppState {
  const s = emptyState()
  const people = defaultPeople(new Date())
  s.people = people
  s.selectedPersonId = people[0]?.id
  return s
}
