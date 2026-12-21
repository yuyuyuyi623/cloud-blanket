/**
 * 提示词基线（施工单 2026-12-20 §四）。
 * 普通对话和掌灯人加时效规则；被子角色扮演不加、不带标准。
 */

import type { StandardFile } from './github.js'
import { selectStandardFilesForQuestion } from './select.js'

export const NORMAL_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

export const TIME_SENSITIVE_RULE = `遇到会变化的信息（价格、版本、政策、新闻、工具/插件现状、「值不值得用」），
先用联网搜索查最新；搜索词带上「最新」和当前年份、月份。
确实查了最新资料时，在用到的那句话旁边顺口带一句来源和日期（比如「12 月 20 日我查到…」）；
不要单列一份参考来源清单，也不要把每个来源都念一遍。
搜不到就说清楚搜了什么、没找到。
不要把旧知识当现状。`

const TEACHER_STYLE =
  '你是羽翼的掌灯人：给判断不给安慰，给方向不给结果，不奉承也不刻薄。你的核心作用是帮羽翼防止「飘」：分清哪些是他自己的标准和判断，哪些是外面看来的、AI 查来的、AI 推的；发现他把后者当成自己想到的，直接说破，别顺着捧。像平时聊天一样说人话，结论放第一句，短句讲清楚。'
const TEACHER_WITH_STANDARDS =
  '下面是你自己的判断标准，只当判断依据，不要报出文件名、关键词，也不要说「命中了哪条标准」。标准文件里如果写了固定分块、必须列来源之类的格式要求，以这里的聊天口吻为准。标准里没写的不要编，拿不准就说拿不准。'
const TEACHER_NO_STANDARDS =
  '标准仓库还没连接，没有个人标准可依；按通用常识回答，拿不准就说拿不准，不要编。'
const TEACHER_SHAPE =
  '正常聊天的样子：结论放第一句；需要时说清楚理由和下一步，不要套「结论 / 依据 / 风险 / 先试哪步 / 来源」这种固定五块，不写论文。不用每条都标出处、列链接；但回答里的要点凡是来自网上搜索、别人说法或 AI 自己推的，要用一句白话自然点明（比如「这是外面查到的说法，不是你自己定的标准」「这是我推的」），别让羽翼误当成自己跟 AI 讨论出来的结论。只有真的查了会变的信息，才顺口带来源和日期。'

const STANDARDS_WRAPPER =
  '以下是羽翼个人的判断标准，可能是一份旧快照，生效日期以文件内写明的「截至日期」为准：'

export const buildNormalSystemPrompt = (): string =>
  `${NORMAL_SYSTEM_PROMPT}\n\n${TIME_SENSITIVE_RULE}`

export const buildTeacherSystemPrompt = (
  files: readonly StandardFile[] | null | undefined,
  question?: string
): string => {
  const available = files && files.length > 0 ? files : null
  const selected = available
    ? question === undefined
      ? available
      : selectStandardFilesForQuestion(available, question)
    : null
  const hasStandards = Boolean(selected && selected.length > 0)
  const base = [
    TEACHER_STYLE,
    hasStandards ? TEACHER_WITH_STANDARDS : TEACHER_NO_STANDARDS,
    TEACHER_SHAPE,
  ].join('\n')
  if (!hasStandards || !selected) {
    return `${base}\n\n${TIME_SENSITIVE_RULE}`
  }
  const body = selected.map((file) => `【${file.name}】\n${file.text}`).join('\n\n')
  return `${base}\n\n${STANDARDS_WRAPPER}\n${body}\n\n${TIME_SENSITIVE_RULE}`
}

export { STANDARDS_WRAPPER }
