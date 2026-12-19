/**
 * 掌灯人·标准仓库：从 GitHub 只读取回 .md / .txt 标准文件。
 * 不递归子目录、不静默截断；超限直接报错。错误只保留种类和状态码，不带上钥匙。
 */

export const MAX_STANDARD_FILES = 8
export const MAX_STANDARD_CHARS = 8000
export const DEFAULT_FOLDER = 'standards'
export const DEFAULT_BRANCH = 'main'
const API_ORIGIN = 'https://api.github.com'

export type StandardFile = {
  name: string
  text: string
}

export type StandardRepoConfig = {
  /** owner/repo */
  repo: string
  folder: string
  branch: string
}

export type StandardDirEntry = {
  name: string
  path: string
  type: string
  url: string
}

export type StandardsResult = {
  files: StandardFile[]
  /** 该文件夹最近一次提交时间（拿不到就不带） */
  latestCommitAt?: string
}

export type StandardsErrorKind =
  | 'missingToken'
  | 'invalidRepo'
  | 'unauthorized'
  | 'forbidden'
  | 'notFound'
  | 'network'
  | 'tooManyFiles'
  | 'tooLong'
  | 'empty'
  | 'unknown'

export class StandardsError extends Error {
  kind: StandardsErrorKind
  status?: number
  count?: number
  chars?: number

  constructor(
    kind: StandardsErrorKind,
    options: { status?: number; count?: number; chars?: number } = {}
  ) {
    super(kind)
    this.name = 'StandardsError'
    this.kind = kind
    this.status = options.status
    this.count = options.count
    this.chars = options.chars
  }
}

const REPO_PART = /^[A-Za-z0-9._-]+$/

/** 接受 owner/repo 或 GitHub 仓库链接；不合法返回 null。不带 host 的输入必须正好两段。 */
export const parseRepoInput = (input: string): string | null => {
  const trimmed = input.trim()
  if (!trimmed) {
    return null
  }
  let parts: string[]
  if (/^https?:\/\//i.test(trimmed) && !/^https?:\/\/(?:www\.)?github\.com\//i.test(trimmed)) {
    return null
  }
  const urlMatch = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.+)$/i.exec(trimmed)
  if (urlMatch) {
    const path = (urlMatch[1] ?? '').split(/[?#]/)[0] ?? ''
    parts = path.replace(/\/+$/, '').split('/').filter(Boolean)
    if (parts.length < 2) {
      return null
    }
    parts = parts.slice(0, 2)
  } else {
    if (/^[a-z]+:\/\//i.test(trimmed)) {
      return null
    }
    parts = trimmed.replace(/\/+$/, '').split('/')
    if (parts.length !== 2) {
      return null
    }
  }
  const owner = parts[0] ?? ''
  const repo = (parts[1] ?? '').replace(/\.git$/i, '')
  if (!REPO_PART.test(owner) || !REPO_PART.test(repo)) {
    return null
  }
  if (owner === '.' || owner === '..' || repo === '.' || repo === '..') {
    return null
  }
  return `${owner}/${repo}`
}

/** 第一版只收 .md / .txt（扩展名大小写不敏感） */
export const isStandardFile = (name: string): boolean => /\.(md|txt)$/i.test(name)

/** 只取文件夹里直接放的文件，不递归；目录条目和别的扩展名一律忽略 */
export const selectStandardEntries = (entries: readonly StandardDirEntry[]): StandardDirEntry[] =>
  entries
    .filter((entry) => entry.type === 'file' && isStandardFile(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name))

export const totalStandardChars = (files: readonly Pick<StandardFile, 'text'>[]): number =>
  files.reduce((sum, file) => sum + file.text.length, 0)

const limitError = (files: readonly StandardFile[]): StandardsError | null => {
  if (files.length > MAX_STANDARD_FILES) {
    return new StandardsError('tooManyFiles', { count: files.length })
  }
  const chars = totalStandardChars(files)
  if (chars > MAX_STANDARD_CHARS) {
    return new StandardsError('tooLong', { chars })
  }
  return null
}

/** 文件数或总字数超限时返回错误对象（不截断）；未超限返回 null */
export const checkStandardLimits = (files: readonly StandardFile[]): StandardsError | null =>
  limitError(files)

export const mapGitHubStatus = (status: number): StandardsErrorKind => {
  if (status === 401) {
    return 'unauthorized'
  }
  if (status === 403) {
    return 'forbidden'
  }
  if (status === 404) {
    return 'notFound'
  }
  return 'unknown'
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const apiHeaders = (token: string, accept: string): Record<string, string> => ({
  Accept: accept,
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
})

const normalizedConfig = (
  config: StandardRepoConfig
): { repo: string; folder: string; branch: string } | null => {
  const repo = parseRepoInput(config.repo)
  if (!repo) {
    return null
  }
  return {
    repo,
    folder: config.folder.trim() || DEFAULT_FOLDER,
    branch: config.branch.trim() || DEFAULT_BRANCH,
  }
}

const contentsUrl = (repo: string, path: string, branch: string): string => {
  const encoded = path
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(part))
    .join('/')
  return `${API_ORIGIN}/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`
}

const errorForStatus = (status: number): StandardsError =>
  new StandardsError(mapGitHubStatus(status), { status })

const readJson = async (response: Response): Promise<unknown> => {
  try {
    return await response.json()
  } catch {
    throw new StandardsError('unknown', { status: response.status })
  }
}

const toDirEntries = (raw: unknown): StandardDirEntry[] => {
  if (!Array.isArray(raw)) {
    return []
  }
  const entries: StandardDirEntry[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const record = item as Record<string, unknown>
    if (
      typeof record.name !== 'string' ||
      typeof record.type !== 'string' ||
      typeof record.url !== 'string'
    ) {
      continue
    }
    entries.push({
      name: record.name,
      path: typeof record.path === 'string' ? record.path : '',
      type: record.type,
      url: record.url,
    })
  }
  return entries
}

const latestCommitAt = async (
  repo: string,
  folder: string,
  branch: string,
  token: string,
  fetchImpl: FetchLike
): Promise<string | undefined> => {
  try {
    const response = await fetchImpl(
      `${API_ORIGIN}/repos/${repo}/commits?path=${encodeURIComponent(folder)}&sha=${encodeURIComponent(branch)}&per_page=1`,
      { headers: apiHeaders(token, 'application/vnd.github+json') }
    )
    if (!response.ok) {
      return undefined
    }
    const commits = await readJson(response)
    if (!Array.isArray(commits) || !commits[0]) {
      return undefined
    }
    const first = commits[0] as { commit?: { committer?: { date?: unknown }; author?: { date?: unknown } } }
    const date = first.commit?.committer?.date ?? first.commit?.author?.date
    return typeof date === 'string' ? date : undefined
  } catch {
    return undefined
  }
}

/**
 * 测试连接 / 同步共用：列文件夹 → 过滤 .md / .txt → 取正文 → 校验上限。
 * 超限（文件数或总字数）直接抛 StandardsError，绝不截断。
 */
export const fetchStandards = async (
  rawConfig: StandardRepoConfig,
  token: string,
  fetchImpl: FetchLike = fetch
): Promise<StandardsResult> => {
  const config = normalizedConfig(rawConfig)
  if (!config) {
    throw new StandardsError('invalidRepo')
  }
  const trimmedToken = token.trim()
  if (!trimmedToken) {
    throw new StandardsError('missingToken')
  }
  let listingResponse: Response
  try {
    listingResponse = await fetchImpl(contentsUrl(config.repo, config.folder, config.branch), {
      headers: apiHeaders(trimmedToken, 'application/vnd.github+json'),
    })
  } catch {
    throw new StandardsError('network')
  }
  if (!listingResponse.ok) {
    throw errorForStatus(listingResponse.status)
  }
  const rawListing = await readJson(listingResponse)
  if (!Array.isArray(rawListing)) {
    throw new StandardsError('notFound')
  }
  const selected = selectStandardEntries(toDirEntries(rawListing))
  if (selected.length === 0) {
    throw new StandardsError('empty')
  }
  if (selected.length > MAX_STANDARD_FILES) {
    throw new StandardsError('tooManyFiles', { count: selected.length })
  }

  const files: StandardFile[] = []
  let totalChars = 0
  for (const entry of selected) {
    let response: Response
    try {
      response = await fetchImpl(entry.url, {
        headers: apiHeaders(trimmedToken, 'application/vnd.github.raw+json'),
      })
    } catch {
      throw new StandardsError('network')
    }
    if (!response.ok) {
      throw errorForStatus(response.status)
    }
    const text = await response.text().catch(() => {
      throw new StandardsError('unknown', { status: response.status })
    })
    totalChars += text.length
    if (totalChars > MAX_STANDARD_CHARS) {
      throw new StandardsError('tooLong', { chars: totalChars })
    }
    files.push({ name: entry.name, text })
  }

  const commitAt = await latestCommitAt(
    config.repo,
    config.folder,
    config.branch,
    trimmedToken,
    fetchImpl
  )
  return { files, ...(commitAt ? { latestCommitAt: commitAt } : {}) }
}

export const normalizeRepoConfig = (
  config: StandardRepoConfig
): StandardRepoConfig | null => normalizedConfig(config)
