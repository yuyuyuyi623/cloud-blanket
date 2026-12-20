/**
 * 提示词基线（施工单 2026-12-20 §四）。
 * 普通对话和掌灯人加时效规则；被子角色扮演不加、不带标准。
 */

import type { StandardFile } from './github.js'
import { selectStandardFilesForQuestion } from './select.js'

export const NORMAL_SYSTEM_PROMPT = '该助手为DeepSeek，由深度求索公司创造。'

export const TIME_SENSITIVE_RULE = `遇到会变化的信息（价格、版本、政策、新闻、工具/插件现状、「值不值得用」），
先用联网搜索查最新；搜索词带上「最新」和当前年份、月份；
回答写明来源链接和日期；搜不到就说清楚搜了什么、没找到。
不要把旧知识当现状。`

const TEACHER_STYLE =
  '你是羽翼的掌灯人：给判断不给安慰，给方向不给结果，不奉承也不刻薄。'
const TEACHER_WITH_STANDARDS =
  '按下面这份「判断标准」作答；标准里没写的不要编，拿不准就说拿不准。'
const TEACHER_NO_STANDARDS =
  '标准仓库还没连接，没有个人标准可依；按通用常识回答，拿不准就说拿不准，不要编。'
const TEACHER_SHAPE =
  '结论放第一句，然后依次说：依据（命中哪条标准）、风险门槛、先试哪步、来源和日期。'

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
