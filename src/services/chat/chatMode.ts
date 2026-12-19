import { create } from 'zustand'

/** 侧栏顶部分类：被子 / 普通 / 掌灯人 */
export type ChatMode = 'blanket' | 'normal' | 'teacher'

type ChatModeState = {
  /** 当前选中的分类；只影响左侧列表过滤，不改当前打开的会话 */
  mode: ChatMode
  setMode: (mode: ChatMode) => void
}

export const useChatMode = create<ChatModeState>((set) => ({
  mode: 'normal',
  setMode: (mode) => set({ mode }),
}))
