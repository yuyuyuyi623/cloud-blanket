import { describe, expect, it, vi } from 'vitest'
import {
  MAX_STANDARD_CHARS,
  MAX_STANDARD_FILES,
  StandardsError,
  checkStandardLimits,
  fetchStandards,
  isStandardFile,
  mapGitHubStatus,
  parseRepoInput,
  selectStandardEntries,
  totalStandardChars,
  type StandardFile,
} from '../src/services/standards/github.js'
import {
  STANDARDS_CACHE_KEY,
  STANDARDS_CONFIG_KEY,
  STANDARDS_TOKEN_KEY,
  clearStandardsCache,
  disconnectStandards,
  loadRepoConfig,
  loadStandardsCache,
  loadStandardsToken,
  saveRepoConfig,
  saveStandardsCache,
  saveStandardsToken,
  useStandards,
} from '../src/services/standards/store.js'
import { SETTINGS_KEYS } from '../src/services/settings.js'
import { collectSettings } from '../src/services/backup/backup.js'

const okResponse = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  }) as unknown as Response

const file = (name: string, text: string): StandardFile => ({ name, text })

describe('仓库输入解析', () => {
  it('接受 owner/repo 和 GitHub 仓库链接', () => {
    expect(parseRepoInput('owner/repo')).toBe('owner/repo')
    expect(parseRepoInput('https://github.com/owner/repo')).toBe('owner/repo')
    expect(parseRepoInput('https://github.com/owner/repo/')).toBe('owner/repo')
    expect(parseRepoInput('https://github.com/owner/repo.git')).toBe('owner/repo')
    expect(parseRepoInput('https://github.com/owner/repo/tree/main/standards')).toBe('owner/repo')
    expect(parseRepoInput('github.com/owner/repo')).toBe('owner/repo')
  })

  it('拒绝空值、别的域名和形状不对的输入', () => {
    expect(parseRepoInput('')).toBeNull()
    expect(parseRepoInput('owner')).toBeNull()
    expect(parseRepoInput('owner/repo/extra')).toBeNull()
    expect(parseRepoInput('own er/repo')).toBeNull()
    expect(parseRepoInput('https://gitlab.com/owner/repo')).toBeNull()
    expect(parseRepoInput('https://example.com/owner/repo')).toBeNull()
  })
})

describe('文件筛选与上限', () => {
  it('只收 .md / .txt，忽略目录和其他扩展名', () => {
    expect(isStandardFile('判断标准.md')).toBe(true)
    expect(isStandardFile('A.TXT')).toBe(true)
    expect(isStandardFile('图片.png')).toBe(false)
    expect(isStandardFile('md')).toBe(false)
    const selected = selectStandardEntries([
      { name: 'b.txt', path: 'standards/b.txt', type: 'file', url: 'b' },
      { name: 'a.md', path: 'standards/a.md', type: 'file', url: 'a' },
      { name: '子目录', path: 'standards/子目录', type: 'dir', url: 'd' },
      { name: 'c.png', path: 'standards/c.png', type: 'file', url: 'c' },
    ])
    expect(selected.map((entry) => entry.name)).toEqual(['a.md', 'b.txt'])
  })

  it('文件数上限 8：8 个通过，9 个报 tooManyFiles', () => {
    const eight = Array.from({ length: MAX_STANDARD_FILES }, (_, i) => file(`${i}.md`, 'x'))
    expect(checkStandardLimits(eight)).toBeNull()
    const nine = [...eight, file('8.md', 'x')]
    expect(checkStandardLimits(nine)).toMatchObject({
      kind: 'tooManyFiles',
      count: MAX_STANDARD_FILES + 1,
    })
  })

  it('总字数上限 8000：正好 8000 通过，8001 报 tooLong', () => {
    expect(totalStandardChars([file('a.md', 'a'.repeat(MAX_STANDARD_CHARS))])).toBe(
      MAX_STANDARD_CHARS
    )
    expect(checkStandardLimits([file('a.md', 'a'.repeat(MAX_STANDARD_CHARS))])).toBeNull()
    expect(
      checkStandardLimits([file('a.md', 'a'.repeat(MAX_STANDARD_CHARS + 1))])
    ).toMatchObject({
      kind: 'tooLong',
      chars: MAX_STANDARD_CHARS + 1,
    })
  })
})

describe('GitHub 状态码映射', () => {
  it('401 / 403 / 404 分别对应钥匙失效、权限不足、找不到', () => {
    expect(mapGitHubStatus(401)).toBe('unauthorized')
    expect(mapGitHubStatus(403)).toBe('forbidden')
    expect(mapGitHubStatus(404)).toBe('notFound')
    expect(mapGitHubStatus(500)).toBe('unknown')
  })
})

describe('fetchStandards', () => {
  const listing = [
    { name: 'b.txt', path: 'standards/b.txt', type: 'file', url: 'https://fake/a/b.txt' },
    { name: 'a.md', path: 'standards/a.md', type: 'file', url: 'https://fake/a/a.md' },
    { name: '子目录', path: 'standards/子目录', type: 'dir', url: 'https://fake/dir' },
    { name: 'c.png', path: 'standards/c.png', type: 'file', url: 'https://fake/a/c.png' },
  ]
  const config = { repo: 'owner/standards', folder: 'standards', branch: 'main' }

  const makeFetch = (options: {
    listing?: unknown
    status?: number
    texts?: Record<string, string>
    throwNetwork?: boolean
  }) =>
    vi.fn(async (input: string, init?: RequestInit) => {
      if (options.throwNetwork) {
        throw new TypeError('Failed to fetch')
      }
      if (input.includes('/commits')) {
        return okResponse([{ commit: { committer: { date: '2026-12-18T00:00:00Z' } } }])
      }
      if (input.includes('/contents/standards?')) {
        return okResponse(options.listing ?? listing, options.status ?? 200)
      }
      const name = Object.keys(options.texts ?? {}).find((key) => input.endsWith(key))
      if (name) {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
        return okResponse(options.texts?.[name] ?? '', 200)
      }
      return okResponse(null, 404)
    })

  it('列出直接放的 .md / .txt，取正文，带最新提交时间', async () => {
    const fetchImpl = makeFetch({ texts: { 'a.md': 'A', 'b.txt': 'BB' } })
    const result = await fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
    expect(result.files).toEqual([file('a.md', 'A'), file('b.txt', 'BB')])
    expect(result.latestCommitAt).toBe('2026-12-18T00:00:00Z')
    const firstCall = fetchImpl.mock.calls[0]
    expect(firstCall?.[0]).toContain('/repos/owner/standards/contents/standards?ref=main')
    expect((firstCall?.[1]?.headers as Record<string, string>).Accept).toBe(
      'application/vnd.github+json'
    )
  })

  it('401 报 unauthorized，403 报 forbidden，404 报 notFound', async () => {
    for (const [status, kind] of [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'notFound'],
    ] as const) {
      const fetchImpl = makeFetch({ status })
      await expect(
        fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
      ).rejects.toMatchObject({ kind })
    }
  })

  it('网络断开报 network', async () => {
    const fetchImpl = makeFetch({ throwNetwork: true })
    await expect(
      fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'network' })
  })

  it('9 个文件直接报 tooManyFiles', async () => {
    const nine = Array.from({ length: MAX_STANDARD_FILES + 1 }, (_, i) => ({
      name: `${i}.md`,
      path: `standards/${i}.md`,
      type: 'file',
      url: `https://fake/${i}.md`,
    }))
    const fetchImpl = makeFetch({ listing: nine })
    await expect(
      fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'tooManyFiles', count: MAX_STANDARD_FILES + 1 })
  })

  it('总字数超限直接报 tooLong，不截断', async () => {
    const fetchImpl = makeFetch({
      listing: [
        { name: 'a.md', path: 'standards/a.md', type: 'file', url: 'https://fake/big.md' },
      ],
      texts: { 'big.md': 'a'.repeat(MAX_STANDARD_CHARS + 1) },
    })
    await expect(
      fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'tooLong', chars: MAX_STANDARD_CHARS + 1 })
  })

  it('文件夹里没有 .md / .txt 报 empty', async () => {
    const fetchImpl = makeFetch({
      listing: [
        { name: '子目录', type: 'dir', url: 'x' },
        { name: 'a.png', type: 'file', url: 'y' },
      ],
    })
    await expect(
      fetchStandards(config, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'empty' })
  })

  it('仓库名不合法 / 没填钥匙时不发请求', async () => {
    const fetchImpl = makeFetch({})
    await expect(
      fetchStandards({ ...config, repo: 'bad' }, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toBeInstanceOf(StandardsError)
    await expect(
      fetchStandards({ ...config, repo: 'bad' }, 'tok', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'invalidRepo' })
    await expect(
      fetchStandards(config, '', fetchImpl as unknown as typeof fetch)
    ).rejects.toMatchObject({ kind: 'missingToken' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('标准仓库本地存储与备份边界', () => {
  const store = new Map<string, string>()
  const localStorageShim = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  }

  it('配置和缓存能往返', () => {
    vi.stubGlobal('localStorage', localStorageShim)
    store.clear()
    saveRepoConfig({ repo: ' owner/repo ', folder: '', branch: '' })
    expect(loadRepoConfig()).toEqual({ repo: 'owner/repo', folder: 'standards', branch: 'main' })
    saveStandardsCache({
      repo: 'owner/repo',
      folder: 'standards',
      branch: 'main',
      files: [file('a.md', 'x')],
      syncedAt: 123,
    })
    expect(loadStandardsCache()).toMatchObject({ files: [file('a.md', 'x')], syncedAt: 123 })
    vi.unstubAllGlobals()
  })

  it('钥匙单独存；断开后钥匙和缓存都清掉', () => {
    vi.stubGlobal('localStorage', localStorageShim)
    store.clear()
    saveStandardsToken('  tok  ')
    expect(loadStandardsToken()).toBe('tok')
    saveStandardsCache({
      repo: 'owner/repo',
      folder: 'standards',
      branch: 'main',
      files: [file('a.md', 'x')],
      syncedAt: 123,
    })
    useStandards.getState().setCache({
      repo: 'owner/repo',
      folder: 'standards',
      branch: 'main',
      files: [file('a.md', 'x')],
      syncedAt: 123,
    })
    disconnectStandards()
    expect(loadStandardsToken()).toBe('')
    expect(loadStandardsCache()).toBeNull()
    expect(useStandards.getState().cache).toBeNull()
    clearStandardsCache()
    vi.unstubAllGlobals()
  })

  it('钥匙、配置、缓存都不在备份白名单里，collectSettings 也导不出去', () => {
    vi.stubGlobal('localStorage', localStorageShim)
    store.clear()
    localStorageShim.setItem(STANDARDS_TOKEN_KEY, 'github_pat_secret')
    localStorageShim.setItem(STANDARDS_CONFIG_KEY, '{"repo":"owner/repo"}')
    localStorageShim.setItem(STANDARDS_CACHE_KEY, '{"files":[]}')
    expect(SETTINGS_KEYS).not.toContain(STANDARDS_TOKEN_KEY)
    expect(SETTINGS_KEYS).not.toContain(STANDARDS_CONFIG_KEY)
    expect(SETTINGS_KEYS).not.toContain(STANDARDS_CACHE_KEY)
    const collected = collectSettings()
    expect(collected[STANDARDS_TOKEN_KEY]).toBeUndefined()
    expect(collected[STANDARDS_CONFIG_KEY]).toBeUndefined()
    expect(collected[STANDARDS_CACHE_KEY]).toBeUndefined()
    vi.unstubAllGlobals()
  })
})
