import { describe, expect, it } from 'vitest'
import type { StandardFile } from '../src/services/standards/github.js'
import {
  extractKeywords,
  isProjectFile,
  selectStandardFilesForQuestion,
} from '../src/services/standards/select.js'

const file = (name: string, text: string): StandardFile => ({ name, text })

const all: StandardFile[] = [
  file('判断标准.md', '# 判断标准'),
  file('我的现状.md', '# 我的现状'),
  file('项目-渲染线.md', '> 关键词：渲染、视频、MV、Seedream\n渲染线正文'),
  file('项目-柔光.md', '> 关键词：柔光、QQ、机器人、日记\n柔光正文'),
  file('项目-云朵被子.md', '> 关键词：云朵被子、网页、PWA、掌灯人\n云朵被子正文'),
  file('项目-work.md', '> 关键词：work、实验、报告\nwork 正文'),
  file('项目-编程课老师.md', '> 关键词：编程课、老师、教学\n老师正文'),
]

const names = (files: StandardFile[]) => files.map((entry) => entry.name)

describe('标准仓库按关键词挑项目名片', () => {
  it('固定带判断标准和我的现状，只挑命中的项目名片', () => {
    const picked = selectStandardFilesForQuestion(all, '抖音刷到的这个视频剪辑插件好不好用')
    expect(names(picked)).toEqual(['判断标准.md', '我的现状.md', '项目-渲染线.md'])
  })

  it('没命中任何项目时只带固定文件', () => {
    const picked = selectStandardFilesForQuestion(all, '今天天气怎么样')
    expect(names(picked)).toEqual(['判断标准.md', '我的现状.md'])
  })

  it('名片没写关键词时，项目名也能命中', () => {
    const picked = selectStandardFilesForQuestion(
      [file('判断标准.md', '标准'), file('项目-柔光.md', '没有关键词行')],
      '柔光最近怎么了'
    )
    expect(names(picked)).toContain('项目-柔光.md')
  })

  it('多个项目命中时最多只带两张', () => {
    const picked = selectStandardFilesForQuestion(
      all,
      '渲染视频、QQ 机器人、云朵被子网页、work 实验报告、编程课 教学，全都说说'
    )
    const projects = names(picked).filter((name) => name.startsWith('项目-'))
    expect(projects).toHaveLength(2)
    expect(names(picked)).toContain('判断标准.md')
    expect(names(picked)).toContain('我的现状.md')
  })

  it('英文关键词按整词匹配：work 不命中 framework', () => {
    const missed = selectStandardFilesForQuestion(all, '这个 framework 好用吗')
    expect(names(missed)).toEqual(['判断标准.md', '我的现状.md'])
    const hit = selectStandardFilesForQuestion(all, 'work 的实验报告怎么写')
    expect(names(hit)).toContain('项目-work.md')
  })

  it('空问题不挑项目', () => {
    expect(names(selectStandardFilesForQuestion(all, '   '))).toEqual([
      '判断标准.md',
      '我的现状.md',
    ])
  })

  it('关键词解析支持中文冒号、顿号和引用行', () => {
    expect(extractKeywords('> 关键词：渲染、视频、MV')).toEqual(['渲染', '视频', 'MV'])
    expect(extractKeywords('关键词: 渲染, 视频; 动画')).toEqual(['渲染', '视频', '动画'])
    expect(extractKeywords('没有关键词')).toEqual([])
  })

  it('isProjectFile 只认「项目-」前缀', () => {
    expect(isProjectFile('项目-渲染线.md')).toBe(true)
    expect(isProjectFile('判断标准.md')).toBe(false)
    expect(isProjectFile('我的项目.md')).toBe(false)
  })
})
