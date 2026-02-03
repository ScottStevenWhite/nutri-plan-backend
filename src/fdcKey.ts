import { StateStore } from './store.js'

export type FdcKeySource = 'env' | 'db' | 'none'

const SETTINGS_KEY_FDC = 'FDC_API_KEY'

export async function resolveFdcApiKey(
  envKey: string | undefined,
  store: StateStore,
): Promise<{ apiKey?: string; source: FdcKeySource }> {
  const env = (envKey ?? '').trim()
  if (env) return { apiKey: env, source: 'env' }

  const fromDb = (await store.getSetting(SETTINGS_KEY_FDC))?.trim()
  if (fromDb) return { apiKey: fromDb, source: 'db' }

  return { apiKey: undefined, source: 'none' }
}
