/**
 * 掌灯人·按关键词挑标准文件。
 * 判断标准 / 我的现状 等非项目文件固定带；项目名片按本轮问题命中的关键词挑，最多两张。
 * 只做确定性的字符串匹配，不花钱、不联网；没命中就只带固定文件。
 */

import type { StandardFile } from './github.js'

export const PROJECT_FILE_PREFIX = '项目-'
export const MAX_RELEVANT_PROJECT_FILES = 2

/** 项目名片里的一行关键词：`> 关键词：渲染、视频、MV`（也接受不带 > 的写法） */
const KEYWORD_LINE = /^\s*(?:>\s*)?关键词\s*[:：]\s*(.+?)\s*$/m

const KEYWORD_SEPARATORS = /[、,，;；|]+/

export const isProjectFile = (name: string): boolean => name.startsWith(PROJECT_FILE_PREFIX)

export const extractKeywords = (text: string): string[] => {
  const match = KEYWORD_LINE.exec(text)
  if (!match) {
    return []
  }
  return (match[1] ?? '')
    .split(KEYWORD_SEPARATORS)
    .map((keyword) => keyword.trim())
    .filter(Boolean)
}

/** 文件名去掉扩展名和 `项目-` 前缀，本身也算一个关键词 */
const projectName = (name: string): string =>
  name.replace(/\.(md|txt)$/i, '').slice(PROJECT_FILE_PREFIX.length)

const termsOf = (file: StandardFile): string[] => {
  const terms = [projectName(file.name), ...extractKeywords(file.text)]
  return [...new Set(terms.map((term) => term.trim()).filter(Boolean))]
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 纯英文数字关键词要整词匹配（work 不命中 framework）；含中文的按子串匹配 */
const isAsciiWord = (term: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9 _-]*[A-Za-z0-9]$/.test(term) || /^[A-Za-z0-9]$/.test(term)

const matchesTerm = (term: string, query: string): boolean => {
  const lowerTerm = term.toLowerCase()
  if (!lowerTerm) {
    return false
  }
  if (isAsciiWord(term)) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(lowerTerm)}(?![a-z0-9])`).test(
      query.toLowerCase()
    )
  }
  // 中文关键词里去空白再比，兼容「QQ 机器人」「QQ机器人」这类写法
  const compactQuery = query.toLowerCase().replace(/\s+/g, '')
  return compactQuery.includes(lowerTerm.replace(/\s+/g, ''))
}

export const scoreProjectFile = (file: StandardFile, query: string): number => {
  if (!query.trim()) {
    return 0
  }
  return termsOf(file).reduce(
    (score, term) => (matchesTerm(term, query) ? score + term.length : score),
    0
  )
}

export const selectStandardFilesForQuestion = (
  files: readonly StandardFile[],
  question: string
): StandardFile[] => {
  if (!question.trim()) {
    return files.filter((file) => !isProjectFile(file.name))
  }
  const ranked = files
    .filter((file) => isProjectFile(file.name))
    .map((file, index) => ({ name: file.name, index, score: scoreProjectFile(file, question) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, MAX_RELEVANT_PROJECT_FILES)
  const picked = new Set(ranked.map((entry) => entry.name))
  return files.filter((file) => !isProjectFile(file.name) || picked.has(file.name))
}
