/**
 * 掌灯人·标准仓库的本地状态。
 * 三个键都不进 services/settings.ts 的 SETTINGS_KEYS —— 那是备份导出白名单，
 * 只读钥匙绝不能进备份包。
 */

import { create } from 'zustand'
import {
  DEFAULT_BRANCH,
  DEFAULT_FOLDER,
  type StandardFile,
  type StandardRepoConfig,
} from './github.js'

/** 只读钥匙的独立存储键（不导出、不进日志、不进聊天） */
export const STANDARDS_TOKEN_KEY = 'cloud-blanket:standards-token'
export const STANDARDS_CONFIG_KEY = 'cloud-blanket:standards-config'
export const STANDARDS_CACHE_KEY = 'cloud-blanket:standards-cache'

export type StandardsCache = StandardRepoConfig & {
  files: StandardFile[]
  syncedAt: number
  latestCommitAt?: string
}

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存生效
  }
}

export const defaultRepoConfig = (): StandardRepoConfig => ({
  repo: '',
  folder: DEFAULT_FOLDER,
  branch: DEFAULT_BRANCH,
})

const nonEmpty = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value.trim() ? value.trim() : fallback

export const loadRepoConfig = (): StandardRepoConfig => {
  try {
    const raw = JSON.parse(read(STANDARDS_CONFIG_KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object') {
      return defaultRepoConfig()
    }
    const record = raw as Record<string, unknown>
    return {
      repo: typeof record.repo === 'string' ? record.repo : '',
      folder: nonEmpty(record.folder, DEFAULT_FOLDER),
      branch: nonEmpty(record.branch, DEFAULT_BRANCH),
    }
  } catch {
    return defaultRepoConfig()
  }
}

export const saveRepoConfig = (config: StandardRepoConfig): void => {
  write(
    STANDARDS_CONFIG_KEY,
    JSON.stringify({
      repo: config.repo.trim(),
      folder: config.folder.trim() || DEFAULT_FOLDER,
      branch: config.branch.trim() || DEFAULT_BRANCH,
    })
  )
}

export const loadStandardsToken = (): string => (read(STANDARDS_TOKEN_KEY) ?? '').trim()

export const saveStandardsToken = (token: string): void => {
  write(STANDARDS_TOKEN_KEY, token.trim() ? token.trim() : null)
}

export const clearStandardsToken = (): void => write(STANDARDS_TOKEN_KEY, null)

export const loadStandardsCache = (): StandardsCache | null => {
  try {
    const raw = JSON.parse(read(STANDARDS_CACHE_KEY) ?? 'null') as unknown
    if (!raw || typeof raw !== 'object') {
      return null
    }
    const record = raw as Record<string, unknown>
    if (!Array.isArray(record.files) || typeof record.syncedAt !== 'number') {
      return null
    }
    const files: StandardFile[] = []
    for (const item of record.files) {
      if (!item || typeof item !== 'object') {
        continue
      }
      const file = item as Record<string, unknown>
      if (typeof file.name === 'string' && typeof file.text === 'string') {
        files.push({ name: file.name, text: file.text })
      }
    }
    return {
      repo: typeof record.repo === 'string' ? record.repo : '',
      folder: nonEmpty(record.folder, DEFAULT_FOLDER),
      branch: nonEmpty(record.branch, DEFAULT_BRANCH),
      files,
      syncedAt: record.syncedAt,
      ...(typeof record.latestCommitAt === 'string'
        ? { latestCommitAt: record.latestCommitAt }
        : {}),
    }
  } catch {
    return null
  }
}

export const saveStandardsCache = (cache: StandardsCache): void => {
  write(STANDARDS_CACHE_KEY, JSON.stringify(cache))
}

export const clearStandardsCache = (): void => write(STANDARDS_CACHE_KEY, null)

type StandardsState = {
  cache: StandardsCache | null
  setCache: (cache: StandardsCache) => void
  clearCache: () => void
}

export const useStandards = create<StandardsState>((set) => ({
  cache: loadStandardsCache(),
  setCache: (cache) => {
    saveStandardsCache(cache)
    set({ cache })
  },
  clearCache: () => {
    clearStandardsCache()
    set({ cache: null })
  },
}))

/** 断开并清除钥匙：钥匙和已缓存的标准一起清干净，断开后读不到标准 */
export const disconnectStandards = (): void => {
  clearStandardsToken()
  clearStandardsCache()
  useStandards.setState({ cache: null })
}
