import { PrismaClient } from '@prisma/client'
import type { AppState } from './types'
import { defaultState } from './defaults'
import { migrateState } from './migrate'

const STATE_ID = 1

export class StateStore {
  constructor(private prisma: PrismaClient) {}

  async getState(): Promise<AppState> {
    const row = await this.prisma.appState.findUnique({ where: { id: STATE_ID } })
    if (!row) {
      const state = defaultState()
      await this.prisma.appState.create({ data: { id: STATE_ID, json: JSON.stringify(state) } })
      return state
    }

    try {
      const parsed = JSON.parse(row.json)
      const { state, changed } = migrateState(parsed)

      if (changed) {
        await this.prisma.appState.update({
          where: { id: STATE_ID },
          data: { json: JSON.stringify(state) },
        })
      }

      return state
    } catch {
      const state = defaultState()
      await this.prisma.appState.update({ where: { id: STATE_ID }, data: { json: JSON.stringify(state) } })
      return state
    }
  }

  async setState(next: AppState): Promise<AppState> {
    const json = JSON.stringify(next)

    // Skip writes when state is unchanged (helps when setPlan is spammy).
    const existing = await this.prisma.appState.findUnique({ where: { id: STATE_ID } })
    if (existing && existing.json === json) return next

    await this.prisma.appState.upsert({
      where: { id: STATE_ID },
      create: { id: STATE_ID, json },
      update: { json },
    })
    return next
  }

  async reset(): Promise<AppState> {
    const state = defaultState()
    await this.setState(state)
    return state
  }

  async getSetting(key: string): Promise<string | undefined> {
    const row = await this.prisma.setting.findUnique({ where: { key } })
    return row?.value
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    })
  }
}
