import { describe, expect, it } from 'vitest'
import {
  STANDARDS_WRAPPER,
  TIME_SENSITIVE_RULE,
  buildNormalSystemPrompt,
  buildTeacherSystemPrompt,
} from '../src/services/standards/prompts.js'
import type { StandardFile } from '../src/services/standards/github.js'
import { buildStableSegment } from '../engine/context.js'
import { normalizePack } from '../engine/pack.js'

const files: StandardFile[] = [
  { name: '判断标准.md', text: '先查最新再判' },
  { name: '我的现状.md', text: '截至日期：2026-12-20' },
]

describe('提示词分流', () => {
  it('普通对话带时效规则', () => {
    const prompt = buildNormalSystemPrompt()
    expect(prompt).toContain('该助手为DeepSeek')
    expect(prompt).toContain(TIME_SENSITIVE_RULE)
  })

  it('掌灯人带判断风格、标准正文和时效规则', () => {
    const prompt = buildTeacherSystemPrompt(files)
    expect(prompt).toContain('掌灯人')
    expect(prompt).toContain('给判断不给安慰')
    expect(prompt).toContain(STANDARDS_WRAPPER)
    expect(prompt).toContain('【判断标准.md】')
    expect(prompt).toContain('先查最新再判')
    expect(prompt).toContain('【我的现状.md】')
    expect(prompt).toContain('截至日期：2026-12-20')
    expect(prompt).toContain(TIME_SENSITIVE_RULE)
  })

  it('掌灯人像聊天说话，不报命中、不套固定分块、不列来源清单', () => {
    const prompt = buildTeacherSystemPrompt(files)
    expect(prompt).toContain('像平时聊天一样说人话')
    expect(prompt).toContain('不要报出文件名')
    expect(prompt).toContain('不要套')
    expect(prompt).toContain('不要单列一份参考来源清单')
    expect(prompt).not.toContain('依据（命中哪条标准）')
  })

  it('掌灯人帮羽翼防飘：点明外面查来的、AI 推的，不让他当成自己想出来的', () => {
    const prompt = buildTeacherSystemPrompt(files)
    expect(prompt).toContain('防止「飘」')
    expect(prompt).toContain('外面看来的')
    expect(prompt).toContain('别让羽翼误当成自己跟 AI 讨论出来的结论')
    expect(prompt).toContain('不用每条都标出处、列链接')
  })

  it('没连接标准仓库时按基础风格，不编标准', () => {
    const prompt = buildTeacherSystemPrompt(null)
    expect(prompt).toContain('掌灯人')
    expect(prompt).toContain(TIME_SENSITIVE_RULE)
    expect(prompt).not.toContain(STANDARDS_WRAPPER)
  })

  it('按本轮问题只带命中的项目名片，判断标准和现状固定带', () => {
    const withProjects: StandardFile[] = [
      ...files,
      { name: '项目-渲染线.md', text: '> 关键词：渲染、视频\n渲染线正文' },
      { name: '项目-柔光.md', text: '> 关键词：QQ、机器人\n柔光正文' },
    ]
    const prompt = buildTeacherSystemPrompt(withProjects, '这个视频剪辑插件值不值得用')
    expect(prompt).toContain('【判断标准.md】')
    expect(prompt).toContain('【我的现状.md】')
    expect(prompt).toContain('【项目-渲染线.md】')
    expect(prompt).toContain('渲染线正文')
    expect(prompt).not.toContain('【项目-柔光.md】')
    expect(prompt).not.toContain('柔光正文')
  })

  it('不传问题时保持旧行为：全部文件都带', () => {
    const withProjects: StandardFile[] = [
      ...files,
      { name: '项目-渲染线.md', text: '> 关键词：渲染\n渲染线正文' },
    ]
    const prompt = buildTeacherSystemPrompt(withProjects)
    expect(prompt).toContain('【项目-渲染线.md】')
    expect(prompt).toContain('渲染线正文')
  })

  it('被子稳定段不掺时效规则和标准（被子角色扮演不受影响）', () => {
    const stable = buildStableSegment(
      normalizePack({
        version: 1,
        persona: { name: '测试', card: '人格卡内容' },
        coreMemories: [],
        memories: [],
        facts: [],
        summary: '',
        diary: [],
      })
    )
    expect(stable).toContain('人格卡内容')
    expect(stable).not.toContain(TIME_SENSITIVE_RULE)
    expect(stable).not.toContain(STANDARDS_WRAPPER)
  })
})
