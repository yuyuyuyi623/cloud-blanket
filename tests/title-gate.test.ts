import { describe, expect, it } from 'vitest'
import { acceptAutoTitle, beginAutoTitle, cancelAutoTitle } from '../src/services/chat/titleGate.js'

describe('自动起标题的一次性闸门', () => {
  it('没标题才开闸；拿到标题后关闸，下一条消息不再请求', () => {
    const pending = new Set<AbortController>()
    const first = new AbortController()
    expect(beginAutoTitle('', first, pending)).toBe(true)
    expect(acceptAutoTitle(first, pending, ' 值不值得用 ')).toBe('值不值得用')
    const second = new AbortController()
    expect(beginAutoTitle('值不值得用', second, pending)).toBe(false)
    expect(pending.size).toBe(0)
  })

  it('空标题不关闸；不在待写入集合里的不生效', () => {
    const pending = new Set<AbortController>()
    const controller = new AbortController()
    beginAutoTitle(undefined, controller, pending)
    expect(acceptAutoTitle(controller, pending, '  ')).toBeNull()
    expect(pending.has(controller)).toBe(true)
    expect(acceptAutoTitle(new AbortController(), pending, '标题')).toBeNull()
  })

  it('手动改名取消待写入资格', () => {
    const pending = new Set<AbortController>()
    const controller = new AbortController()
    beginAutoTitle(undefined, controller, pending)
    cancelAutoTitle(controller, pending)
    expect(acceptAutoTitle(controller, pending, '标题')).toBeNull()
  })
})
