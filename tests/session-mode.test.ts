import { describe, expect, it } from 'vitest'
import { toSessionSummary, type Session, type SessionSummary } from '../src/services/chat/types.js'

describe('会话模式字段', () => {
  it('toSessionSummary 保留掌灯人模式，且不把消息带进列表', () => {
    const session: Session = {
      id: 's1',
      title: '值不值得用',
      createdAt: 1,
      updatedAt: 2,
      messages: [],
      mode: 'teacher',
    }
    const summary = toSessionSummary(session)
    expect(summary).toEqual({
      id: 's1',
      title: '值不值得用',
      createdAt: 1,
      updatedAt: 2,
      mode: 'teacher',
    })
    expect('messages' in summary).toBe(false)
  })

  it('旧数据没有 mode 时，摘要也不产生该字段', () => {
    const legacy: SessionSummary = { id: 's2', title: '', createdAt: 3, updatedAt: 4 }
    expect(toSessionSummary(legacy)).toEqual({ id: 's2', title: '', createdAt: 3, updatedAt: 4 })
  })

  it('回收站摘要保留 mode', () => {
    const trashed: SessionSummary = {
      id: 's3',
      title: 'x',
      createdAt: 5,
      updatedAt: 6,
      trashedAt: 7,
      mode: 'teacher',
    }
    expect(toSessionSummary(trashed)).toMatchObject({ mode: 'teacher', trashedAt: 7 })
  })
})
