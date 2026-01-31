// FoodData Central helpers.
// Node 22 has fetch built-in.

export type FdcDataType = 'Branded' | 'Foundation' | 'Survey (FNDDS)' | 'SR Legacy'

export type FoodSearchItem = {
  fdcId: number
  description: string
  dataType?: string
  brandOwner?: string
  publicationDate?: string
}

const BASE = 'https://api.nal.usda.gov/fdc/v1'

function requireKey(apiKey?: string): string {
  const key = (apiKey ?? '').trim()
  if (!key) throw new Error('Missing FoodData Central API key. Set FDC_API_KEY or call setApiKey(apiKey).')
  return key
}

export async function fdcSearchFoods(args: {
  apiKey?: string
  query: string
  includeBranded?: boolean
  pageSize?: number
  pageNumber?: number
}): Promise<FoodSearchItem[]> {
  const key = requireKey(args.apiKey)
  const u = new URL(`${BASE}/foods/search`)
  u.searchParams.set('api_key', key)
  u.searchParams.set('query', args.query)
  u.searchParams.set('pageSize', String(args.pageSize ?? 25))
  if (args.pageNumber != null) u.searchParams.set('pageNumber', String(args.pageNumber))

  const dataTypes: FdcDataType[] = args.includeBranded
    ? ['Foundation', 'SR Legacy', 'Survey (FNDDS)', 'Branded']
    : ['Foundation', 'SR Legacy', 'Survey (FNDDS)']

  for (const dt of dataTypes) u.searchParams.append('dataType', dt)

  const res = await fetch(u.toString(), { headers: { 'Accept': 'application/json' } })
  if (!res.ok) throw new Error(`FDC search failed (${res.status}): ${await res.text()}`)
  const json: any = await res.json()
  return Array.isArray(json?.foods) ? (json.foods as FoodSearchItem[]) : []
}

export async function fdcGetFoodDetails(args: { apiKey?: string; fdcId: number }): Promise<any> {
  const key = requireKey(args.apiKey)
  const u = new URL(`${BASE}/food/${args.fdcId}`)
  u.searchParams.set('api_key', key)
  u.searchParams.set('format', 'full')

  const res = await fetch(u.toString(), { headers: { 'Accept': 'application/json' } })
  if (!res.ok) throw new Error(`FDC food failed (${res.status}): ${await res.text()}`)
  return res.json()
}
